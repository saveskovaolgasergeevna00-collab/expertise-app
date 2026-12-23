import hashlib
import os
from pathlib import Path
import sys

# Добавляем backend/ в sys.path, чтобы работали импорты вида `from app...`
BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy import text  # noqa: E402

from app.db.session import SessionLocal  # noqa: E402
from app.models.enums import UserRole  # noqa: E402
from app.models.user import User  # noqa: E402


def hash_test_password(plain_password: str) -> str:
    """Тестовый хэш на стандартном hashlib (без внешних библиотек)."""
    salt = os.urandom(16).hex()
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        plain_password.encode("utf-8"),
        salt.encode("utf-8"),
        100_000,
    ).hex()
    return f"pbkdf2_sha256${salt}${digest}"


TEST_USERS = [
    {
        "email": "author@example.local",
        "full_name": "Тестовый Автор",
        "password": "Password123!",
        "role": UserRole.AUTHOR,
        "is_active": True,
    },
    {
        "email": "secretary@example.local",
        "full_name": "Тестовый Секретарь",
        "password": "Password123!",
        "role": UserRole.SECRETARY,
        "is_active": True,
    },
    {
        "email": "expert1@example.local",
        "full_name": "Тестовый Эксперт 1",
        "password": "Password123!",
        "role": UserRole.EXPERT,
        "is_active": True,
    },
    {
        "email": "expert2@example.local",
        "full_name": "Тестовый Эксперт 2",
        "password": "Password123!",
        "role": UserRole.EXPERT,
        "is_active": True,
    },
    {
        "email": "chair@example.local",
        "full_name": "Тестовый Председатель",
        "password": "Password123!",
        "role": UserRole.CHAIR,
        "is_active": True,
    },
    {
        "email": "admin@example.local",
        "full_name": "Тестовый Администратор",
        "password": "Password123!",
        "role": UserRole.ADMIN,
        "is_active": True,
    },
]


def seed_and_check_db() -> None:
    created_count = 0
    skipped_count = 0

    with SessionLocal() as db:
        # 1. Проверяем работоспособность подключения к PostgreSQL
        db_version = db.execute(text("SELECT version()")).scalar_one()
        print(f"Подключение к БД успешно: {db_version}")

        # 2. Добавляем тестовых пользователей, если их ещё нет
        for item in TEST_USERS:
            existing = db.query(User).filter(User.email == item["email"]).first()
            if existing:
                skipped_count += 1
                continue

            user = User(
                email=item["email"],
                full_name=item["full_name"],
                password_hash=hash_test_password(item["password"]),
                role=item["role"],
                is_active=item["is_active"],
            )
            db.add(user)
            created_count += 1

        db.commit()

        # 3. Контрольная выборка — проверяем, что записи реально читаются из таблицы
        total_users = db.query(User).count()

    print(
        f"Готово. Создано: {created_count}, уже было: {skipped_count}, "
        f"всего пользователей в таблице users: {total_users}."
    )


if __name__ == "__main__":
    seed_and_check_db()