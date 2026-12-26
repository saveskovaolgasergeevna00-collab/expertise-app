import csv
import io
import json

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session, joinedload

from app.core.database import get_db
from app.core.security import (
    get_current_user,
    hash_password,
    log_audit,
    require_roles,
    resolve_client_ip,
    sanitize_audit_details,
    verify_audit_chain,
    verify_csrf,
)
from app.models.models import (
    Application,
    ApplicationFile,
    AuditLog,
    CommissionAssignment,
    DirectoryItem,
    ExpertProfile,
    ExpertReview,
    User,
)

from app.services.routing import ACTIVE_WORKLOAD_STATUSES, can_substitute

router = APIRouter(tags=["admin"])

VALID_ROLES = {"author", "secretary", "expert", "chair", "admin"}
VALID_EXPERT_STATUSES = {"available", "vacation", "business_trip", "sick_leave", "inactive"}


class UserCreateRequest(BaseModel):
    login: str
    password: str
    full_name: str
    role: str
    position: str = ""
    department: str = ""
    is_student: bool = False
    supervisor_name: str | None = None


class UserUpdateRequest(BaseModel):
    full_name: str | None = None
    role: str | None = None
    position: str | None = None
    department: str | None = None
    is_active: bool | None = None
    is_student: bool | None = None
    supervisor_name: str | None = None
    new_password: str | None = None


class ExpertUpdateRequest(BaseModel):
    routes: str | None = None
    status: str | None = None
    deputy_user_id: int | None = None
    is_chair: bool | None = None
    is_primary: bool | None = None


class DirectoryCreateRequest(BaseModel):
    category: str
    code: str
    name: str
    meta_json: str = "{}"


class DirectoryUpdateRequest(BaseModel):
    name: str | None = None
    meta_json: str | None = None
    is_active: bool | None = None


def _csv_safe(value: str) -> str:
    if value and value[0] in ("=", "+", "-", "@"):
        return "'" + value
    return value


