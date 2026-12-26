import csv
import io
import json
from datetime import date, datetime, timezone
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from app.core.config import settings
from app.core.database import get_db
from app.core.security import get_current_user, log_audit, require_roles, resolve_client_ip, verify_csrf
from app.models.models import (
    Application,
    ApplicationFile,
    CommissionAssignment,
    DirectoryItem,
    ExpertReview,
    User,
)
from app.services.docs_gen import (
    CHECKBOX_FORMULATIONS,
    assemble_conclusion_text,
    generate_author_reference_docx,
    generate_author_reference_pdf,
    generate_conclusion_docx,
    generate_conclusion_pdf,
    requires_extra_review,
    review_decision,
)
from app.services.files import (
    build_meaningful_filename,
    extract_text_from_bytes,
    read_stored_file,
    read_upload_limited,
    sanitize_display_filename,
    save_file_bytes,
    validate_upload,
)
from app.services.routing import (
    add_working_days,
    auto_select_commission,
    determine_route,
    has_conflict_of_interest,
    minimum_commission_size,
    sirius_today,
    validate_publication_deadline,
)

router = APIRouter(prefix="/applications", tags=["applications"])

VALID_FILE_KINDS = {"material", "abstract_ru", "author_ref_signed"}
ACTIVE_STATUSES = {"pending", "accepted", "in_review", "reviews_collected", "extra_review", "on_signing"}


class ApplicationCreateRequest(BaseModel):
    title: str
    title_ru: str | None = None
    material_type: str = "статья"
    coauthors: list[str] = []
    editors: list[str] = []
    publication_place: str = ""
    publication_date: date
    language: str = "ru"
    direction: str = "Прочие направления"
    pages_count: int = 1
    is_student_work: bool = False
    supervisor_name: str | None = None
    submit: bool = False


class ApplicationUpdateRequest(BaseModel):
    title: str | None = None
    title_ru: str | None = None
    material_type: str | None = None
    coauthors: list[str] | None = None
    editors: list[str] | None = None
    publication_place: str | None = None
    publication_date: date | None = None
    language: str | None = None
    direction: str | None = None
    pages_count: int | None = None
    is_student_work: bool | None = None
    supervisor_name: str | None = None


class ReturnRequest(BaseModel):
    reason: str
    comment: str = ""


class AutoRouteRequest(BaseModel):
    apply: bool = False
    direction: str | None = None
    review_deadline: date | None = None


class DirectionUpdateRequest(BaseModel):
    direction: str


class CommissionSetRequest(BaseModel):
    expert_ids: list[int]
    direction: str | None = None
    review_deadline: date | None = None
    start_review: bool = True


class ReviewSubmitRequest(BaseModel):
    checkboxes: list[str]
    motivated_opinion: str = ""
    decision: str | None = None


def _csv_safe(value: str) -> str:
    if value and value[0] in ("=", "+", "-", "@"):
        return "'" + value
    return value


def _can_view_application(db: Session, user: User, app: Application) -> bool:
    if user.role == "admin":
        return False
    # Любой не-админ (автор, эксперт, председатель, секретарь) всегда видит свои собственные заявки
    if app.author_id == user.id:
        return True
    if user.role == "secretary" and app.submitted_at is not None and app.status != "draft":
        return True
    if user.role in ("expert", "chair"):
        assigned = db.scalar(
            select(CommissionAssignment.id).where(
                CommissionAssignment.application_id == app.id,
                CommissionAssignment.expert_id == user.id,
            )
        )
        return assigned is not None
    return False


def _serialize_application_summary(
    app: Application,
    author: User | None = None,
    *,
    current_user_id: int | None = None,
    assignments: list[CommissionAssignment] | None = None,
    reviews: list[ExpertReview] | None = None,
) -> dict:
    deadline_ok, days_left = validate_publication_deadline(app.publication_date)
    is_critical = app.status in ACTIVE_STATUSES and not deadline_ok
    try:
        coauthors = json.loads(app.coauthors_json or "[]")
    except json.JSONDecodeError:
        coauthors = []
    reviews_by_expert = {r.expert_id: r for r in (reviews or [])}
    expert_statuses = []
    for a in sorted((assignments or []), key=lambda x: x.id):
        rev = reviews_by_expert.get(a.expert_id)
        expert_statuses.append({
            "expert_id": a.expert_id,
            "expert_name": a.expert.full_name if a.expert else f"ID {a.expert_id}",
            "role_in_commission": a.role_in_commission,
            "reviewed": rev is not None,
            "decision": rev.decision if rev else None,
            "signed_at": rev.signed_at.isoformat() if rev else None,
        })
    return {
        "id": app.id,
        "reg_number": app.reg_number,
        "author_id": app.author_id,
        "author_name": author.full_name if author else None,
        "title": app.title,
        "title_ru": app.title_ru,
        "material_type": app.material_type,
        "coauthors": coauthors,
        "publication_place": app.publication_place,
        "publication_date": app.publication_date.isoformat(),
        "language": app.language,
        "direction": app.direction,
        "route": app.route,
        "pages_count": app.pages_count,
        "status": app.status,
        "working_days_left": days_left,
        "is_deadline_critical": is_critical,
        "submitted_at": app.submitted_at.isoformat() if app.submitted_at else None,
        "review_deadline": app.review_deadline.isoformat() if app.review_deadline else None,
        "return_reason": app.return_reason,
        "secretary_comment": app.secretary_comment,
        "conclusion_reg_number": app.conclusion_reg_number,
        "created_at": app.created_at.isoformat(),
        "expert_statuses": expert_statuses,
        "my_reviewed": bool(current_user_id is not None and current_user_id in reviews_by_expert),
    }


def _serialize_application_detail(
    db: Session,
    app: Application,
    current_user_id: int | None = None,
) -> dict:
    author = db.get(User, app.author_id)
    try:
        editors = json.loads(app.editors_json or "[]")
    except json.JSONDecodeError:
        editors = []

    files = db.scalars(
        select(ApplicationFile)
        .where(ApplicationFile.application_id == app.id)
        .order_by(ApplicationFile.created_at.asc())
    ).all()

    assignments = db.scalars(
        select(CommissionAssignment)
        .options(
            joinedload(CommissionAssignment.expert),
            joinedload(CommissionAssignment.replaced_expert),
        )
        .where(CommissionAssignment.application_id == app.id)
        .order_by(CommissionAssignment.id.asc())
    ).all()

    reviews = db.scalars(
        select(ExpertReview)
        .options(joinedload(ExpertReview.expert))
        .where(ExpertReview.application_id == app.id)
        .order_by(ExpertReview.id.asc())
    ).all()

    base = _serialize_application_summary(
        app,
        author,
        current_user_id=current_user_id,
        assignments=list(assignments),
        reviews=list(reviews),
    )

    base.update({
        "editors": editors,
        "is_student_work": app.is_student_work,
        "supervisor_name": app.supervisor_name,
        "return_reason": app.return_reason,
        "secretary_comment": app.secretary_comment,
        "accepted_at": app.accepted_at.isoformat() if app.accepted_at else None,
        "author_ref_signed_at": app.author_ref_signed_at.isoformat() if app.author_ref_signed_at else None,
        "conclusion_reg_date": app.conclusion_reg_date.isoformat() if app.conclusion_reg_date else None,
        "conclusion_decision": app.conclusion_decision,
        "conclusion_text": app.conclusion_text,
        "chair_signed_at": app.chair_signed_at.isoformat() if app.chair_signed_at else None,
        "chair_signed_by": app.chair_signed_by,
        "files": [
            {
                "id": f.id,
                "file_kind": f.file_kind,
                "original_filename": f.original_filename,
                "mime_type": f.mime_type,
                "size_bytes": f.size_bytes,
                "version": f.version,
                "signed_by": f.signed_by,
                "signed_at": f.signed_at.isoformat() if f.signed_at else None,
                "has_text": bool(f.extracted_text),
                "created_at": f.created_at.isoformat(),
            }
            for f in files
        ],
        "commission": [
            {
                "id": a.id,
                "expert_id": a.expert_id,
                "expert_name": a.expert.full_name,
                "expert_login": a.expert.login,
                "expert_position": a.expert.position,
                "expert_department": a.expert.department,
                "role_in_commission": a.role_in_commission,
                "replaced_expert_id": a.replaced_expert_id,
                "replaced_expert_name": a.replaced_expert.full_name if a.replaced_expert else None,
                "assignment_reason": a.assignment_reason,
            }
            for a in assignments
        ],
        "reviews": [
            {
                "id": r.id,
                "expert_id": r.expert_id,
                "expert_name": r.expert.full_name,
                "checkboxes": json.loads(r.checkboxes_json or "[]"),
                "motivated_opinion": r.motivated_opinion,
                "decision": r.decision,
                "signed_at": r.signed_at.isoformat(),
            }
            for r in reviews
        ],
    })
    return base


