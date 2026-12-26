import re
import secrets

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.security import (
    CSRF_COOKIE_NAME,
    SESSION_COOKIE_NAME,
    create_access_token,
    get_current_user,
    hash_password,
    log_audit,
    resolve_client_ip,
    verify_csrf,
    verify_password,
)
from app.core.seed import DEMO_ACCOUNTS_CATALOG
from app.models.models import ExpertProfile, User

router = APIRouter(prefix="/auth", tags=["auth"])

VALID_EXPERT_SELF_STATUSES = {"available", "vacation", "business_trip", "sick_leave"}
_NAME_PART_RE = re.compile(r"^[A-Za-zА-Яа-яЁё]+(?:-[A-Za-zА-Яа-яЁё]+)*$")


def _validate_full_name(value: str) -> str:
    parts = [p for p in value.strip().split() if p]
    if len(parts) < 3 or any(len(p) < 2 or not _NAME_PART_RE.fullmatch(p) for p in parts):
        raise HTTPException(
            status_code=400,
            detail="Укажите полные Фамилию, Имя и Отчество (три слова полностью, без инициалов).",
        )
    return " ".join(parts)


class LoginRequest(BaseModel):
    login: str
    password: str


class RegisterRequest(BaseModel):
    login: str
    password: str
    full_name: str
    department: str = ""
    position: str = ""
    is_student: bool = False
    supervisor_name: str | None = None


class ProfileUpdateRequest(BaseModel):
    full_name: str | None = None
    position: str | None = None
    department: str | None = None
    is_student: bool | None = None
    supervisor_name: str | None = None
    expert_status: str | None = None


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str


def _serialize_user(
    user: User,
    profile: ExpertProfile | None = None,
    db: Session | None = None,
) -> dict:
    deputy_name: str | None = None
    if profile and profile.deputy_user_id and db is not None:
        dep = db.get(User, profile.deputy_user_id)
        if dep:
            deputy_name = dep.full_name

    return {
        "id": user.id,
        "login": user.login,
        "full_name": user.full_name,
        "role": user.role,
        "position": user.position,
        "department": user.department,
        "is_active": user.is_active,
        "is_student": user.is_student,
        "supervisor_name": user.supervisor_name,
        "expert_profile": {
            "routes": profile.routes,
            "is_chair": profile.is_chair,
            "is_primary": profile.is_primary,
            "status": profile.status,
            "deputy_user_id": profile.deputy_user_id,
            "deputy_name": deputy_name,
        }
        if profile and user.role in ("expert", "chair")
        else None,
    }


def _issue_session(
    response: Response, user: User, db: Session
) -> dict:
    token = create_access_token(user)
    csrf_token = secrets.token_hex(24)

    max_age = settings.SESSION_TTL_HOURS * 3600
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        secure=settings.COOKIE_SECURE,
        max_age=max_age,
        path="/",
    )
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=csrf_token,
        httponly=False,
        samesite="lax",
        secure=settings.COOKIE_SECURE,
        max_age=max_age,
        path="/",
    )

    profile = db.scalar(select(ExpertProfile).where(ExpertProfile.user_id == user.id))
    return {
        "user": _serialize_user(user, profile, db),
        "csrf_token": csrf_token,
    }


@router.get("/demo-accounts")
def list_demo_accounts():
    if not settings.DEMO_MODE:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Демо-режим отключен.",
        )
    return DEMO_ACCOUNTS_CATALOG


@router.post("/login")
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    clean_login = payload.login.strip().lower()
    user = db.scalar(select(User).where(User.login == clean_login))
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Неверный логин или пароль.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Учетная запись заблокирована администратором.",
        )

    session_data = _issue_session(response, user, db)
    ip = resolve_client_ip(request)
    log_audit(db, user, "LOGIN", "user", user.id, {"login": user.login}, ip)
    db.commit()
    return session_data


