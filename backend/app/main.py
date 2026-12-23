import json
import os
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field
from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.db.session import Base, engine, get_db
from app.models.application import Application
from app.models.enums import ApplicationStatus, FileType, UserRole
from app.models.file import FileRecord
from app.models.user import User
from scripts.seed_users import seed_and_check_db


class ApplicationMeta(Base):
    __tablename__ = "application_meta"
    id: Mapped[int] = mapped_column(primary_key=True)
    application_id: Mapped[int] = mapped_column(ForeignKey("applications.id", ondelete="CASCADE"), unique=True)
    reg_number: Mapped[str | None] = mapped_column(String(64), nullable=True)
    material_type: Mapped[str] = mapped_column(String(100), default="Статья")
    coauthors: Mapped[str] = mapped_column(String(500), default="")
    publication_place: Mapped[str] = mapped_column(String(255), default="")
    language: Mapped[str] = mapped_column(String(50), default="Русский")
    direction: Mapped[str] = mapped_column(String(255), default="Математическая робототехника")
    workflow_status: Mapped[str] = mapped_column(String(64), default="submitted")
    return_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    route_type: Mapped[str | None] = mapped_column(String(64), nullable=True)
    expert_ids_json: Mapped[str] = mapped_column(Text, default="[]")
    reviews_json: Mapped[str] = mapped_column(Text, default="[]")
    conclusion_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    approved_by: Mapped[str | None] = mapped_column(String(255), nullable=True)
    approved_at: Mapped[str | None] = mapped_column(String(64), nullable=True)


class AuditLog(Base):
    __tablename__ = "audit_logs"
    id: Mapped[int] = mapped_column(primary_key=True)
    actor_email: Mapped[str] = mapped_column(String(255))
    actor_role: Mapped[str] = mapped_column(String(64))
    action: Mapped[str] = mapped_column(String(255))
    target_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    details: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


CHECKBOX_FORMULATIONS = {
    "А": "Нет гостайны, материалы не подлежат засекречиванию.",
    "Б": "Нет сведений из списков контролируемых товаров и технологий, лицензия ФСТЭК не требуется.",
    "В": "Есть государственная, служебная или коммерческая тайна, публикация запрещена.",
    "Г": "Есть сведения из списка Б, нужна лицензия ФСТЭК или разрешение Комиссии по экспортному контролю.",
    "Д": "Нужна дополнительная экспертиза во внешней организации или во ФСТЭК России.",
    "Е": "Возможен объект интеллектуальной собственности, нужна предварительная патентная заявка.",
    "Ж": "Недостаточно сведений, нужна дополнительная информация или возврат автору.",
}


def count_business_days(start_date: date, end_date: date) -> int:
    if end_date <= start_date:
        return 0
    days, cur = 0, start_date
    while cur < end_date:
        if cur.weekday() < 5:
            days += 1
        cur += timedelta(days=1)
    return days


def write_audit(db: Session, user: User, action: str, target_id: int | None = None, details: str = "") -> None:
    db.add(AuditLog(actor_email=user.email, actor_role=user.role.value, action=action, target_id=target_id, details=details))


def get_current_user(x_user_email: str = Header(default="author@example.local"), db: Session = Depends(get_db)) -> User:
    user = db.query(User).filter(User.email == x_user_email).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="Пользователь не найден или заблокирован")
    return user


app = FastAPI(title="Экспертиза-Сириус API")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])


@app.on_event("startup")
def on_startup() -> None:
    Base.metadata.create_all(bind=engine)
    seed_and_check_db()


@app.get("/health")
def health_check():
    return {"status": "ok"}


@app.get("/auth/demo-users")
def list_demo_users(db: Session = Depends(get_db)):
    return [{"id": u.id, "email": u.email, "full_name": u.full_name, "role": u.role.value, "is_active": u.is_active} for u in db.query(User).order_by(User.id).all()]


def serialize_app(db: Session, app_obj: Application) -> dict[str, Any]:
    meta = db.query(ApplicationMeta).filter(ApplicationMeta.application_id == app_obj.id).first()
    if not meta:
        meta = ApplicationMeta(application_id=app_obj.id, workflow_status=app_obj.status.value)
        db.add(meta)
        db.commit()
        db.refresh(meta)
    author = db.query(User).filter(User.id == app_obj.author_id).first()
    files = db.query(FileRecord).filter(FileRecord.application_id == app_obj.id).all()
    days_left = count_business_days(date.today(), app_obj.planned_publication_date)
    return {
        "id": app_obj.id,
        "reg_number": meta.reg_number,
        "title": app_obj.title,
        "planned_publication_date": app_obj.planned_publication_date.isoformat(),
        "business_days_left": days_left,
        "is_critical": days_left <= 15,
        "author_id": app_obj.author_id,
        "author_name": author.full_name if author else "Неизвестно",
        "material_type": meta.material_type,
        "direction": meta.direction,
        "workflow_status": meta.workflow_status,
        "return_reason": meta.return_reason,
        "route_type": meta.route_type,
        "expert_ids": json.loads(meta.expert_ids_json or "[]"),
        "conclusion_text": meta.conclusion_text,
        "files": [{"id": x.id, "type": x.file_type.value, "name": x.original_name} for x in files],
    }


