import os
from pathlib import Path

_PLACEHOLDER_MARKERS = (
    "change_me",
    "local_dev",
    "secret_key",
    "default",
    "example",
)


def _load_validated_secret_key() -> str:
    raw = (os.getenv("SECRET_KEY") or "").strip()
    is_test = bool(os.getenv("PYTEST_CURRENT_TEST")) or os.getenv("APP_ENV") == "test"
    if len(raw) < 32:
        raise RuntimeError(
            "SECRET_KEY must be set to a unique random value of at least 32 characters."
        )
    if not is_test and any(marker in raw.lower() for marker in _PLACEHOLDER_MARKERS):
        raise RuntimeError(
            "SECRET_KEY must not use a predictable placeholder or example value."
        )
    return raw


class Settings:
    def __init__(self) -> None:
        self.DATABASE_URL: str = os.getenv("DATABASE_URL", "sqlite:///./dev.db")
        self.DATABASE_MIGRATION_URL: str | None = (
            os.getenv("DATABASE_MIGRATION_URL") or None
        )
        self.POSTGRES_APP_USER: str | None = (
            os.getenv("POSTGRES_APP_USER") or None
        )
        self.POSTGRES_APP_PASSWORD: str | None = (
            os.getenv("POSTGRES_APP_PASSWORD") or None
        )
        self.SECRET_KEY: str = _load_validated_secret_key()
        self.SESSION_TTL_HOURS: int = int(os.getenv("SESSION_TTL_HOURS", "4"))
        self.DEMO_MODE: bool = os.getenv("DEMO_MODE", "false").lower() == "true"

        raw_origins = os.getenv(
            "CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
        )
        self.CORS_ORIGINS: list[str] = [
            origin.strip() for origin in raw_origins.split(",") if origin.strip()
        ]

        base_dir = Path(__file__).resolve().parents[2]
        self.UPLOAD_DIR: Path = Path(
            os.getenv("UPLOAD_DIR", str(base_dir / "uploads"))
        )
        self.UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

        default_seed = base_dir.parent / "docs" / "test-data"
        self.SEED_DATA_DIR: Path = Path(
            os.getenv("SEED_DATA_DIR", str(default_seed))
        )

        self.MAX_UPLOAD_MB: int = int(os.getenv("MAX_UPLOAD_MB", "15"))
        self.MAX_UPLOAD_BYTES: int = self.MAX_UPLOAD_MB * 1024 * 1024

        self.COOKIE_SECURE: bool = (
            os.getenv("COOKIE_SECURE", "true").lower() == "true"
        )


settings = Settings()
