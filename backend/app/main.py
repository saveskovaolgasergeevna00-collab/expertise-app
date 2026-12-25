from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api import admin, applications, auth
from app.core.config import settings
from app.core.database import Base, SessionLocal, engine, get_db
from app.core.security import SecurityAndRateLimitMiddleware
from app.core.seed import seed_database


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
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


from fastapi import Depends, HTTPException
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.entities import Application, User, UserRole
from app.services.ai_adapter import analyze_sensitive_fragments

@app.post("/applications/{app_id}/ai-check")
def run_ai_check(app_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.role == UserRole.ADMIN:
        raise HTTPException(status_code=403, detail="Администратор не имеет доступа к материалам")
    app_obj = db.query(Application).filter(Application.id == app_id).first()
    if not app_obj:
        raise HTTPException(status_code=404, detail="Заявка не найдена")
    sample_text = f"Название: {app_obj.title}. Направление: {app_obj.direction}."
    for f in getattr(app_obj, "files", []):
        try:
            raw = Path(f.storage_path).read_bytes()[:4000]
            sample_text += "\n" + raw.decode("utf-8", errors="ignore")
        except Exception:
            pass
    return analyze_sensitive_fragments(sample_text)