class AppCreateIn(BaseModel):
    title: str = Field(..., min_length=1, max_length=500)
    planned_publication_date: date
    material_type: str = "Статья"
    coauthors: str = ""
    publication_place: str = ""
    language: str = "Русский"
    direction: str = "Математическая робототехника"
    as_draft: bool = False


@app.get("/applications")
def get_applications(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.role == UserRole.ADMIN:
        raise HTTPException(status_code=403, detail="Администратор не имеет доступа к содержанию заявок")
    res = []
    for a in db.query(Application).order_by(Application.id.desc()).all():
        d = serialize_app(db, a)
        if user.role == UserRole.AUTHOR and a.author_id != user.id:
            continue
        if user.role in (UserRole.EXPERT, UserRole.CHAIR) and user.id not in d["expert_ids"]:
            continue
        res.append(d)
    return res


@app.post("/applications")
def create_application(payload: AppCreateIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not payload.as_draft and count_business_days(date.today(), payload.planned_publication_date) < 15:
        raise HTTPException(status_code=400, detail="Менее 15 рабочих дней до публикации — отправка заблокирована")
    st = ApplicationStatus.DRAFT if payload.as_draft else ApplicationStatus.SUBMITTED
    wf = "draft" if payload.as_draft else "submitted"
    new_app = Application(title=payload.title.strip(), planned_publication_date=payload.planned_publication_date, author_id=user.id, status=st)
    db.add(new_app)
    db.commit()
    db.refresh(new_app)
    db.add(ApplicationMeta(application_id=new_app.id, material_type=payload.material_type, coauthors=payload.coauthors, publication_place=payload.publication_place, language=payload.language, direction=payload.direction, workflow_status=wf))
    write_audit(db, user, f"Создание заявки ({wf})", new_app.id, new_app.title)
    db.commit()
    return serialize_app(db, new_app)


@app.post("/applications/{app_id}/files")
async def upload_file(app_id: int, file: UploadFile = File(...), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    app_obj = db.query(Application).filter(Application.id == app_id).first()
    if not app_obj:
        raise HTTPException(status_code=404, detail="Заявка не найдена")
    storage_dir = Path(os.getenv("STORAGE_PATH", "/code/uploads")) / str(app_id)
    storage_dir.mkdir(parents=True, exist_ok=True)
    target = storage_dir / f"{datetime.now().timestamp()}_{file.filename}"
    content = await file.read()
    target.write_bytes(content)
    db.add(FileRecord(application_id=app_id, file_type=FileType.MATERIAL, storage_path=str(target), original_name=file.filename or "doc", mime_type=file.content_type, size_bytes=len(content), uploaded_by=user.id))
    write_audit(db, user, "Загрузка файла", app_id, file.filename or "")
    db.commit()
    return serialize_app(db, app_obj)


@app.post("/applications/{app_id}/submit")
def submit_app(app_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    app_obj = db.query(Application).filter(Application.id == app_id).first()
    meta = db.query(ApplicationMeta).filter(ApplicationMeta.application_id == app_id).first()
    if not app_obj or not meta or count_business_days(date.today(), app_obj.planned_publication_date) < 15:
        raise HTTPException(status_code=400, detail="Невозможно отправить заявку")
    app_obj.status, meta.workflow_status, meta.return_reason = ApplicationStatus.SUBMITTED, "submitted", None
    write_audit(db, user, "Отправка заявки на проверку", app_id)
    db.commit()
    return serialize_app(db, app_obj)


@app.post("/applications/{app_id}/withdraw")
def withdraw_app(app_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    meta = db.query(ApplicationMeta).filter(ApplicationMeta.application_id == app_id).first()
    if not meta or meta.workflow_status not in ("draft", "submitted"):
        raise HTTPException(status_code=400, detail="Отзыв возможен только до приема заявки")
    meta.workflow_status = "withdrawn"
    write_audit(db, user, "Отзыв заявки", app_id)
    db.commit()
    return {"ok": True}


class SecretaryActionIn(BaseModel):
    action: str
    reason: str = ""


@app.post("/applications/{app_id}/secretary")
def secretary_action(app_id: int, payload: SecretaryActionIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.role != UserRole.SECRETARY:
        raise HTTPException(status_code=403, detail="Только для Секретаря КВЭК")
    app_obj = db.query(Application).filter(Application.id == app_id).first()
    meta = db.query(ApplicationMeta).filter(ApplicationMeta.application_id == app_id).first()
    if payload.action == "return":
        meta.workflow_status, meta.return_reason = "returned", payload.reason or "Неполный комплект"
    elif payload.action == "accept":
        meta.workflow_status, meta.reg_number = "accepted", f"КВЭК-{date.today().year}-{app_id:04d}"
    elif payload.action == "route":
        experts = [u.id for u in db.query(User).filter(User.role.in_([UserRole.EXPERT, UserRole.CHAIR]), User.is_active == True, User.id != app_obj.author_id).all()]
        meta.route_type = "Маршрут А" if "робототехник" in meta.direction.lower() else "Маршрут Б"
        meta.expert_ids_json, meta.workflow_status = json.dumps(experts), "in_expertise"
        meta.reg_number = meta.reg_number or f"КВЭК-{date.today().year}-{app_id:04d}"
    elif payload.action == "register_conclusion":
        meta.workflow_status = "signing"
    elif payload.action == "archive":
        meta.workflow_status = "archived"
    write_audit(db, user, f"Действие секретаря: {payload.action}", app_id, payload.reason)
    db.commit()
    return serialize_app(db, app_obj)


class ExpertReviewIn(BaseModel):
    checkboxes: list[str]
    opinion: str = ""
    approve_as_chair: bool = False


@app.post("/applications/{app_id}/review")
def expert_review(app_id: int, payload: ExpertReviewIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.role not in (UserRole.EXPERT, UserRole.CHAIR):
        raise HTTPException(status_code=403, detail="Только для Экспертов")
    app_obj = db.query(Application).filter(Application.id == app_id).first()
    meta = db.query(ApplicationMeta).filter(ApplicationMeta.application_id == app_id).first()
    formulations = [f"{c}: {CHECKBOX_FORMULATIONS.get(c, '')}" for c in payload.checkboxes]
    meta.conclusion_text = "ЭКСПЕРТНОЕ ЗАКЛЮЧЕНИЕ " + str(meta.reg_number or "") + "\nМатериал: " + app_obj.title + "\n" + "\n".join(formulations) + "\nМнение: " + payload.opinion
    meta.workflow_status = "extra_expertise" if any(c in ("Д", "Ж") for c in payload.checkboxes) else "reviews_collected"
    if payload.approve_as_chair and user.role == UserRole.CHAIR:
        meta.workflow_status, meta.approved_by, meta.approved_at = "completed", user.full_name, datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    write_audit(db, user, f"Экспертиза ({','.join(payload.checkboxes)})", app_id)
    db.commit()
    return serialize_app(db, app_obj)


@app.get("/applications/{app_id}/conclusion/download", response_class=PlainTextResponse)
def download_conclusion(app_id: int, db: Session = Depends(get_db)):
    meta = db.query(ApplicationMeta).filter(ApplicationMeta.application_id == app_id).first()
    if not meta or not meta.conclusion_text:
        raise HTTPException(status_code=404, detail="Заключение еще не готово")
    return PlainTextResponse(content=meta.conclusion_text + " — Утверждено: " + str(meta.approved_by or "Ожидает подписи"), headers={"Content-Disposition": f"attachment; filename=conclusion_{app_id}.txt"})


@app.get("/admin/audit")
def get_audit(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.role != UserRole.ADMIN:
        raise HTTPException(status_code=403, detail="Только для Администратора")
    return [{"id": l.id, "actor_email": l.actor_email, "actor_role": l.actor_role, "action": l.action, "target_id": l.target_id, "details": l.details, "created_at": str(l.created_at)} for l in db.query(AuditLog).order_by(AuditLog.id.desc()).limit(100).all()]


@app.post("/admin/users/{uid}/toggle")
def toggle_user(uid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.role != UserRole.ADMIN:
        raise HTTPException(status_code=403, detail="Только для Администратора")
    t = db.query(User).filter(User.id == uid).first()
    t.is_active = not t.is_active
    write_audit(db, user, f"Смена статуса {t.email}", t.id)
    db.commit()
    return {"ok": True}
