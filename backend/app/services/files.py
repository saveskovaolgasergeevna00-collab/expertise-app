import hashlib
import io
import uuid
from pathlib import Path

from docx import Document
from fastapi import HTTPException, status
from pypdf import PdfReader

from app.core.config import settings

ALLOWED_EXTENSIONS = {".pdf", ".docx", ".doc", ".txt"}
MIME_BY_EXT = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".doc": "application/msword",
    ".txt": "text/plain",
}


def validate_upload(filename: str, content: bytes) -> tuple[str, str]:
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Недопустимый формат файла '{ext}'. Разрешены: PDF, DOCX, DOC, TXT.",
        )

    if len(content) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Загружаемый файл пуст.",
        )

    if len(content) > settings.MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Размер файла превышает допустимый предел {settings.MAX_UPLOAD_MB} МБ.",
        )

    # Проверка сигнатуры (magic bytes) для защиты от подмены расширения
    if ext == ".pdf" and not content.startswith(b"%PDF-"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Содержимое файла не соответствует формату PDF.",
        )
    if ext == ".docx" and not content.startswith(b"PK\x03\x04"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Содержимое файла не соответствует формату DOCX.",
        )

    return ext, MIME_BY_EXT[ext]


def extract_text_from_bytes(filename: str, content: bytes) -> str:
    ext = Path(filename).suffix.lower()
    try:
        if ext == ".docx":
            doc = Document(io.BytesIO(content))
            parts = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
            for table in doc.tables:
                for row in table.rows:
                    cells = [c.text.strip() for c in row.cells if c.text.strip()]
                    if cells:
                        parts.append(" | ".join(cells))
            return "\n".join(parts)
        if ext == ".pdf":
            reader = PdfReader(io.BytesIO(content))
            pages = [page.extract_text() or "" for page in reader.pages]
            return "\n".join(p.strip() for p in pages if p.strip())
        if ext == ".txt":
            return content.decode("utf-8", errors="replace")
    except Exception:
        return ""
    return ""


def save_file_bytes(filename: str, content: bytes) -> tuple[str, str, int]:
    ext = Path(filename).suffix.lower()
    stored_name = f"{uuid.uuid4().hex}{ext}"
    target_path = settings.UPLOAD_DIR / stored_name
    target_path.parent.mkdir(parents=True, exist_ok=True)
    target_path.write_bytes(content)
    digest = hashlib.sha256(content).hexdigest()
    return stored_name, digest, len(content)


def read_stored_file(stored_filename: str) -> bytes:
    safe_name = Path(stored_filename).name
    target_path = settings.UPLOAD_DIR / safe_name
    if not target_path.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Файл не найден в хранилище.",
        )
    return target_path.read_bytes()