def _next_file_version(db: Session, app_id: int, file_kind: str) -> int:
    cur = db.scalar(
        select(func.max(ApplicationFile.version)).where(
            ApplicationFile.application_id == app_id,
            ApplicationFile.file_kind == file_kind,
        )
    )
    return (cur or 0) + 1


def _to_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _validate_submit_requirements(db: Session, app: Application) -> None:
    if not app.title.strip():
        raise HTTPException(status_code=400, detail="Название материала обязательно для заполнения.")

    ok_deadline, days_left = validate_publication_deadline(app.publication_date)
    if not ok_deadline:
        raise HTTPException(
            status_code=400,
            detail=(
                f"До планируемой даты публикации осталось {days_left} рабочих дней "
                "(по Положению требуется не менее 15 рабочих дней). Отправка заблокирована."
            ),
        )

    files = db.scalars(
        select(ApplicationFile).where(ApplicationFile.application_id == app.id)
    ).all()
    kinds = {f.file_kind for f in files}
    if "material" not in kinds:
        raise HTTPException(
            status_code=400,
            detail="Необходимо загрузить файл материала (DOCX, PDF или TXT).",
        )
    if app.language.lower() != "ru" and "abstract_ru" not in kinds:
        raise HTTPException(
            status_code=400,
            detail="Для материалов на иностранном языке обязателен реферат/тезисы на русском языке.",
        )

    latest_content_at = max(
        [
            t
            for f in files
            if f.file_kind in ("material", "abstract_ru")
            and (t := _to_utc(f.created_at)) is not None
        ],
        default=None,
    )
    app_updated_at = _to_utc(app.updated_at)
    latest_scan_at = max(
        [
            t
            for f in files
            if f.file_kind == "author_ref_signed"
            and f.mime_type in (
                "application/pdf",
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
            and (t := _to_utc(f.created_at)) is not None
        ],
        default=None,
    )
    has_valid_scan = (
        latest_scan_at is not None
        and (latest_content_at is None or latest_scan_at >= latest_content_at)
        and (app_updated_at is None or latest_scan_at >= app_updated_at)
    )
    signed_at_utc = _to_utc(app.author_ref_signed_at)
    has_generated_ref = (
        signed_at_utc is not None
        and "author_ref_pdf" in kinds
        and (latest_content_at is None or signed_at_utc >= latest_content_at)
    )
    if app.is_student_work:
        if not (app.supervisor_name or "").strip() or not (has_valid_scan or has_generated_ref):
            raise HTTPException(
                status_code=400,
                detail="Для обучающегося необходима актуальная подписанная авторская справка с указанием научного руководителя (переформируйте или загрузите скан после внесения изменений).",
            )
    elif not (has_valid_scan or has_generated_ref):
        raise HTTPException(
            status_code=400,
            detail="Перед отправкой необходимо сформировать и подписать актуальную авторскую справку (или загрузить обновлённый подписанный скан).",
        )


@router.get("")
def list_applications(
    status_filter: str | None = Query(default=None, alias="status"),
    route: str | None = None,
    search: str | None = None,
    critical_only: bool = False,
    archived_only: bool = False,
    my_own: bool = False,
    author_id: int | None = None,
    scope: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role == "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Администратор не имеет доступа к заявкам и текстам материалов.",
        )

    stmt = (
        select(Application)
        .options(
            joinedload(Application.author),
            selectinload(Application.assignments).joinedload(CommissionAssignment.expert),
            selectinload(Application.reviews),
        )
        .order_by(Application.id.desc())
    )

    if my_own or scope == "mine" or current_user.role == "author":
        stmt = stmt.where(Application.author_id == current_user.id)
    elif current_user.role == "secretary":
        stmt = stmt.where(Application.submitted_at.is_not(None), Application.status != "draft")
        if author_id is not None:
            stmt = stmt.where(Application.author_id == author_id)
    elif current_user.role in ("expert", "chair"):
        assigned_ids = select(CommissionAssignment.application_id).where(
            CommissionAssignment.expert_id == current_user.id
        )
        stmt = stmt.where(Application.id.in_(assigned_ids))

    if status_filter:
        stmt = stmt.where(Application.status == status_filter)
    if route:
        stmt = stmt.where(Application.route == route.upper())
    if archived_only:
        stmt = stmt.where(Application.status.in_(["approved", "rejected", "archived"]))

    apps = db.scalars(stmt).all()
    results = [
        _serialize_application_summary(
            a,
            a.author,
            current_user_id=current_user.id,
            assignments=list(a.assignments),
            reviews=list(a.reviews),
        )
        for a in apps
    ]

    if search:
        q = search.strip().lower()
        results = [
            r for r in results
            if q in r["title"].lower()
            or (r["reg_number"] and q in r["reg_number"].lower())
            or (r["author_name"] and q in r["author_name"].lower())
        ]
    if critical_only:
        results = [r for r in results if r["is_deadline_critical"]]

    results.sort(key=lambda r: (not r["is_deadline_critical"], r["working_days_left"], -r["id"]))
    return results


@router.get("/export/csv")
def export_registry_csv(
    current_user: User = Depends(require_roles("secretary")),
    db: Session = Depends(get_db),
):
    apps = db.scalars(
        select(Application)
        .options(joinedload(Application.author))
        .where(
            Application.status.in_(["approved", "archived"]),
            Application.conclusion_decision == "approved",
            Application.chair_signed_at.is_not(None),
        )
        .order_by(Application.id.asc())
    ).all()

    buf = io.StringIO()
    writer = csv.writer(buf, delimiter=";")
    writer.writerow([
        "Рег. номер",
        "Автор",
        "Название материала",
        "Направление",
        "Маршрут",
        "Дата публикации",
        "Статус",
        "Номер заключения",
        "Решение",
    ])
    for a in apps:
        writer.writerow([
            _csv_safe(a.reg_number or f"ID-{a.id}"),
            _csv_safe(a.author.full_name if a.author else ""),
            _csv_safe(a.title),
            _csv_safe(a.direction),
            a.route,
            a.publication_date.isoformat(),
            a.status,
            _csv_safe(a.conclusion_reg_number or ""),
            _csv_safe(a.conclusion_decision or ""),
        ])

    data = ("\ufeff" + buf.getvalue()).encode("utf-8")
    return Response(
        content=data,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="expertise_registry.csv"',
            "Cache-Control": "no-store, no-cache, must-revalidate",
            "Pragma": "no-cache",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post("", dependencies=[Depends(verify_csrf)])
def create_application(
    payload: ApplicationCreateRequest,
    request: Request,
    current_user: User = Depends(require_roles("author", "expert", "chair", "secretary")),
    db: Session = Depends(get_db),
):
    clean_title = payload.title.strip()
    if not clean_title:
        raise HTTPException(status_code=400, detail="Название материала не может быть пустым.")

    route = determine_route(payload.direction)
    app = Application(
        author_id=current_user.id,
        title=clean_title,
        title_ru=payload.title_ru.strip() if payload.title_ru else None,
        material_type=payload.material_type.strip() or "статья",
        coauthors_json=json.dumps(payload.coauthors, ensure_ascii=False),
        editors_json=json.dumps(payload.editors, ensure_ascii=False),
        publication_place=payload.publication_place.strip(),
        publication_date=payload.publication_date,
        language=payload.language.strip().lower() or "ru",
        direction=payload.direction.strip() or "Прочие направления",
        route=route,
        pages_count=max(1, payload.pages_count),
        is_student_work=payload.is_student_work or current_user.is_student,
        supervisor_name=payload.supervisor_name or current_user.supervisor_name,
        status="draft",
    )
    db.add(app)
    db.flush()

    if payload.submit:
        _validate_submit_requirements(db, app)
        app.status = "pending"
        app.submitted_at = datetime.now(timezone.utc)

    ip = resolve_client_ip(request)
    log_audit(db, current_user, "CREATE_APPLICATION", "application", app.id, {"status": app.status}, ip)
    db.commit()
    return _serialize_application_detail(db, app)


@router.get("/publication-deadline")
def publication_deadline(
    publication_date: date,
    current_user: User = Depends(require_roles("author", "expert", "chair", "secretary")),
):
    allowed, days_left = validate_publication_deadline(publication_date)
    return {
        "allowed": allowed,
        "working_days_left": days_left,
        "max_upload_bytes": settings.MAX_UPLOAD_BYTES,
    }


@router.get("/{app_id}")
def get_application(
    app_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    app = db.get(Application, app_id)
    if not app:
        raise HTTPException(status_code=404, detail="Заявка не найдена.")
    if not _can_view_application(db, current_user, app):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Доступ к данной заявке запрещен.",
        )
    return _serialize_application_detail(db, app)


@router.put("/{app_id}", dependencies=[Depends(verify_csrf)])
def update_application(
    app_id: int,
    payload: ApplicationUpdateRequest,
    request: Request,
    current_user: User = Depends(require_roles("author", "expert", "chair", "secretary")),
    db: Session = Depends(get_db),
):
    app = db.get(Application, app_id, with_for_update=True)
    if not app:
        raise HTTPException(status_code=404, detail="Заявка не найдена.")
    if app.author_id != current_user.id:
        raise HTTPException(status_code=403, detail="Можно редактировать только собственные заявки.")
    if app.status not in ("draft", "returned"):
        raise HTTPException(status_code=400, detail="Редактирование доступно только для черновиков и возвращенных заявок.")

    if payload.title is not None:
        if not payload.title.strip():
            raise HTTPException(status_code=400, detail="Название материала не может быть пустым.")
        app.title = payload.title.strip()
    if payload.title_ru is not None:
        app.title_ru = payload.title_ru.strip() or None
    if payload.material_type is not None:
        app.material_type = payload.material_type.strip()
    if payload.coauthors is not None:
        app.coauthors_json = json.dumps(payload.coauthors, ensure_ascii=False)
    if payload.editors is not None:
        app.editors_json = json.dumps(payload.editors, ensure_ascii=False)
    if payload.publication_place is not None:
        app.publication_place = payload.publication_place.strip()
    if payload.publication_date is not None:
        app.publication_date = payload.publication_date
    if payload.language is not None:
        app.language = payload.language.strip().lower() or "ru"
    if payload.direction is not None:
        app.direction = payload.direction.strip()
        app.route = determine_route(app.direction)
    if payload.pages_count is not None:
        app.pages_count = max(1, payload.pages_count)
    if payload.is_student_work is not None:
        app.is_student_work = payload.is_student_work or current_user.is_student
    if payload.supervisor_name is not None:
        app.supervisor_name = payload.supervisor_name

    now_utc = datetime.now(timezone.utc)
    app.author_ref_signed_at = None
    app.updated_at = now_utc

    ip = resolve_client_ip(request)
    log_audit(db, current_user, "UPDATE_APPLICATION", "application", app.id, {}, ip)
    db.commit()
    return _serialize_application_detail(db, app)


@router.post("/{app_id}/files", dependencies=[Depends(verify_csrf)])
async def upload_application_file(
    app_id: int,
    request: Request,
    file_kind: str = Form(...),
    file: UploadFile = File(...),
    display_name: str | None = Form(default=None),
    auto_rename: bool = Form(default=False),
    current_user: User = Depends(require_roles("author", "expert", "chair", "secretary")),
    db: Session = Depends(get_db),
):
    app = db.get(Application, app_id, with_for_update=True)
    if not app:
        raise HTTPException(status_code=404, detail="Заявка не найдена.")
    if app.author_id != current_user.id:
        raise HTTPException(status_code=403, detail="Загрузка файлов разрешена только автору заявки.")
    if app.status not in ("draft", "returned"):
        raise HTTPException(status_code=400, detail="Файлы можно загружать только до приема заявки секретарем.")
    if file_kind not in VALID_FILE_KINDS:
        raise HTTPException(status_code=400, detail="Неизвестный тип файла.")

    filename = file.filename or "document.docx"
    content = await read_upload_limited(file, settings.MAX_UPLOAD_BYTES)
    ext, mime_type = validate_upload(filename, content)
    if file_kind == "author_ref_signed" and ext not in (".pdf", ".docx"):
        raise HTTPException(status_code=400, detail="Прикрепите подписанную справку в PDF или DOCX.")

    extracted_text = extract_text_from_bytes(filename, content)
    version = _next_file_version(db, app.id, file_kind)

    if display_name and display_name.strip():
        final_filename = sanitize_display_filename(display_name, filename)
    elif auto_rename:
        final_filename = build_meaningful_filename(
            filename,
            file_kind,
            app.reg_number or f"Заявка-{app.id}",
            current_user.full_name,
            version,
        )
    else:
        final_filename = filename

    if len(final_filename) > 255:
        raise HTTPException(status_code=400, detail="Сократите имя файла до 255 символов.")
    stored_name, sha256, size_bytes = save_file_bytes(filename, content)
    now_utc = datetime.now(timezone.utc)
    record = ApplicationFile(
        application_id=app.id,
        file_kind=file_kind,
        original_filename=final_filename,
        stored_filename=stored_name,
        mime_type=mime_type,
        size_bytes=size_bytes,
        version=version,
        sha256=sha256,
        uploaded_by=current_user.id,
        signed_by=current_user.full_name if file_kind == "author_ref_signed" else None,
        signed_at=now_utc if file_kind == "author_ref_signed" else None,
        extracted_text=extracted_text,
        created_at=now_utc,
    )
    db.add(record)
    if file_kind in ("material", "abstract_ru"):
        app.author_ref_signed_at = None
        app.updated_at = now_utc
    db.flush()

    ip = resolve_client_ip(request)
    log_audit(
        db,
        current_user,
        "UPLOAD_FILE",
        "application_file",
        record.id,
        {
            "application_id": app.id,
            "file_kind": file_kind,
            "version": version,
        },
        ip,
    )
    db.commit()
    return {
        "id": record.id,
        "file_kind": record.file_kind,
        "original_filename": record.original_filename,
        "version": record.version,
        "size_bytes": record.size_bytes,
    }


def _template_heading(db: Session, code: str, default: str) -> str:
    item = db.scalar(select(DirectoryItem).where(
        DirectoryItem.category == "doc_template",
        DirectoryItem.code == code,
        DirectoryItem.is_active.is_(True),
    ))
    if item:
        try:
            heading = json.loads(item.meta_json).get("heading")
            if isinstance(heading, str) and heading.strip():
                return heading.strip()
        except (ValueError, AttributeError):
            pass
    return default


@router.post("/{app_id}/generate-author-ref", dependencies=[Depends(verify_csrf)])
def generate_author_ref(
    app_id: int,
    request: Request,
    current_user: User = Depends(require_roles("author", "expert", "chair", "secretary")),
    db: Session = Depends(get_db),
):
    app = db.get(Application, app_id, with_for_update=True)
    if not app:
        raise HTTPException(status_code=404, detail="Заявка не найдена.")
    if app.author_id != current_user.id:
        raise HTTPException(status_code=403, detail="Подписывать авторскую справку может только автор.")
    if app.status not in ("draft", "returned"):
        raise HTTPException(
            status_code=400,
            detail="Формирование авторской справки доступно только для черновика или возвращенной заявки.",
        )

    signed_at = datetime.now(timezone.utc)
    app.author_ref_signed_at = signed_at

    heading = _template_heading(db, "TPL_AUTHOR_REF", "АВТОРСКАЯ СПРАВКА")
    pdf_bytes = generate_author_reference_pdf(app, current_user, signed_at, heading)
    pdf_stored, pdf_sha, pdf_len = save_file_bytes("author_ref.pdf", pdf_bytes)
    pdf_ver = _next_file_version(db, app.id, "author_ref_pdf")
    db.add(
        ApplicationFile(
            application_id=app.id,
            file_kind="author_ref_pdf",
            original_filename=f"Авторская_справка_v{pdf_ver}.pdf",
            stored_filename=pdf_stored,
            mime_type="application/pdf",
            size_bytes=pdf_len,
            version=pdf_ver,
            sha256=pdf_sha,
            uploaded_by=current_user.id,
            signed_by=current_user.full_name,
            signed_at=signed_at,
            extracted_text=extract_text_from_bytes("author_ref.pdf", pdf_bytes),
        )
    )

    docx_bytes = generate_author_reference_docx(app, current_user, signed_at, heading)
    docx_stored, docx_sha, docx_len = save_file_bytes("author_ref.docx", docx_bytes)
    docx_ver = _next_file_version(db, app.id, "author_ref_docx")
    db.add(
        ApplicationFile(
            application_id=app.id,
            file_kind="author_ref_docx",
            original_filename=f"Авторская_справка_v{docx_ver}.docx",
            stored_filename=docx_stored,
            mime_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            size_bytes=docx_len,
            version=docx_ver,
            sha256=docx_sha,
            uploaded_by=current_user.id,
            signed_by=current_user.full_name,
            signed_at=signed_at,
            extracted_text=extract_text_from_bytes("author_ref.docx", docx_bytes),
        )
    )

    ip = resolve_client_ip(request)
    log_audit(
        db,
        current_user,
        "SIGN_AUTHOR_REFERENCE",
        "application",
        app.id,
        {"signed_by": current_user.full_name, "signed_at": signed_at.isoformat()},
        ip,
    )
    db.commit()
    return _serialize_application_detail(db, app)


@router.post("/{app_id}/submit", dependencies=[Depends(verify_csrf)])
def submit_application(
    app_id: int,
    request: Request,
    current_user: User = Depends(require_roles("author", "expert", "chair", "secretary")),
    db: Session = Depends(get_db),
):
    app = db.get(Application, app_id, with_for_update=True)
    if not app:
        raise HTTPException(status_code=404, detail="Заявка не найдена.")
    if app.author_id != current_user.id:
        raise HTTPException(status_code=403, detail="Отправить можно только собственную заявку.")
    if app.status not in ("draft", "returned"):
        raise HTTPException(status_code=400, detail="Заявка уже отправлена.")

    _validate_submit_requirements(db, app)
    app.status = "pending"
    app.submitted_at = datetime.now(timezone.utc)
    app.return_reason = None
    app.secretary_comment = None
    app.review_deadline = None
    app.conclusion_decision = None
    app.conclusion_text = None
    app.conclusion_reg_date = None
    app.chair_signed_at = None
    app.chair_signed_by = None

    ip = resolve_client_ip(request)
    log_audit(db, current_user, "SUBMIT_APPLICATION", "application", app.id, {}, ip)
    db.commit()
    return _serialize_application_detail(db, app)


@router.post("/{app_id}/withdraw", dependencies=[Depends(verify_csrf)])
def withdraw_application(
    app_id: int,
    request: Request,
    current_user: User = Depends(require_roles("author", "expert", "chair", "secretary")),
    db: Session = Depends(get_db),
):
    app = db.get(Application, app_id, with_for_update=True)
    if not app:
        raise HTTPException(status_code=404, detail="Заявка не найдена.")
    if app.author_id != current_user.id:
        raise HTTPException(status_code=403, detail="Отозвать можно только собственную заявку.")
    if app.status not in ("draft", "pending", "returned") or app.accepted_at is not None:
        raise HTTPException(
            status_code=400,
            detail="Отзыв заявки возможен только до ее приема секретарем КВЭК.",
        )

    app.status = "withdrawn"
    ip = resolve_client_ip(request)
    log_audit(db, current_user, "WITHDRAW_APPLICATION", "application", app.id, {}, ip)
    db.commit()
    return _serialize_application_detail(db, app)


@router.get("/{app_id}/files/{file_id}/preview")
def preview_application_file(
    app_id: int,
    file_id: int,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    app = db.get(Application, app_id)
    if not app or not _can_view_application(db, current_user, app):
        raise HTTPException(status_code=403, detail="Доступ к материалам заявки запрещен.")

    f = db.get(ApplicationFile, file_id)
    if not f or f.application_id != app.id:
        raise HTTPException(status_code=404, detail="Файл не найден.")

    ip = resolve_client_ip(request)
    log_audit(db, current_user, "PREVIEW_FILE", "application_file", f.id, {"application_id": app.id}, ip)
    db.commit()

    is_protected = (
        current_user.role in ("expert", "chair")
        and app.author_id != current_user.id
        and f.file_kind in ("material", "abstract_ru")
    )

    from fastapi.responses import JSONResponse

    return JSONResponse(
        content={
            "id": f.id,
            "file_kind": f.file_kind,
            "original_filename": f.original_filename,
            "mime_type": f.mime_type,
            "version": f.version,
            "extracted_text": f.extracted_text or "",
            "inline_url": (
                None
                if is_protected
                else (
                    f"/applications/{app.id}/files/{f.id}/inline"
                    if f.mime_type == "application/pdf"
                    else None
                )
            ),
            "protected": is_protected,
            "watermark": (
                f"{current_user.full_name} · {current_user.login}"
                if is_protected
                else None
            ),
        },
        headers={
            "Cache-Control": "no-store, no-cache, must-revalidate",
            "Pragma": "no-cache",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get("/{app_id}/files/{file_id}/inline")
def inline_application_file(
    app_id: int,
    file_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    app = db.get(Application, app_id)
    if not app or not _can_view_application(db, current_user, app):
        raise HTTPException(status_code=403, detail="Доступ к материалам заявки запрещен.")

    f = db.get(ApplicationFile, file_id)
    if not f or f.application_id != app.id:
        raise HTTPException(status_code=404, detail="Файл не найден.")

    # По ТЗ п. 2.4: для эксперта прямое открытие исходного PDF чужой заявки запрещено (без панели сохранения/копирования)
    if (
        current_user.role in ("expert", "chair")
        and app.author_id != current_user.id
        and f.file_kind in ("material", "abstract_ru")
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Прямое открытие исходных файлов материалов экспертом ограничено. Используйте защищенный просмотр.",
        )

    data = read_stored_file(f.stored_filename)
    return Response(
        content=data,
        media_type=f.mime_type,
        headers={
            "Content-Disposition": "inline",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store, no-cache, must-revalidate",
            "Pragma": "no-cache",
        },
    )


@router.get("/{app_id}/files/{file_id}/download")
def download_application_file(
    app_id: int,
    file_id: int,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    app = db.get(Application, app_id)
    if not app or not _can_view_application(db, current_user, app):
        raise HTTPException(status_code=403, detail="Доступ к файлу запрещен.")

    f = db.get(ApplicationFile, file_id)
    if not f or f.application_id != app.id:
        raise HTTPException(status_code=404, detail="Файл не найден.")

    # По ТЗ п. 2.4: для эксперта скачивание исходных материалов чужих заявок ограничено (только просмотр в браузере)
    if (
        current_user.role in ("expert", "chair")
        and app.author_id != current_user.id
        and f.file_kind in ("material", "abstract_ru")
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Скачивание материалов и рефератов экспертом ограничено. Используйте просмотр в браузере.",
        )

    data = read_stored_file(f.stored_filename)
    ip = resolve_client_ip(request)
    log_audit(db, current_user, "DOWNLOAD_FILE", "application_file", f.id, {"application_id": app.id}, ip)
    db.commit()

    return Response(
        content=data,
        media_type=f.mime_type,
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(f.original_filename)}",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store, no-cache, must-revalidate",
            "Pragma": "no-cache",
        },
    )


@router.post("/{app_id}/accept", dependencies=[Depends(verify_csrf)])
def accept_application(
    app_id: int,
    request: Request,
    current_user: User = Depends(require_roles("secretary")),
    db: Session = Depends(get_db),
):
    app = db.get(Application, app_id, with_for_update=True)
    if not app:
        raise HTTPException(status_code=404, detail="Заявка не найдена.")
    if app.status != "pending":
        raise HTTPException(status_code=400, detail="Принять можно только заявку со статусом «На проверке».")

    app.accepted_at = datetime.now(timezone.utc)
    app.status = "accepted"
    if not app.review_deadline:
        app.review_deadline = add_working_days(sirius_today(), 7)

    if not app.reg_number:
        year = sirius_today().year
        number = app.id
        while True:
            candidate = f"ЭК-{year}-{number:04d}"
            try:
                with db.begin_nested():
                    app.reg_number = candidate
                break
            except IntegrityError:
                if not db.scalar(select(Application.id).where(Application.reg_number == candidate)):
                    raise
                number += 1

    ip = resolve_client_ip(request)
    log_audit(db, current_user, "ACCEPT_APPLICATION", "application", app.id, {"reg_number": app.reg_number}, ip)
    db.commit()
    return _serialize_application_detail(db, app)


@router.post("/{app_id}/return", dependencies=[Depends(verify_csrf)])
def return_application(
    app_id: int,
    payload: ReturnRequest,
    request: Request,
    current_user: User = Depends(require_roles("secretary")),
    db: Session = Depends(get_db),
):
    app = db.get(Application, app_id, with_for_update=True)
    if not app:
        raise HTTPException(status_code=404, detail="Заявка не найдена.")
    if app.status not in ("pending", "accepted", "reviews_collected", "extra_review"):
        raise HTTPException(status_code=400, detail="Возврат невозможен на текущем этапе.")
    if not payload.reason.strip():
        raise HTTPException(status_code=400, detail="Укажите причину возврата.")

    app.status = "returned"
    app.return_reason = payload.reason.strip()
    app.secretary_comment = payload.comment.strip() or None

    # Отзываем доступ прежней комиссии и сбрасываем устаревшие мнения при возврате
    db.query(CommissionAssignment).filter(CommissionAssignment.application_id == app.id).delete()
    db.query(ExpertReview).filter(ExpertReview.application_id == app.id).delete()

    ip = resolve_client_ip(request)
    log_audit(
        db,
        current_user,
        "RETURN_APPLICATION",
        "application",
        app.id,
        {"status": app.status},
        ip,
    )
    db.commit()
    return _serialize_application_detail(db, app)


@router.patch("/{app_id}/direction", dependencies=[Depends(verify_csrf)])
def update_application_direction(
    app_id: int,
    payload: DirectionUpdateRequest,
    request: Request,
    current_user: User = Depends(require_roles("secretary")),
    db: Session = Depends(get_db),
):
    app = db.get(Application, app_id, with_for_update=True)
    if not app:
        raise HTTPException(status_code=404, detail="Заявка не найдена.")
    if app.status not in ("pending", "accepted"):
        raise HTTPException(
            status_code=400,
            detail="Изменение направления доступно только на этапе проверки или до запуска экспертизы.",
        )
    clean_dir = payload.direction.strip()
    if not clean_dir:
        raise HTTPException(status_code=400, detail="Укажите направление.")
    app.direction = clean_dir
    app.route = determine_route(clean_dir)

    ip = resolve_client_ip(request)
    log_audit(
        db,
        current_user,
        "UPDATE_DIRECTION",
        "application",
        app.id,
        {"route": app.route},
        ip,
    )
    db.commit()
    return _serialize_application_detail(db, app)


def _update_review_status(db: Session, app: Application) -> None:
    db.flush()
    assignments = db.scalars(
        select(CommissionAssignment).where(CommissionAssignment.application_id == app.id)
    ).all()
    active_ids = [a.expert_id for a in assignments]
    reviews = db.scalars(
        select(ExpertReview).where(
            ExpertReview.application_id == app.id,
            ExpertReview.expert_id.in_(active_ids),
        )
    ).all()
    if len(active_ids) < 3 or len(reviews) != len(active_ids):
        app.status = "in_review"
    else:
        app.status = "extra_review" if requires_extra_review(reviews) else "reviews_collected"


@router.post("/{app_id}/auto-route", dependencies=[Depends(verify_csrf)])
def auto_route_application(
    app_id: int,
    payload: AutoRouteRequest,
    request: Request,
    current_user: User = Depends(require_roles("secretary")),
    db: Session = Depends(get_db),
):
    app = db.get(Application, app_id, with_for_update=True)
    if not app:
        raise HTTPException(status_code=404, detail="Заявка не найдена.")
    if app.status not in ("accepted", "in_review", "extra_review"):
        raise HTTPException(
            status_code=400,
            detail="Назначение комиссии доступно только для принятой заявки (статус «Принята» или «На экспертизе»).",
        )

    if payload.direction and payload.direction.strip():
        if app.status != "accepted" and payload.direction.strip() != app.direction:
            raise HTTPException(status_code=400, detail="После начала экспертизы направление изменить нельзя.")
        app.direction = payload.direction.strip()
        app.route = determine_route(app.direction)

    selection = auto_select_commission(db, app)
    if payload.apply:
        minimum = selection["minimum_members"]
        if len(selection["members"]) < minimum:
            raise HTTPException(
                status_code=400,
                detail=f"Нужно назначить не менее {minimum} участников комиссии без конфликта интересов.",
            )
        if not any(member["role_in_commission"] == "chair" for member in selection["members"]):
            raise HTTPException(
                status_code=400,
                detail="Для начала экспертизы назначьте доступного председателя КВЭК.",
            )
        app.route = selection["route"]
        app.review_deadline = payload.review_deadline or app.review_deadline or add_working_days(sirius_today(), 7)
        new_member_ids = [m["expert_id"] for m in selection["members"]]
        db.query(CommissionAssignment).filter(CommissionAssignment.application_id == app.id).delete()
        db.query(ExpertReview).filter(
            ExpertReview.application_id == app.id,
            ~ExpertReview.expert_id.in_(new_member_ids),
        ).delete(synchronize_session=False)
        for m in selection["members"]:
            db.add(
                CommissionAssignment(
                    application_id=app.id,
                    expert_id=m["expert_id"],
                    role_in_commission=m["role_in_commission"],
                    replaced_expert_id=m["replaced_expert_id"],
                    assignment_reason=m["assignment_reason"],
                )
            )
        _update_review_status(db, app)
        ip = resolve_client_ip(request)
        log_audit(
            db,
            current_user,
            "AUTO_ROUTE_COMMISSION",
            "application",
            app.id,
            {"route": selection["route"], "members_count": len(new_member_ids)},
            ip,
        )
        db.commit()

    return {
        "suggestion": selection,
        "application": _serialize_application_detail(db, app) if payload.apply else None,
    }


@router.put("/{app_id}/commission", dependencies=[Depends(verify_csrf)])
def set_commission(
    app_id: int,
    payload: CommissionSetRequest,
    request: Request,
    current_user: User = Depends(require_roles("secretary")),
    db: Session = Depends(get_db),
):
    app = db.get(Application, app_id, with_for_update=True)
    if not app:
        raise HTTPException(status_code=404, detail="Заявка не найдена.")
    if app.status not in ("accepted", "in_review", "extra_review"):
        raise HTTPException(
            status_code=400,
            detail="Изменение комиссии доступно только для принятой заявки или на этапе экспертизы.",
        )

    unique_ids = list(dict.fromkeys(payload.expert_ids))
    minimum = minimum_commission_size(db)
    if len(unique_ids) < minimum:
        raise HTTPException(
            status_code=400,
            detail=f"Минимальный состав комиссии: {minimum} чел.",
        )

    author_user = db.get(User, app.author_id)
    experts = db.scalars(select(User).where(User.id.in_(unique_ids))).all()
    if len(experts) != len(unique_ids):
        raise HTTPException(status_code=404, detail="Один или несколько выбранных экспертов не найдены.")

    has_chair = any(e.role == "chair" for e in experts)
    if not has_chair:
        raise HTTPException(
            status_code=400,
            detail="В состав комиссии должен входить Председатель КВЭК.",
        )

    for exp in experts:
        if not exp.is_active or exp.role not in ("expert", "chair"):
            raise HTTPException(status_code=400, detail=f"{exp.full_name} не является активным экспертом.")
        if not exp.expert_profile or exp.expert_profile.status != "available":
            raise HTTPException(status_code=400, detail=f"{exp.full_name} сейчас недоступен для назначения.")
        conflict, msg = has_conflict_of_interest(exp, app, author_user)
        if conflict:
            raise HTTPException(status_code=400, detail=f"Нарушение Положения: {msg}.")

    db.query(CommissionAssignment).filter(CommissionAssignment.application_id == app.id).delete()
    db.query(ExpertReview).filter(
        ExpertReview.application_id == app.id,
        ~ExpertReview.expert_id.in_(unique_ids),
    ).delete(synchronize_session=False)
    for exp in experts:
        db.add(
            CommissionAssignment(
                application_id=app.id,
                expert_id=exp.id,
                role_in_commission="chair" if exp.role == "chair" else "member",
                assignment_reason="Назначен секретарем КВЭК",
            )
        )

    if payload.direction and payload.direction.strip():
        if app.status != "accepted" and payload.direction.strip() != app.direction:
            raise HTTPException(status_code=400, detail="После начала экспертизы направление изменить нельзя.")
        app.direction = payload.direction.strip()
        app.route = determine_route(app.direction)
    if payload.review_deadline:
        app.review_deadline = payload.review_deadline
    if payload.start_review or app.status != "accepted":
        _update_review_status(db, app)

    ip = resolve_client_ip(request)
    log_audit(
        db,
        current_user,
        "SET_COMMISSION",
        "application",
        app.id,
        {"members_count": len(unique_ids), "route": app.route},
        ip,
    )
    db.commit()
    return _serialize_application_detail(db, app)


def _review_formulations(db: Session, *, active_only: bool) -> dict[str, str]:
    items = db.scalars(select(DirectoryItem).where(DirectoryItem.category == "checkbox_formula")).all()
    formulations = CHECKBOX_FORMULATIONS.copy()
    for item in items:
        if item.code not in CHECKBOX_FORMULATIONS:
            continue
        if active_only and not item.is_active:
            formulations.pop(item.code, None)
        else:
            formulations[item.code] = item.name
    return formulations


@router.post("/{app_id}/reviews", dependencies=[Depends(verify_csrf)])
def submit_expert_review(
    app_id: int,
    payload: ReviewSubmitRequest,
    request: Request,
    current_user: User = Depends(require_roles("expert", "chair")),
    db: Session = Depends(get_db),
):
    app = db.get(Application, app_id, with_for_update=True)
    if not app:
        raise HTTPException(status_code=404, detail="Заявка не найдена.")

    # Жёсткий серверный запрет самоэкспертизы и конфликта интересов
    author_user = db.get(User, app.author_id)
    conflict, conflict_msg = has_conflict_of_interest(current_user, app, author_user)
    if conflict:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Самоэкспертиза запрещена Положением: {conflict_msg}.",
        )

    assigned = db.scalar(
        select(CommissionAssignment.id).where(
            CommissionAssignment.application_id == app.id,
            CommissionAssignment.expert_id == current_user.id,
        )
    )
    if not assigned:
        raise HTTPException(status_code=403, detail="Вы не назначены экспертом по этой заявке.")
    if app.status not in ("in_review", "extra_review", "reviews_collected"):
        raise HTTPException(
            status_code=400,
            detail="Внесение или изменение экспертного мнения недоступно на текущей стадии заявки.",
        )

    codes = list(dict.fromkeys(c.strip().upper() for c in payload.checkboxes))
    available = _review_formulations(db, active_only=True)
    if not codes or any(c not in available for c in codes):
        raise HTTPException(status_code=400, detail="Выберите пункты из перечня А–Ж.")
    if (
        {"А", "В"} <= set(codes)
        or ("Б" in codes and ("Г" in codes or "Д" in codes))
        or len({"В", "Д", "Ж"}.intersection(codes)) > 1
    ):
        raise HTTPException(status_code=400, detail="Выбраны взаимоисключающие формулировки.")
    if not payload.motivated_opinion.strip():
        raise HTTPException(status_code=400, detail="Укажите мотивированное мнение эксперта.")
    decision = review_decision(codes)
    if payload.decision is not None and payload.decision != decision:
        raise HTTPException(status_code=400, detail="Решение должно соответствовать выбранным формулировкам.")

    review = db.scalar(
        select(ExpertReview).where(
            ExpertReview.application_id == app.id,
            ExpertReview.expert_id == current_user.id,
        )
    )
    now = datetime.now(timezone.utc)
    if review:
        review.checkboxes_json = json.dumps(codes, ensure_ascii=False)
        review.motivated_opinion = payload.motivated_opinion.strip()
        review.decision = decision
        review.signed_at = now
    else:
        review = ExpertReview(
            application_id=app.id,
            expert_id=current_user.id,
            checkboxes_json=json.dumps(codes, ensure_ascii=False),
            motivated_opinion=payload.motivated_opinion.strip(),
            decision=decision,
            signed_at=now,
        )
        db.add(review)
    _update_review_status(db, app)

    ip = resolve_client_ip(request)
    log_audit(
        db,
        current_user,
        "SUBMIT_EXPERT_REVIEW",
        "application",
        app.id,
        {"checkboxes": codes, "decision": decision},
        ip,
    )
    db.commit()
    return _serialize_application_detail(db, app)


def _next_conclusion_number(db: Session, year: int) -> str:
    prefix = f"ЗК-{year}-"
    if db.get_bind().dialect.name == "postgresql":
        db.execute(select(func.pg_advisory_xact_lock(1557, year)))
    numbers = db.scalars(
        select(Application.conclusion_reg_number).where(Application.conclusion_reg_number.startswith(prefix))
    )
    last_number = max((int(n[len(prefix):]) for n in numbers if n[len(prefix):].isdecimal()), default=0)
    return f"{prefix}{last_number + 1:04d}"


@router.post("/{app_id}/conclusion", dependencies=[Depends(verify_csrf)])
def generate_conclusion(
    app_id: int,
    request: Request,
    current_user: User = Depends(require_roles("secretary")),
    db: Session = Depends(get_db),
):
    app = db.get(Application, app_id, with_for_update=True)
    if not app:
        raise HTTPException(status_code=404, detail="Заявка не найдена.")
    if app.status not in ("reviews_collected", "extra_review"):
        raise HTTPException(
            status_code=400,
            detail="Формирование заключения доступно только после сбора всех экспертных мнений.",
        )

    assignments = db.scalars(
        select(CommissionAssignment)
        .options(joinedload(CommissionAssignment.expert))
        .where(CommissionAssignment.application_id == app.id)
    ).all()
    active_ids = [a.expert_id for a in assignments]
    reviews = (
        db.scalars(
            select(ExpertReview).where(
                ExpertReview.application_id == app.id,
                ExpertReview.expert_id.in_(active_ids),
            )
        ).all()
        if active_ids
        else []
    )
    if len(active_ids) < 3 or len(reviews) < max(3, len(active_ids)):
        raise HTTPException(
            status_code=400,
            detail="Недостаточно актуальных экспертных мнений от действующего состава комиссии (минимум 3).",
        )

    decision, text = assemble_conclusion_text(app, reviews, _review_formulations(db, active_only=False))
    app.status = "on_signing"
    app.conclusion_reg_date = sirius_today()
    if not app.conclusion_reg_number:
        db.flush()
        app.conclusion_reg_number = _next_conclusion_number(db, app.conclusion_reg_date.year)
    app.chair_signed_at = None
    app.chair_signed_by = None
    app.conclusion_decision = decision
    app.conclusion_text = text

    author_user = db.get(User, app.author_id)
    comm_users = [a.expert for a in assignments]

    heading = _template_heading(db, "TPL_CONCLUSION", "ЭКСПЕРТНОЕ ЗАКЛЮЧЕНИЕ")
    pdf_bytes = generate_conclusion_pdf(app, author_user, comm_users, reviews, heading)
    pdf_stored, pdf_sha, pdf_len = save_file_bytes("conclusion.pdf", pdf_bytes)
    pdf_ver = _next_file_version(db, app.id, "conclusion_pdf")
    db.add(
        ApplicationFile(
            application_id=app.id,
            file_kind="conclusion_pdf",
            original_filename=f"Заключение_{app.conclusion_reg_number}_v{pdf_ver}.pdf",
            stored_filename=pdf_stored,
            mime_type="application/pdf",
            size_bytes=pdf_len,
            version=pdf_ver,
            sha256=pdf_sha,
            uploaded_by=current_user.id,
            extracted_text=extract_text_from_bytes("conclusion.pdf", pdf_bytes),
        )
    )

    docx_bytes = generate_conclusion_docx(app, author_user, comm_users, reviews, heading)
    docx_stored, docx_sha, docx_len = save_file_bytes("conclusion.docx", docx_bytes)
    docx_ver = _next_file_version(db, app.id, "conclusion_docx")
    db.add(
        ApplicationFile(
            application_id=app.id,
            file_kind="conclusion_docx",
            original_filename=f"Заключение_{app.conclusion_reg_number}_v{docx_ver}.docx",
            stored_filename=docx_stored,
            mime_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            size_bytes=docx_len,
            version=docx_ver,
            sha256=docx_sha,
            uploaded_by=current_user.id,
            extracted_text=extract_text_from_bytes("conclusion.docx", docx_bytes),
        )
    )

    ip = resolve_client_ip(request)
    log_audit(
        db,
        current_user,
        "GENERATE_CONCLUSION",
        "application",
        app.id,
        {"conclusion_reg_number": app.conclusion_reg_number, "decision": decision},
        ip,
    )
    db.commit()
    return _serialize_application_detail(db, app)


@router.post("/{app_id}/approve", dependencies=[Depends(verify_csrf)])
def approve_conclusion(
    app_id: int,
    request: Request,
    current_user: User = Depends(require_roles("chair")),
    db: Session = Depends(get_db),
):
    app = db.get(Application, app_id, with_for_update=True)
    if not app:
        raise HTTPException(status_code=404, detail="Заявка не найдена.")

    author_user = db.get(User, app.author_id)
    conflict, conflict_msg = has_conflict_of_interest(current_user, app, author_user)
    if conflict:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Самоутверждение запрещено Положением: {conflict_msg}.",
        )

    assignments = db.scalars(
        select(CommissionAssignment)
        .options(joinedload(CommissionAssignment.expert))
        .where(CommissionAssignment.application_id == app.id)
    ).all()
    active_ids = [a.expert_id for a in assignments]
    if not any(a.expert_id == current_user.id and a.role_in_commission == "chair" for a in assignments):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Утверждать заключение может только назначенный Председатель КВЭК.",
        )

    if app.status != "on_signing":
        raise HTTPException(status_code=400, detail="Заявка не находится на утверждении.")

    reviews = (
        db.scalars(
            select(ExpertReview).where(
                ExpertReview.application_id == app.id,
                ExpertReview.expert_id.in_(active_ids),
            )
        ).all()
        if active_ids
        else []
    )
    if len(active_ids) < 3 or len(reviews) != len(active_ids):
        raise HTTPException(status_code=400, detail="Кворум действующей комиссии (минимум 3 эксперта) не собран.")

    now = datetime.now(timezone.utc)
    app.chair_signed_at = now
    app.chair_signed_by = current_user.full_name
    if app.conclusion_decision == "rejected":
        app.status = "rejected"
    elif app.conclusion_decision == "extra_review":
        app.status = "extra_review"
    elif app.conclusion_decision == "returned":
        app.status = "returned"
        app.return_reason = app.return_reason or "Возврат автору по итогам экспертизы КВЭК (пункт Ж)"
    elif app.conclusion_decision == "approved":
        app.status = "approved"
    else:
        raise HTTPException(status_code=400, detail="Сформируйте заключение с итоговым решением комиссии.")
    comm_users = [a.expert for a in assignments]

    heading = _template_heading(db, "TPL_CONCLUSION", "ЭКСПЕРТНОЕ ЗАКЛЮЧЕНИЕ")
    pdf_bytes = generate_conclusion_pdf(app, author_user, comm_users, reviews, heading)
    pdf_stored, pdf_sha, pdf_len = save_file_bytes("conclusion_signed.pdf", pdf_bytes)
    pdf_ver = _next_file_version(db, app.id, "conclusion_pdf")
    db.add(
        ApplicationFile(
            application_id=app.id,
            file_kind="conclusion_pdf",
            original_filename=f"Заключение_{app.conclusion_reg_number}_v{pdf_ver}_утв.pdf",
            stored_filename=pdf_stored,
            mime_type="application/pdf",
            size_bytes=pdf_len,
            version=pdf_ver,
            sha256=pdf_sha,
            uploaded_by=current_user.id,
            signed_by=current_user.full_name,
            signed_at=now,
            extracted_text=extract_text_from_bytes("conclusion_signed.pdf", pdf_bytes),
        )
    )

    docx_bytes = generate_conclusion_docx(app, author_user, comm_users, reviews, heading)
    docx_stored, docx_sha, docx_len = save_file_bytes("conclusion_signed.docx", docx_bytes)
    docx_ver = _next_file_version(db, app.id, "conclusion_docx")
    db.add(
        ApplicationFile(
            application_id=app.id,
            file_kind="conclusion_docx",
            original_filename=f"Заключение_{app.conclusion_reg_number}_v{docx_ver}_утв.docx",
            stored_filename=docx_stored,
            mime_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            size_bytes=docx_len,
            version=docx_ver,
            sha256=docx_sha,
            uploaded_by=current_user.id,
            signed_by=current_user.full_name,
            signed_at=now,
            extracted_text=extract_text_from_bytes("conclusion_signed.docx", docx_bytes),
        )
    )

    if app.status == "returned":
        db.query(CommissionAssignment).filter(CommissionAssignment.application_id == app.id).delete()
        db.query(ExpertReview).filter(ExpertReview.application_id == app.id).delete()

    ip = resolve_client_ip(request)
    log_audit(
        db,
        current_user,
        "APPROVE_CONCLUSION",
        "application",
        app.id,
        {"status": app.status, "user_id": current_user.id},
        ip,
    )
    db.commit()
    return _serialize_application_detail(db, app)


@router.post("/{app_id}/archive", dependencies=[Depends(verify_csrf)])
def archive_application(
    app_id: int,
    request: Request,
    current_user: User = Depends(require_roles("secretary")),
    db: Session = Depends(get_db),
):
    app = db.get(Application, app_id, with_for_update=True)
    if not app:
        raise HTTPException(status_code=404, detail="Заявка не найдена.")
    if app.status not in ("approved", "rejected"):
        raise HTTPException(status_code=400, detail="В архив можно передать только завершенную заявку.")

    app.status = "archived"
    ip = resolve_client_ip(request)
    log_audit(db, current_user, "ARCHIVE_APPLICATION", "application", app.id, {}, ip)
    db.commit()
    return _serialize_application_detail(db, app)


import re as _ai_re
import threading as _ai_threading
import time as _ai_time
from typing import Literal as _AiLiteral
from app.models.models import AiTrainingExample
from app.services.ai_adapter import chat_with_ai

_AI_RATE: dict[int, list[float]] = {}
_AI_TRAIN_RATE: dict[int, list[float]] = {}
_AI_RATE_LOCK = _ai_threading.Lock()

from pydantic import Field


class AiHistoryMessage(BaseModel):
    role: _AiLiteral["user", "assistant"]
    text: str = Field(min_length=1, max_length=800)


class AiChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=1200)
    history: list[AiHistoryMessage] = Field(default_factory=list, max_length=6)
    file_id: int | None = None


class AiTrainIn(BaseModel):
    pattern_note: str = Field(min_length=3, max_length=300)


def _check_ai_rate(bucket: dict[int, list[float]], user_id: int, limit: int, err_msg: str) -> None:
    now = _ai_time.time()
    with _AI_RATE_LOCK:
        if len(bucket) > 500:
            stale = [uid for uid, ts in bucket.items() if not ts or now - ts[-1] >= 60]
            for uid in stale:
                del bucket[uid]
        hist = [t for t in bucket.get(user_id, []) if now - t < 60]
        if len(hist) >= limit:
            raise HTTPException(status_code=429, detail=err_msg)
        hist.append(now)
        bucket[user_id] = hist


def _ai_materials(db: Session, app_id: int) -> list[ApplicationFile]:
    files = db.scalars(
        select(ApplicationFile)
        .where(ApplicationFile.application_id == app_id, ApplicationFile.file_kind.in_(("material", "abstract_ru")))
        .order_by(ApplicationFile.version.desc(), ApplicationFile.id.desc())
    ).all()
    latest = {}
    for file in files:
        latest.setdefault(file.file_kind, file)
    return [latest[kind] for kind in ("material", "abstract_ru") if kind in latest]


@router.post("/{app_id}/ai-chat", dependencies=[Depends(verify_csrf)])
def api_ai_chat(app_id: int, payload: AiChatIn, request: Request, response: Response, current_user: User = Depends(require_roles("expert", "chair")), db: Session = Depends(get_db)):
    _check_ai_rate(_AI_RATE, current_user.id, 6, "Не более 6 запросов к ИИ в минуту.")

    if not db.scalar(select(CommissionAssignment).where(CommissionAssignment.application_id == app_id, CommissionAssignment.expert_id == current_user.id)):
        raise HTTPException(status_code=403, detail="ИИ доступен только по назначенным вам заявкам.")

    app_obj = db.get(Application, app_id)
    if not app_obj:
        raise HTTPException(status_code=404, detail="Заявка не найдена.")

    dirs = [d.name for d in db.scalars(select(DirectoryItem).where(DirectoryItem.category == "direction", DirectoryItem.is_active == True)).all()]
    files = _ai_materials(db, app_id)
    selected = next((f for f in files if payload.file_id is None or f.id == payload.file_id), None)
    if not selected:
        raise HTTPException(status_code=404, detail="Материал заявки не найден или заменён новой версией.")
    if not selected.extracted_text or not selected.extracted_text.strip():
        raise HTTPException(status_code=400, detail="В выбранном файле нет распознанного текста для анализа.")
    examples = [e.pattern_note for e in db.scalars(select(AiTrainingExample)).all()]
    res = chat_with_ai(
        selected.extracted_text,
        payload.message.strip(),
        allowed_directions=dirs,
        examples=examples,
        history=[h.model_dump() for h in payload.history],
    )
    response.headers["Cache-Control"] = "no-store"
    log_audit(db, current_user, "AI_CHAT_QUERY", "application", app_obj.id, {"route": app_obj.route}, resolve_client_ip(request))
    db.commit()
    return res

@router.post("/{app_id}/ai-train", dependencies=[Depends(verify_csrf)])
def api_ai_train(app_id: int, payload: AiTrainIn, request: Request, current_user: User = Depends(require_roles("expert", "chair")), db: Session = Depends(get_db)):
    _check_ai_rate(_AI_TRAIN_RATE, current_user.id, 5, "Не более 5 эталонов в минуту.")
    if not db.scalar(select(CommissionAssignment).where(CommissionAssignment.application_id == app_id, CommissionAssignment.expert_id == current_user.id)):
        raise HTTPException(status_code=403, detail="Обучение ИИ доступно только назначенным экспертам.")
    clean_note = _ai_re.sub(r"[\x00-\x1f\x7f]+", " ", payload.pattern_note).strip()
    if len(clean_note) < 3:
        raise HTTPException(status_code=400, detail="Введите корректный текст эталона.")
    db.add(AiTrainingExample(pattern_note=clean_note, created_by_id=current_user.id))
    db.flush()
    total = len(db.scalars(select(AiTrainingExample)).all())
    log_audit(db, current_user, "AI_TRAIN_EXAMPLE", "application", app_id, {"route": "ai"}, resolve_client_ip(request))
    db.commit()
    return {"ok": True, "total_examples": total}


@router.get("/{app_id}/ai-context")
def api_ai_context(app_id: int, request: Request, response: Response, current_user: User = Depends(require_roles("expert", "chair")), db: Session = Depends(get_db)):
    if not db.scalar(select(CommissionAssignment).where(CommissionAssignment.application_id == app_id, CommissionAssignment.expert_id == current_user.id)):
        raise HTTPException(status_code=403, detail="Доступ разрешён только назначенным экспертам.")
    app_obj = db.get(Application, app_id)
    if not app_obj:
        raise HTTPException(status_code=404, detail="Заявка не найдена.")
    files_out = []
    for f in _ai_materials(db, app_id):
        files_out.append({
            "id": f.id,
            "file_kind": f.file_kind,
            "original_name": f.original_filename,
            "text": getattr(f, "extracted_text", "") or "",
        })
    response.headers["Cache-Control"] = "no-store"
    log_audit(db, current_user, "AI_DOC_VIEW", "application", app_obj.id, {"route": app_obj.route}, resolve_client_ip(request))
    db.commit()
    return {"id": app_obj.id, "reg_number": app_obj.reg_number, "title": app_obj.title, "direction": app_obj.direction, "files": files_out}
