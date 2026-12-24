import hashlib
import hmac
import json
import secrets
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import desc, select
from sqlalchemy.orm import Session
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from app.core.config import settings
from app.core.database import get_db
from app.models.models import AuditLog, User

SESSION_COOKIE_NAME = "sirius_session"
CSRF_COOKIE_NAME = "sirius_csrf"
ALGORITHM = "HS256"
PBKDF2_ITERATIONS = 260_000


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        PBKDF2_ITERATIONS,
    )
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        algo, iters_str, salt, expected_hex = stored_hash.split("$", 3)
        if algo != "pbkdf2_sha256":
            return False
        iters = int(iters_str)
        dk = hashlib.pbkdf2_hmac(
            "sha256",
            password.encode("utf-8"),
            salt.encode("utf-8"),
            iters,
        )
        return hmac.compare_digest(dk.hex(), expected_hex)
    except Exception:
        return False


def create_access_token(user: User) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user.id),
        "login": user.login,
        "role": user.role,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=settings.SESSION_TTL_HOURS)).timestamp()),
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=ALGORITHM)


def decode_access_token(token: str) -> dict[str, Any]:
    try:
        return jwt.decode(token, settings.SECRET_KEY, algorithms=[ALGORITHM])
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Сессия недействительна или истекла. Выполните вход повторно.",
        ) from exc


def _extract_token(request: Request) -> tuple[str | None, bool]:
    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.lower().startswith("bearer "):
        return auth_header[7:].strip(), True
    cookie_token = request.cookies.get(SESSION_COOKIE_NAME)
    if cookie_token:
        return cookie_token, False
    return None, False


def get_current_user(
    request: Request,
    db: Session = Depends(get_db),
) -> User:
    token, _ = _extract_token(request)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Требуется авторизация через корпоративное SSO.",
        )
    payload = decode_access_token(token)
    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Некорректный токен сессии.",
        )
    user = db.get(User, int(user_id))
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Учетная запись не найдена или заблокирована.",
        )
    return user


def verify_csrf(request: Request) -> None:
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return
    token, is_bearer = _extract_token(request)
    if is_bearer or not token:
        return
    csrf_cookie = request.cookies.get(CSRF_COOKIE_NAME)
    csrf_header = request.headers.get("X-CSRF-Token")
    if not csrf_cookie or not csrf_header or not hmac.compare_digest(csrf_cookie, csrf_header):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Ошибка проверки CSRF-токена. Обновите страницу.",
        )


def require_roles(*allowed_roles: str):
    def dependency(user: User = Depends(get_current_user)) -> User:
        if user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Недостаточно прав для выполнения данного действия.",
            )
        return user

    return dependency


def _compute_audit_hash(
    ts_iso: str,
    user_login: str,
    action: str,
    entity_type: str,
    entity_id: str | None,
    details_json: str,
    prev_hash: str,
) -> str:
    raw = f"{ts_iso}|{user_login}|{action}|{entity_type}|{entity_id or ''}|{details_json}|{prev_hash}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def log_audit(
    db: Session,
    user: User | None,
    action: str,
    entity_type: str,
    entity_id: str | int | None = None,
    details: dict[str, Any] | None = None,
    ip_address: str = "",
) -> AuditLog:
    last_entry = db.scalar(select(AuditLog).order_by(desc(AuditLog.id)).limit(1))
    prev_hash = last_entry.entry_hash if last_entry else ("0" * 64)

    ts = datetime.now(timezone.utc)
    ts_iso = ts.isoformat()
    user_login = user.login if user else "system"
    user_role = user.role if user else "system"
    user_id = user.id if user else None
    ent_id = str(entity_id) if entity_id is not None else None
    details_str = json.dumps(details or {}, ensure_ascii=False, sort_keys=True)
    entry_hash = _compute_audit_hash(
        ts_iso, user_login, action, entity_type, ent_id, details_str, prev_hash
    )

    entry = AuditLog(
        timestamp=ts,
        user_id=user_id,
        user_login=user_login,
        user_role=user_role,
        action=action,
        entity_type=entity_type,
        entity_id=ent_id,
        details_json=details_str,
        ip_address=ip_address,
        prev_hash=prev_hash,
        entry_hash=entry_hash,
    )
    db.add(entry)
    return entry


def verify_audit_chain(db: Session) -> bool:
    entries = db.scalars(select(AuditLog).order_by(AuditLog.id.asc())).all()
    expected_prev = "0" * 64
    for entry in entries:
        if entry.prev_hash != expected_prev:
            return False
        ts = entry.timestamp
        if ts.tzinfo is None:
            ts = ts.replace(tzinfo=timezone.utc)
        recomputed = _compute_audit_hash(
            ts.isoformat(),
            entry.user_login,
            entry.action,
            entry.entity_type,
            entry.entity_id,
            entry.details_json,
            entry.prev_hash,
        )
        if not hmac.compare_digest(recomputed, entry.entry_hash):
            return False
        expected_prev = entry.entry_hash
    return True


class SecurityAndRateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app: Any, max_requests: int = 300, window_seconds: int = 60) -> None:
        super().__init__(app)
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._buckets: dict[str, deque[float]] = defaultdict(deque)

    async def dispatch(self, request: Request, call_next: Any):
        client_ip = request.client.host if request.client else "unknown"
        if request.url.path != "/health" and client_ip != "testclient":
            now = time.monotonic()
            bucket = self._buckets[client_ip]
            while bucket and now - bucket[0] > self.window_seconds:
                bucket.popleft()
            if len(bucket) >= self.max_requests:
                return JSONResponse(
                    status_code=429,
                    content={"detail": "Превышен лимит частоты запросов. Повторите позже."},
                )
            bucket.append(now)

        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        return response
