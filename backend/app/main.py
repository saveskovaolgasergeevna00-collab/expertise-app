from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api import admin, applications, auth
from app.core.config import settings
from app.core.database import (
    Base,
    MigrationSessionLocal,
    get_db,
    migration_engine,
)
from app.core.security import SecurityAndRateLimitMiddleware
from app.core.seed import seed_database


def _pg_ident(name: str) -> str:
    clean = "".join(ch for ch in name if ch.isalnum() or ch == "_")
    if not clean:
        raise ValueError("Invalid SQL identifier")
    return f'"{clean}"'


def _ensure_schema_migrations() -> None:
    """Идемпотентно обновляет схему и настраивает роль БД с минимальными правами."""
    with migration_engine.begin() as conn:
        dialect = migration_engine.dialect.name
        if dialect == "postgresql":
            conn.execute(
                text(
                    "ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 1"
                )
            )
            if settings.POSTGRES_APP_USER and settings.POSTGRES_APP_PASSWORD:
                role_ident = _pg_ident(settings.POSTGRES_APP_USER)
                role_exists = conn.execute(
                    text("SELECT 1 FROM pg_roles WHERE rolname = :r"),
                    {"r": settings.POSTGRES_APP_USER},
                ).scalar()
                pw_lit = settings.POSTGRES_APP_PASSWORD.replace("'", "''")
                if not role_exists:
                    conn.execute(
                        text(f"CREATE ROLE {role_ident} LOGIN PASSWORD '{pw_lit}'")
                    )
                else:
                    conn.execute(
                        text(f"ALTER ROLE {role_ident} WITH LOGIN PASSWORD '{pw_lit}'")
                    )
                conn.execute(text("REVOKE CREATE ON SCHEMA public FROM PUBLIC"))
                conn.execute(text(f"GRANT USAGE ON SCHEMA public TO {role_ident}"))
                conn.execute(
                    text(
                        f"GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO {role_ident}"
                    )
                )
                conn.execute(
                    text(f"REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_logs FROM {role_ident}")
                )
                conn.execute(
                    text(f"GRANT SELECT, INSERT ON TABLE audit_logs TO {role_ident}")
                )
                conn.execute(
                    text(
                        f"GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO {role_ident}"
                    )
                )
        elif dialect == "sqlite":
            cols = {row[1] for row in conn.execute(text("PRAGMA table_info(users)")).fetchall()}
            if "token_version" not in cols:
                conn.execute(
                    text("ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1")
                )


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=migration_engine)
    _ensure_schema_migrations()
    db = MigrationSessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title="Экспертиза-Сириус API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(SecurityAndRateLimitMiddleware, max_requests=300, window_seconds=60)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health_check(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {"status": "ok", "db": "ok"}


app.include_router(auth.router)
app.include_router(applications.router)
app.include_router(admin.router)
