from pathlib import Path
import sys

# Добавляем backend/ в sys.path, чтобы работали импорты вида `from app...`
BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import app.models  # noqa: F401, E402 — регистрирует все модели в Base.metadata
from app.db.session import Base, engine  # noqa: E402


def create_tables() -> None:
    Base.metadata.create_all(bind=engine)
    print("Таблицы и типы в PostgreSQL успешно созданы/проверены.")


if __name__ == "__main__":
    create_tables()