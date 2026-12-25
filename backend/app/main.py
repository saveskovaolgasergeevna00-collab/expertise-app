from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api import admin, applications, auth
from app.core.config import settings
from app.core.database import get_db
from app.core.security import SecurityAndRateLimitMiddleware
from app.migrate import run_migrations_and_seed


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if settings.DATABASE_URL.startswith("sqlite"):
        run_migrations_and_seed()
    yield


app = FastAPI(
    title="Экспертиза-Сириус API",
    version="1.0.0",
    lifespan=lifespan,
    docs_url="/docs" if settings.DEMO_MODE else None,
    redoc_url="/redoc" if settings.DEMO_MODE else None,
    openapi_url="/openapi.json" if settings.DEMO_MODE else None,
)

app.add_middleware(SecurityAndRateLimitMiddleware, max_requests=300, window_seconds=60)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-CSRF-Token"],
)


@app.get("/health")
def health_check(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {"status": "ok", "db": "ok"}


app.include_router(auth.router)
app.include_router(applications.router)
app.include_router(admin.router)
