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
    log_audit,
    verify_csrf,
)
from app.models.models import ExpertProfile, User

router = APIRouter(prefix="/auth", tags=["auth"])


class SSOLoginRequest(BaseModel):
    login: str


def _serialize_user(user: User, profile: ExpertProfile | None = None) -> dict:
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
        }
        if profile
        else None,
    }


@router.get("/demo-accounts")
def list_demo_accounts(db: Session = Depends(get_db)):
    users = db.scalars(
        select(User).where(User.is_active.is_(True)).order_by(User.id.asc())
    ).all()
    return [
        {
            "login": u.login,
            "full_name": u.full_name,
            "role": u.role,
            "position": u.position,
            "department": u.department,
        }
        for u in users
    ]


@router.post("/sso/login")
def sso_login(
    payload: SSOLoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    clean_login = payload.login.strip().lower()
    user = db.scalar(select(User).where(User.login == clean_login))
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Пользователь не найден в корпоративном каталоге SSO.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Учетная запись заблокирована администратором.",
        )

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
    ip = request.client.host if request.client else ""
    log_audit(db, user, "LOGIN_SSO", "user", user.id, {"login": user.login}, ip)
    db.commit()

    return {
        "user": _serialize_user(user, profile),
        "csrf_token": csrf_token,
        "access_token": token,
    }


@router.get("/me")
def get_me(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    profile = db.scalar(
        select(ExpertProfile).where(ExpertProfile.user_id == current_user.id)
    )
    return _serialize_user(current_user, profile)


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
        ip = request.client.host if request.client else ""
        log_audit(db, user, "LOGOUT", "user", user.id, {"login": user.login}, ip)
        db.commit()

    response.delete_cookie(SESSION_COOKIE_NAME, path="/")
    response.delete_cookie(CSRF_COOKIE_NAME, path="/")
    return {"status": "ok"}
