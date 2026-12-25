import hashlib
import io
import re
import uuid
import zipfile
from pathlib import Path

from docx import Document
from fastapi import HTTPException, UploadFile, status
from pypdf import PdfReader

from app.core.config import settings

ALLOWED_EXTENSIONS = {".pdf", ".docx", ".doc", ".txt"}
MIME_BY_EXT = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".doc": "application/msword",
    ".txt": "text/plain",
}
_CHUNK_SIZE = 65_536
_MAX_PDF_PAGES_VALIDATE = 250
_MAX_PDF_PAGES_EXTRACT = 100
_MAX_EXTRACTED_CHARS = 300_000
_MAX_DOCX_ZIP_ENTRIES = 500
_OLE2_MAGIC = b"\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1"


async def read_upload_limited(upload: UploadFile, max_bytes: int) -> bytes:
    """Потоковое чтение файла с прерыванием при превышении лимита до загрузки целиком в память."""
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await upload.read(_CHUNK_SIZE)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=f"Размер файла превышает допустимый предел {settings.MAX_UPLOAD_MB} МБ.",
            )
        chunks.append(chunk)
    return b"".join(chunks)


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

    # Проверка сигнатуры и внутренней структуры формата (защита от подмены и zip-бомб)
    if ext == ".pdf":
        if not content.startswith(b"%PDF-"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Содержимое файла не соответствует формату PDF.",
            )
        try:
            reader = PdfReader(io.BytesIO(content))
            if len(reader.pages) > _MAX_PDF_PAGES_VALIDATE:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"PDF превышает допустимое число страниц ({_MAX_PDF_PAGES_VALIDATE}).",
                )
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Поврежденный или некорректный PDF-файл.",
            ) from exc

    if ext == ".docx":
        if not content.startswith(b"PK\x03\x04"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Содержимое файла не соответствует формату DOCX.",
            )
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as zf:
                infolist = zf.infolist()
                if len(infolist) > _MAX_DOCX_ZIP_ENTRIES:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="Архив DOCX содержит слишком много вложенных записей.",
                    )
                names = {info.filename for info in infolist}
                if "word/document.xml" not in names:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="Архив не является корректным документом DOCX.",
                    )
                uncompressed = sum(info.file_size for info in infolist)
                if uncompressed > settings.MAX_UPLOAD_BYTES * 5:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="Распакованный размер DOCX превышает безопасный предел.",
                    )
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Поврежденный или некорректный DOCX-файл.",
            ) from exc

    if ext == ".doc" and not content.startswith(_OLE2_MAGIC):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Содержимое файла не соответствует формату DOC.",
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
            return "\n".join(parts)[:_MAX_EXTRACTED_CHARS]
        if ext == ".pdf":
            reader = PdfReader(io.BytesIO(content))
            pages = [
                page.extract_text() or ""
                for page in reader.pages[:_MAX_PDF_PAGES_EXTRACT]
            ]
            return "\n".join(p.strip() for p in pages if p.strip())[:_MAX_EXTRACTED_CHARS]
        if ext == ".txt":
            return content.decode("utf-8", errors="replace")[:_MAX_EXTRACTED_CHARS]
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


def build_meaningful_filename(
    original_filename: str,
    file_kind: str,
    app_label: str,
    author_full_name: str,
    version: int = 1,
) -> str:
    """Формирует осмысленное имя файла: ЭК-2026-0001_Материал_Соколов_v1.docx"""
    ext = Path(original_filename).suffix.lower() or ".docx"
    kind_map = {
        "material": "Материал",
        "abstract_ru": "Реферат_RU",
        "author_ref_signed": "Авторская_справка_скан",
        "author_ref_pdf": "Авторская_справка",
        "author_ref_docx": "Авторская_справка",
        "conclusion_pdf": "Заключение",
        "conclusion_docx": "Заключение",
    }
    kind_label = kind_map.get(file_kind, "Документ")
    surname = (author_full_name.strip().split() or ["Автор"])[0]
    safe_label = re.sub(r"[^0-9A-Za-zА-Яа-яЁё_-]+", "_", app_label).strip("_")
    safe_surname = re.sub(r"[^0-9A-Za-zА-Яа-яЁё-]+", "_", surname).strip("_") or "Автор"
    return f"{safe_label}_{kind_label}_{safe_surname}_v{version}{ext}"


def sanitize_display_filename(display_name: str, original_filename: str) -> str:
    ext = Path(original_filename).suffix.lower()
    raw = Path(display_name.strip()).name
    stem = Path(raw).stem if raw.lower().endswith(ext) and ext else raw
    clean_stem = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', "_", stem).strip(" ._")
    if not clean_stem:
        return Path(original_filename).name
    return f"{clean_stem}{ext}"


def read_stored_file(stored_filename: str) -> bytes:
    safe_name = Path(stored_filename).name
    target_path = settings.UPLOAD_DIR / safe_name
    if not target_path.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Файл не найден в хранилище.",
        )
    return target_path.read_bytes()
