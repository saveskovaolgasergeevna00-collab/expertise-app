import os
import secrets
from pathlib import Path


class Settings:
    def __init__(self) -> None:
        self.DATABASE_URL: str = os.getenv("DATABASE_URL", "sqlite:///./dev.db")
        self.SECRET_KEY: str = os.getenv("SECRET_KEY") or secrets.token_hex(32)
        self.SESSION_TTL_HOURS: int = int(os.getenv("SESSION_TTL_HOURS", "12"))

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

        self.AI_PROVIDER: str = os.getenv("AI_PROVIDER", "local")
        self.AI_API_BASE_URL: str = os.getenv("AI_API_BASE_URL", "")
        self.AI_API_KEY: str = os.getenv("AI_API_KEY", "")
        self.AI_MODEL: str = os.getenv("AI_MODEL", "")

        self.COOKIE_SECURE: bool = (
            os.getenv("COOKIE_SECURE", "false").lower() == "true"
        )


settings = Settings()