@router.post("/register")
def register(
    payload: RegisterRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    clean_login = payload.login.strip().lower()
    clean_name = _validate_full_name(payload.full_name)

    if "@" not in clean_login or "." not in clean_login.split("@")[-1]:
        raise HTTPException(status_code=400, detail="Укажите корректный корпоративный email.")
    if len(payload.password) < 8:
        raise HTTPException(status_code=400, detail="Пароль должен содержать не менее 8 символов.")
    if db.scalar(select(User).where(User.login == clean_login)):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Пользователь с таким логином уже зарегистрирован.",
        )

    user = User(
        login=clean_login,
        password_hash=hash_password(payload.password),
        full_name=clean_name,
        role="author",
        position=payload.position.strip(),
        department=payload.department.strip(),
        is_active=True,
        is_student=payload.is_student,
        supervisor_name=payload.supervisor_name.strip() if payload.supervisor_name else None,
    )
    db.add(user)
    db.flush()

    session_data = _issue_session(response, user, db)
    ip = resolve_client_ip(request)
    log_audit(
        db,
        user,
        "REGISTER_USER",
        "user",
        user.id,
        {"login": user.login, "role": user.role},
        ip,
    )
    db.commit()
    return session_data


@router.get("/me")
def get_me(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile = db.scalar(
        select(ExpertProfile).where(ExpertProfile.user_id == current_user.id)
    )
    return _serialize_user(current_user, profile, db)


@router.patch("/profile", dependencies=[Depends(verify_csrf)])
def update_profile(
    payload: ProfileUpdateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.full_name is not None:
        if current_user.role != "admin":
            current_user.full_name = _validate_full_name(payload.full_name)
        else:
            clean_name = payload.full_name.strip()
            if len(clean_name) < 3:
                raise HTTPException(status_code=400, detail="ФИО должно содержать не менее 3 символов.")
            current_user.full_name = clean_name
    if payload.position is not None:
        current_user.position = payload.position.strip()
    if payload.department is not None:
        current_user.department = payload.department.strip()
    if payload.is_student is not None:
        current_user.is_student = payload.is_student
    if payload.supervisor_name is not None:
        current_user.supervisor_name = payload.supervisor_name.strip() or None

    profile = db.scalar(
        select(ExpertProfile).where(ExpertProfile.user_id == current_user.id)
    )
    details = {}
    if payload.expert_status is not None and profile is not None and current_user.role in ("chair", "expert"):
        if payload.expert_status not in VALID_EXPERT_SELF_STATUSES:
            raise HTTPException(status_code=400, detail="Недопустимый статус доступности эксперта.")
        if profile.status != payload.expert_status:
            details = {"previous_status": profile.status, "status": payload.expert_status}
        profile.status = payload.expert_status

    ip = resolve_client_ip(request)
    log_audit(
        db,
        current_user,
        "UPDATE_PROFILE",
        "user",
        current_user.id,
        details,
        ip,
    )
    db.commit()
    return _serialize_user(current_user, profile, db)


@router.post("/change-password", dependencies=[Depends(verify_csrf)])
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Текущий пароль указан неверно.")
    if len(payload.new_password) < 8:
        raise HTTPException(status_code=400, detail="Новый пароль должен содержать не менее 8 символов.")
    if payload.new_password == payload.current_password or verify_password(
        payload.new_password, current_user.password_hash
    ):
        raise HTTPException(status_code=400, detail="Новый пароль должен отличаться от текущего.")

    current_user.password_hash = hash_password(payload.new_password)
    current_user.token_version += 1
    ip = resolve_client_ip(request)
    log_audit(db, current_user, "CHANGE_PASSWORD", "user", current_user.id, {}, ip)
    db.commit()
    _issue_session(response, current_user, db)
    return {"status": "ok"}


@router.post("/logout", dependencies=[Depends(verify_csrf)])
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    try:
        user = get_current_user(request, db)
    except HTTPException:
        user = None

    if user:
        user.token_version += 1
        ip = resolve_client_ip(request)
        log_audit(db, user, "LOGOUT", "user", user.id, {"user_id": user.id}, ip)
        db.commit()

    response.delete_cookie(SESSION_COOKIE_NAME, path="/")
    response.delete_cookie(CSRF_COOKIE_NAME, path="/")
    return {"status": "ok"}
