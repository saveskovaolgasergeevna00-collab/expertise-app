import hashlib
import hmac
import ipaddress
import json
import secrets
import threading
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import desc, select, text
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

_AUDIT_LOCK = threading.Lock()

SAFE_AUDIT_DETAIL_KEYS = {
    "status",
    "previous_status",
    "deputy_user_id",
    "previous_deputy_user_id",
    "route",
    "file_kind",
    "version",
    "decision",
    "role",
    "is_active",
    "application_id",
    "reg_number",
    "conclusion_reg_number",
    "checkboxes_count",
    "members_count",
    "code",
    "category",
    "user_id",
    "checkboxes",
}


def sanitize_audit_details(details: dict[str, Any] | None) -> dict[str, Any]:
    if not details or not isinstance(details, dict):
        return {}
    clean: dict[str, Any] = {}
    for k, v in details.items():
        if k not in SAFE_AUDIT_DETAIL_KEYS:
            continue
        if isinstance(v, (bool, int, float)):
            clean[k] = v
        elif isinstance(v, str):
            clean[k] = v[:80]
        elif isinstance(v, list):
            clean[k] = [str(item)[:16] for item in v[:20]]
    return clean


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
        "role": user.role,
        "tv": user.token_version,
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


def _extract_token(request: Request) -> str | None:
    return request.cookies.get(SESSION_COOKIE_NAME)


def get_current_user(
    request: Request,
    db: Session = Depends(get_db),
) -> User:
    token = _extract_token(request)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Требуется авторизация.",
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
    try:
        token_tv = int(payload.get("tv", -1))
    except (TypeError, ValueError):
        token_tv = -1
    if token_tv != user.token_version:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Сессия завершена. Выполните вход повторно.",
        )
    return user


def verify_csrf(request: Request) -> None:
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return
    token = _extract_token(request)
    if not token:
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
    safe_details = sanitize_audit_details(details)
    with _AUDIT_LOCK:
        if db.bind and db.bind.dialect.name == "postgresql":
            db.execute(text("SELECT pg_advisory_xact_lock(72839104)"))

        last_entry = db.scalar(select(AuditLog).order_by(desc(AuditLog.id)).limit(1))
        prev_hash = last_entry.entry_hash if last_entry else ("0" * 64)

        ts = datetime.now(timezone.utc)
        ts_iso = ts.isoformat()
        user_login = user.login if user else "system"
        user_role = user.role if user else "system"
        user_id = user.id if user else None
        ent_id = str(entity_id) if entity_id is not None else None
        details_str = json.dumps(safe_details, ensure_ascii=False, sort_keys=True)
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
        db.flush()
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


_BUCKET_LIMITS: dict[str, int] = {
    "auth": 20,
    "upload": 30,
    "docgen": 20,
    "default": 300,
}


def _classify_request(method: str, path: str) -> str:
    if method == "POST" and path in ("/auth/login", "/auth/register", "/auth/change-password"):
        return "auth"
    if method == "POST" and path.startswith("/applications/") and path.endswith("/files"):
        return "upload"
    if method == "POST" and (
        path.endswith("/generate-author-ref")
        or path.endswith("/conclusion")
        or path.endswith("/approve")
    ):
        return "docgen"
    return "default"


def resolve_client_ip(request: Request) -> str:
    peer_ip = request.client.host if request.client else "unknown"
    is_trusted_proxy = False
    try:
        addr = ipaddress.ip_address(peer_ip)
        for cidr in settings.TRUSTED_PROXIES:
            try:
                if addr in ipaddress.ip_network(cidr, strict=False):
                    is_trusted_proxy = True
                    break
            except ValueError:
                continue
    except ValueError:
        is_trusted_proxy = False
    if is_trusted_proxy:
        forwarded = (request.headers.get("X-Real-IP") or "").strip()
        if forwarded:
            try:
                return str(ipaddress.ip_address(forwarded))
            except ValueError:
                return peer_ip
    return peer_ip


COMMON_PASSWORDS = {
    "12345678",
    "123456789",
    "1234567890",
    "password",
    "password123",
    "qwerty123",
    "qwertyui",
    "qwertyuiop",
    "admin123",
    "administrator",
    "sirius123",
    "sirius2025",
    "sirius2026",
    "letmein1",
    "welcome1",
    "11111111",
    "00000000",
    "passw0rd",
    "test1234",
    "user1234",
    "1q2w3e4r",
    "1qaz2wsx",
    "zaq12wsx",
    "asdfghjk",
    "changeme",
    "default1",
    "secret12",
    "expert123",
    "author123",
    "aaaaaaaa",
    "87654321",
    "12341234",
}


def validate_password_strength(password: str, login: str = "") -> None:
    if len(password) < 8:
        raise HTTPException(
            status_code=400, detail="Пароль должен содержать не менее 8 символов."
        )
    lowered = password.strip().lower()
    if lowered in COMMON_PASSWORDS:
        raise HTTPException(
            status_code=400,
            detail="Этот пароль слишком распространён. Выберите более надёжную комбинацию.",
        )
    if len(set(password)) < 3:
        raise HTTPException(
            status_code=400,
            detail="Пароль слишком однообразный. Используйте разные символы.",
        )
    clean_login = login.strip().lower()
    if clean_login and (
        lowered == clean_login or lowered == clean_login.split("@")[0]
    ):
        raise HTTPException(
            status_code=400,
            detail="Пароль не должен совпадать с логином.",
        )


class SecurityAndRateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app: Any, max_requests: int = 300, window_seconds: int = 60) -> None:
        super().__init__(app)
        self.window_seconds = window_seconds
        self._buckets: dict[tuple[str, str], deque[float]] = defaultdict(deque)
        self._limits = {**_BUCKET_LIMITS, "default": max_requests}
        self._last_cleanup = time.monotonic()

    def _cleanup_buckets(self, now: float) -> None:
        if now - self._last_cleanup < self.window_seconds and len(self._buckets) <= 1000:
            return
        stale_keys = [
            k
            for k, q in self._buckets.items()
            if not q or now - q[-1] > self.window_seconds
        ]
        for k in stale_keys:
            del self._buckets[k]
        self._last_cleanup = now

    async def dispatch(self, request: Request, call_next: Any):
        client_ip = resolve_client_ip(request)
        test_rl = request.headers.get("X-Test-RateLimit") == "1"
        bypass_for_tests = (settings.APP_ENV == "test") and not test_rl
        if request.url.path != "/health" and not bypass_for_tests:
            bucket_name = _classify_request(request.method, request.url.path)
            limit = self._limits.get(bucket_name, 300)
            key = (client_ip, bucket_name)
            now = time.monotonic()
            self._cleanup_buckets(now)
            bucket = self._buckets[key]
            while bucket and now - bucket[0] > self.window_seconds:
                bucket.popleft()
            if len(bucket) >= limit:
                return JSONResponse(
                    status_code=429,
                    content={"detail": "Превышен лимит частоты запросов. Повторите позже."},
                )
            bucket.append(now)

        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        if request.url.path.startswith(("/applications", "/admin", "/auth")):
            if "cache-control" not in {k.lower() for k in response.headers.keys()}:
                response.headers["Cache-Control"] = "no-store"
                response.headers.setdefault("Pragma", "no-cache")
        return response
