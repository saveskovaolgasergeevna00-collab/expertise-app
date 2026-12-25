from collections.abc import Generator

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import settings

connect_args = (
    {"check_same_thread": False}
    if settings.DATABASE_URL.startswith("sqlite")
    else {}
)

engine = create_engine(
    settings.DATABASE_URL,
    connect_args=connect_args,
    pool_pre_ping=True,
)

migration_url = settings.DATABASE_MIGRATION_URL or settings.DATABASE_URL
migration_connect_args = (
    {"check_same_thread": False}
    if migration_url.startswith("sqlite")
    else {}
)
migration_engine = (
    engine
    if migration_url == settings.DATABASE_URL
    else create_engine(
        migration_url,
        connect_args=migration_connect_args,
        pool_pre_ping=True,
    )
)

SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
)

MigrationSessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=migration_engine,
)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
