import os

from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

from app.core.config import settings
from app.core.database import Base
from app.core.seed import seed_database


def _pg_ident(name: str) -> str:
    clean = "".join(ch for ch in name if ch.isalnum() or ch == "_")
    if not clean:
        raise ValueError("Invalid SQL identifier")
    return f'"{clean}"'


def run_migrations_and_seed() -> None:
    """Идемпотентная инициализация схемы, роли с минимальными правами и начальных данных."""
    mig_url = (os.getenv("DATABASE_MIGRATION_URL") or "").strip() or settings.DATABASE_URL
    connect_args = {"check_same_thread": False} if mig_url.startswith("sqlite") else {}
    mig_engine = create_engine(mig_url, connect_args=connect_args, pool_pre_ping=True)
    try:
        Base.metadata.create_all(bind=mig_engine)
        with mig_engine.begin() as conn:
            dialect = mig_engine.dialect.name
            if dialect == "postgresql":
                conn.execute(
                    text(
                        "ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 1"
                    )
                )
                app_user = (os.getenv("POSTGRES_APP_USER") or "").strip()
                app_password = os.getenv("POSTGRES_APP_PASSWORD") or ""
                if app_user and app_password:
                    role_ident = _pg_ident(app_user)
                    role_exists = conn.execute(
                        text("SELECT 1 FROM pg_roles WHERE rolname = :r"),
                        {"r": app_user},
                    ).scalar()
                    pw_lit = app_password.replace("'", "''")
                    if not role_exists:
                        conn.exec_driver_sql(
                            f"CREATE ROLE {role_ident} LOGIN PASSWORD '{pw_lit}'"
                        )
                    else:
                        conn.exec_driver_sql(
                            f"ALTER ROLE {role_ident} WITH LOGIN PASSWORD '{pw_lit}'"
                        )
                    conn.exec_driver_sql("REVOKE CREATE ON SCHEMA public FROM PUBLIC")
                    conn.exec_driver_sql(f"GRANT USAGE ON SCHEMA public TO {role_ident}")
                    conn.exec_driver_sql(
                        f"GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO {role_ident}"
                    )
                    conn.exec_driver_sql(
                        f"REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_logs FROM {role_ident}"
                    )
                    conn.exec_driver_sql(
                        f"GRANT SELECT, INSERT ON TABLE audit_logs TO {role_ident}"
                    )
                    conn.exec_driver_sql(
                        f"GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO {role_ident}"
                    )
            elif dialect == "sqlite":
                cols = {
                    row[1]
                    for row in conn.execute(text("PRAGMA table_info(users)")).fetchall()
                }
                if "token_version" not in cols:
                    conn.execute(
                        text(
                            "ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1"
                        )
                    )

        SessionMig = sessionmaker(autocommit=False, autoflush=False, bind=mig_engine)
        db = SessionMig()
        try:
            seed_database(db)
        finally:
            db.close()
    finally:
        mig_engine.dispose()


if __name__ == "__main__":
    run_migrations_and_seed()