@router.get("/directories")
def list_directories(
    category: str | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(DirectoryItem).order_by(DirectoryItem.category, DirectoryItem.id)
    if category:
        stmt = stmt.where(DirectoryItem.category == category)
    items = db.scalars(stmt).all()
    return [
        {
            "id": item.id,
            "category": item.category,
            "code": item.code,
            "name": item.name,
            "meta_json": item.meta_json,
            "is_active": item.is_active,
        }
        for item in items
    ]


@router.get("/admin/users")
def list_users(
    search: str | None = None,
    role: str | None = None,
    admin_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    stmt = select(User).order_by(User.id.asc())
    if role:
        if role not in VALID_ROLES:
            raise HTTPException(status_code=400, detail="Недопустимая роль для фильтра.")
        stmt = stmt.where(User.role == role)
    users = db.scalars(stmt).all()
    if search:
        q = search.strip().lower()
        users = [u for u in users if q in u.full_name.lower() or q in u.login.lower()]
    return [
        {
            "id": u.id,
            "login": u.login,
            "full_name": u.full_name,
            "role": u.role,
            "position": u.position,
            "department": u.department,
            "is_active": u.is_active,
            "is_student": u.is_student,
            "supervisor_name": u.supervisor_name,
            "created_at": u.created_at.isoformat(),
        }
        for u in users
    ]


@router.post("/admin/users", dependencies=[Depends(verify_csrf)])
def create_user(
    payload: UserCreateRequest,
    request: Request,
    admin_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    if payload.role not in VALID_ROLES:
        raise HTTPException(status_code=400, detail="Недопустимая роль пользователя.")
    clean_login = payload.login.strip().lower()
    if not clean_login or not payload.full_name.strip():
        raise HTTPException(status_code=400, detail="Логин и ФИО обязательны.")
    if len(payload.password) < 8:
        raise HTTPException(status_code=400, detail="Пароль должен содержать не менее 8 символов.")
    if db.scalar(select(User).where(User.login == clean_login)):
        raise HTTPException(status_code=409, detail="Пользователь с таким логином уже существует.")

    user = User(
        login=clean_login,
        password_hash=hash_password(payload.password),
        full_name=payload.full_name.strip(),
        role=payload.role,
        position=payload.position.strip(),
        department=payload.department.strip(),
        is_student=payload.is_student,
        supervisor_name=payload.supervisor_name,
    )
    db.add(user)
    db.flush()

    if payload.role in ("expert", "chair"):
        db.add(
            ExpertProfile(
                user_id=user.id,
                routes="A,B",
                is_chair=(payload.role == "chair"),
                is_primary=False,
                status="available",
            )
        )

    ip = resolve_client_ip(request)
    log_audit(
        db,
        admin_user,
        "ADMIN_CREATE_USER",
        "user",
        user.id,
        {"user_id": user.id, "role": payload.role},
        ip,
    )
    db.commit()
    return {
        "id": user.id,
        "login": user.login,
        "full_name": user.full_name,
        "role": user.role,
    }


@router.patch("/admin/users/{user_id}", dependencies=[Depends(verify_csrf)])
def update_user(
    user_id: int,
    payload: UserUpdateRequest,
    request: Request,
    admin_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="Пользователь не найден.")
    if user.id == admin_user.id:
        if payload.is_active is False or (payload.role is not None and payload.role != "admin"):
            raise HTTPException(
                status_code=400,
                detail="Нельзя заблокировать или лишить прав собственную учетную запись администратора.",
            )

    revoke_session = False
    if payload.role is not None:
        if payload.role not in VALID_ROLES:
            raise HTTPException(status_code=400, detail="Недопустимая роль.")
        if user.role != payload.role:
            assigned = db.scalar(
                select(CommissionAssignment.id)
                .join(Application, Application.id == CommissionAssignment.application_id)
                .where(
                    CommissionAssignment.expert_id == user_id,
                    Application.status.in_(ACTIVE_WORKLOAD_STATUSES),
                )
                .limit(1)
            )
            if assigned:
                raise HTTPException(
                    status_code=400,
                    detail="Перед сменой роли замените эксперта в действующих комиссиях.",
                )
            revoke_session = True
        user.role = payload.role
        if payload.role in ("expert", "chair"):
            prof = db.scalar(select(ExpertProfile).where(ExpertProfile.user_id == user.id))
            if not prof:
                db.add(ExpertProfile(user_id=user.id, routes="A,B", is_chair=(payload.role == "chair")))
            else:
                prof.is_chair = payload.role == "chair"
                if revoke_session:
                    prof.deputy_user_id = None
        if revoke_session:
            db.query(ExpertProfile).filter(ExpertProfile.deputy_user_id == user_id).update(
                {"deputy_user_id": None}
            )
    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()
    if payload.position is not None:
        user.position = payload.position.strip()
    if payload.department is not None:
        user.department = payload.department.strip()
    if payload.is_active is not None:
        if payload.is_active is False and user.is_active:
            revoke_session = True
        user.is_active = payload.is_active
    if payload.is_student is not None:
        user.is_student = payload.is_student
    if payload.supervisor_name is not None:
        user.supervisor_name = payload.supervisor_name
    if payload.new_password is not None and payload.new_password.strip():
        if len(payload.new_password) < 8:
            raise HTTPException(status_code=400, detail="Новый пароль должен содержать не менее 8 символов.")
        user.password_hash = hash_password(payload.new_password)
        revoke_session = True

    if revoke_session:
        user.token_version += 1

    ip = resolve_client_ip(request)
    log_audit(
        db,
        admin_user,
        "ADMIN_UPDATE_USER",
        "user",
        user.id,
        {"user_id": user.id, "role": user.role, "is_active": user.is_active},
        ip,
    )
    db.commit()
    return {
        "id": user.id,
        "role": user.role,
        "is_active": user.is_active,
    }


@router.delete("/admin/users/{user_id}", dependencies=[Depends(verify_csrf)])
def delete_user(
    user_id: int,
    request: Request,
    admin_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="Пользователь не найден.")
    if user.id == admin_user.id:
        raise HTTPException(
            status_code=400,
            detail="Нельзя удалить собственную учетную запись администратора.",
        )
    if user.role == "admin":
        active_admins = db.scalar(
            select(func.count(User.id)).where(User.role == "admin", User.is_active.is_(True))
        ) or 0
        if active_admins <= 1:
            raise HTTPException(
                status_code=400,
                detail="Нельзя удалить последнего активного администратора системы.",
            )

    has_apps = db.scalar(select(Application.id).where(Application.author_id == user_id).limit(1))
    has_files = db.scalar(select(ApplicationFile.id).where(ApplicationFile.uploaded_by == user_id).limit(1))
    has_reviews = db.scalar(select(ExpertReview.id).where(ExpertReview.expert_id == user_id).limit(1))
    has_assignments = db.scalar(select(CommissionAssignment.id).where(
        CommissionAssignment.expert_id == user_id
    ).limit(1))
    if has_apps or has_files or has_reviews or has_assignments:
        raise HTTPException(
            status_code=400,
            detail="Нельзя удалить учетную запись, связанную с заявками, файлами или экспертными заключениями. Используйте блокировку.",
        )

    db.query(ExpertProfile).filter(ExpertProfile.deputy_user_id == user_id).update({"deputy_user_id": None})
    db.query(CommissionAssignment).filter(CommissionAssignment.replaced_expert_id == user_id).update(
        {"replaced_expert_id": None}
    )
    db.query(ExpertProfile).filter(ExpertProfile.user_id == user_id).delete()

    deleted_role = user.role
    db.delete(user)

    ip = resolve_client_ip(request)
    log_audit(
        db,
        admin_user,
        "ADMIN_DELETE_USER",
        "user",
        user_id,
        {"user_id": user_id, "role": deleted_role},
        ip,
    )
    db.commit()
    return {"status": "deleted", "id": user_id}


@router.get("/admin/applications")
def list_admin_applications(
    search: str | None = None,
    status_filter: str | None = Query(default=None, alias="status"),
    admin_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Метаданные заявок для администратора (без текстов материалов, файлов и мнений)."""
    stmt = (
        select(Application)
        .options(joinedload(Application.author))
        .order_by(Application.id.desc())
    )
    if status_filter:
        stmt = stmt.where(Application.status == status_filter)
    apps = db.scalars(stmt).all()

    if search:
        q = search.strip().lower()
        apps = [
            a
            for a in apps
            if q in a.title.lower()
            or (a.reg_number and q in a.reg_number.lower())
            or (a.author and q in a.author.full_name.lower())
        ]

    return [
        {
            "id": a.id,
            "reg_number": a.reg_number,
            "title": a.title,
            "author_name": a.author.full_name if a.author else None,
            "direction": a.direction,
            "route": a.route,
            "status": a.status,
            "publication_date": a.publication_date.isoformat(),
            "created_at": a.created_at.isoformat(),
        }
        for a in apps
    ]


@router.delete("/admin/applications/{app_id}", dependencies=[Depends(verify_csrf)])
def delete_admin_application(
    app_id: int,
    request: Request,
    admin_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    app = db.get(Application, app_id, with_for_update=True)
    if not app or app.status == "archived":
        raise HTTPException(status_code=404, detail="Заявка не найдена или уже перемещена в архив.")

    if app.status not in ("draft", "withdrawn", "approved", "rejected"):
        raise HTTPException(status_code=400, detail="Заявка в работе. Передать её в архив можно после завершения.")
    old_status = app.status
    reg_num = app.reg_number

    app.status = "archived"
    app.secretary_comment = "Помечено на удаление администратором (сохранено в архиве)"
    ip = resolve_client_ip(request)
    log_audit(
        db,
        admin_user,
        "ADMIN_DELETE_APPLICATION",
        "application",
        app_id,
        {
            "application_id": app_id,
            "status": old_status,
            "reg_number": reg_num,
        },
        ip,
    )
    db.commit()

    return {"status": "deleted", "id": app_id}


@router.get("/admin/experts")
def list_experts(
    current_user: User = Depends(require_roles("admin", "secretary")),
    db: Session = Depends(get_db),
):
    profiles = db.scalars(
        select(ExpertProfile)
        .where(ExpertProfile.user.has(User.role.in_(("expert", "chair"))))
        .options(joinedload(ExpertProfile.user), joinedload(ExpertProfile.deputy_user))
        .order_by(ExpertProfile.is_chair.desc(), ExpertProfile.id.asc())
    ).all()

    workload_rows = db.execute(
        select(CommissionAssignment.expert_id, func.count(CommissionAssignment.id))
        .join(Application, Application.id == CommissionAssignment.application_id)
        .where(Application.status.in_(ACTIVE_WORKLOAD_STATUSES))
        .group_by(CommissionAssignment.expert_id)
    ).all()
    workload_map = {row[0]: row[1] for row in workload_rows}

    return [
        {
            "user_id": p.user_id,
            "login": p.user.login,
            "full_name": p.user.full_name,
            "position": p.user.position,
            "department": p.user.department,
            "is_active": p.user.is_active,
            "routes": p.routes,
            "is_chair": p.user.role == "chair",
            "is_primary": p.is_primary,
            "status": p.status,
            "deputy_user_id": p.deputy_user_id,
            "deputy_name": p.deputy_user.full_name if p.deputy_user else None,
            "active_load": workload_map.get(p.user_id, 0),
        }
        for p in profiles
    ]


@router.patch("/admin/experts/{user_id}", dependencies=[Depends(verify_csrf)])
def update_expert_profile(
    user_id: int,
    payload: ExpertUpdateRequest,
    request: Request,
    admin_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    profile = db.scalar(
        select(ExpertProfile).where(ExpertProfile.user_id == user_id).with_for_update()
    )
    if not profile or profile.user.role not in ("expert", "chair"):
        raise HTTPException(status_code=404, detail="Профиль эксперта не найден.")
    previous_status = profile.status
    previous_deputy = profile.deputy_user_id
    if payload.status is not None:
        if payload.status not in VALID_EXPERT_STATUSES:
            raise HTTPException(status_code=400, detail="Недопустимый статус эксперта.")
        profile.status = payload.status
    if payload.routes is not None:
        if payload.routes not in ("A", "B", "A,B"):
            raise HTTPException(status_code=400, detail="Укажите маршрут А, Б или оба маршрута.")
        profile.routes = payload.routes
    if "deputy_user_id" in payload.model_fields_set:
        profile.deputy_user_id = payload.deputy_user_id or None
    if profile.deputy_user_id and (profile.deputy_user_id != previous_deputy or payload.routes is not None):
        deputy = db.scalar(select(ExpertProfile).where(ExpertProfile.user_id == profile.deputy_user_id))
        if not deputy or not can_substitute(profile, deputy):
            raise HTTPException(
                status_code=400,
                detail="Выберите другого доступного эксперта с той же ролью и общим маршрутом.",
            )
    if payload.is_chair is not None and payload.is_chair != (profile.user.role == "chair"):
        raise HTTPException(status_code=400, detail="Измените роль председателя в разделе пользователей.")
    if payload.is_primary is not None:
        profile.is_primary = payload.is_primary

    ip = resolve_client_ip(request)
    log_audit(
        db,
        admin_user,
        "ADMIN_UPDATE_EXPERT",
        "expert_profile",
        user_id,
        {
            "previous_status": previous_status,
            "status": profile.status,
            "route": profile.routes,
            "previous_deputy_user_id": previous_deputy or 0,
            "deputy_user_id": profile.deputy_user_id or 0,
        },
        ip,
    )
    db.commit()
    return {"status": "ok", "expert_status": profile.status}


def _validate_directory_item(item: DirectoryItem) -> None:
    if not item.name or not item.code or not item.category:
        raise HTTPException(status_code=400, detail="Заполните категорию, код и название.")
    try:
        meta = json.loads(item.meta_json)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Некорректные настройки справочника.") from exc
    if not isinstance(meta, dict):
        raise HTTPException(status_code=400, detail="Некорректные настройки справочника.")
    if item.category == "commission_config" and item.code == "MIN_MEMBERS":
        value = meta.get("value")
        if type(value) is not int or value < 3:
            raise HTTPException(status_code=400, detail="Укажите целое число участников комиссии, не меньше трёх.")
    if item.category == "doc_template" and "heading" in meta:
        heading = meta["heading"]
        if not isinstance(heading, str) or not heading.strip() or len(heading) > 120:
            raise HTTPException(status_code=400, detail="Укажите заголовок документа длиной до 120 символов.")


@router.post("/admin/directories", dependencies=[Depends(verify_csrf)])
def create_directory_item(
    payload: DirectoryCreateRequest,
    request: Request,
    admin_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    item = DirectoryItem(
        category=payload.category.strip(),
        code=payload.code.strip(),
        name=payload.name.strip(),
        meta_json=payload.meta_json,
    )
    _validate_directory_item(item)
    if db.scalar(select(DirectoryItem.id).where(
        DirectoryItem.category == item.category, DirectoryItem.code == item.code
    )):
        raise HTTPException(status_code=409, detail="Этот код уже есть в справочнике. Измените существующую запись.")
    db.add(item)
    db.flush()
    ip = resolve_client_ip(request)
    log_audit(
        db,
        admin_user,
        "ADMIN_CREATE_DIRECTORY",
        "directory",
        item.id,
        {"category": item.category, "code": item.code},
        ip,
    )
    db.commit()
    return {"id": item.id, "category": item.category, "code": item.code, "name": item.name}


@router.patch("/admin/directories/{item_id}", dependencies=[Depends(verify_csrf)])
def update_directory_item(
    item_id: int,
    payload: DirectoryUpdateRequest,
    request: Request,
    admin_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    item = db.get(DirectoryItem, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Запись справочника не найдена.")
    if payload.name is not None:
        item.name = payload.name.strip()
    if payload.meta_json is not None:
        item.meta_json = payload.meta_json
    if payload.is_active is not None:
        item.is_active = payload.is_active
    _validate_directory_item(item)

    ip = resolve_client_ip(request)
    log_audit(
        db,
        admin_user,
        "ADMIN_UPDATE_DIRECTORY",
        "directory",
        item.id,
        {"code": item.code, "is_active": item.is_active},
        ip,
    )
    db.commit()
    return {"id": item.id, "is_active": item.is_active}


@router.delete("/admin/directories/{item_id}", dependencies=[Depends(verify_csrf)])
def delete_directory_item(
    item_id: int,
    request: Request,
    admin_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    item = db.get(DirectoryItem, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Запись справочника не найдена.")
    code = item.code
    item.is_active = False
    ip = resolve_client_ip(request)
    log_audit(db, admin_user, "ADMIN_DELETE_DIRECTORY", "directory", item_id, {"code": code}, ip)
    db.commit()
    return {"status": "deleted"}


def _safe_audit_details_dict(raw_json: str) -> dict:
    try:
        parsed = json.loads(raw_json or "{}")
    except json.JSONDecodeError:
        return {}
    return sanitize_audit_details(parsed)


@router.get("/admin/audit")
def get_audit_logs(
    role: str | None = None,
    action: str | None = None,
    user_login: str | None = None,
    limit: int = Query(default=200, le=1000),
    admin_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    stmt = select(AuditLog).order_by(desc(AuditLog.id)).limit(limit)
    if role:
        stmt = stmt.where(AuditLog.user_role == role)
    if action:
        stmt = stmt.where(AuditLog.action.ilike(f"%{action}%"))
    if user_login:
        stmt = stmt.where(AuditLog.user_login.ilike(f"%{user_login}%"))

    entries = db.scalars(stmt).all()
    chain_valid = verify_audit_chain(db)

    return {
        "chain_valid": chain_valid,
        "items": [
            {
                "id": e.id,
                "timestamp": e.timestamp.isoformat(),
                "user_login": e.user_login,
                "user_role": e.user_role,
                "action": e.action,
                "entity_type": e.entity_type,
                "entity_id": e.entity_id,
                "details": _safe_audit_details_dict(e.details_json),
                "ip_address": e.ip_address,
                "entry_hash": e.entry_hash[:16] + "...",
            }
            for e in entries
        ],
    }


@router.get("/admin/audit/export")
def export_audit_csv(
    admin_user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    entries = db.scalars(select(AuditLog).order_by(AuditLog.id.asc())).all()
    buf = io.StringIO()
    writer = csv.writer(buf, delimiter=";")
    writer.writerow(["ID", "Время (UTC)", "Пользователь", "Роль", "Действие", "Сущность", "ID сущности", "Детали", "Хеш"])
    for e in entries:
        safe_details = json.dumps(_safe_audit_details_dict(e.details_json), ensure_ascii=False, sort_keys=True)
        writer.writerow([
            e.id,
            e.timestamp.isoformat(),
            _csv_safe(e.user_login),
            _csv_safe(e.user_role),
            _csv_safe(e.action),
            _csv_safe(e.entity_type),
            _csv_safe(e.entity_id or ""),
            _csv_safe(safe_details),
            e.entry_hash,
        ])
    data = ("\ufeff" + buf.getvalue()).encode("utf-8")
    return Response(
        content=data,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="audit_log.csv"',
            "Cache-Control": "no-store, no-cache, must-revalidate",
            "Pragma": "no-cache",
            "X-Content-Type-Options": "nosniff",
        },
    )
