# Система экспертизы заявок (Монорепозиторий)

## Структура проекта
- `backend/` — серверное API на Python (FastAPI + SQLAlchemy)
- `frontend/` — клиентское веб-приложение на React + TypeScript (сборка Parcel + Nginx)
- `docs/` — документация и тест-кейсы
- `docker-compose.yml` — единый запуск базы данных PostgreSQL, API и фронтенда

## Быстрый запуск через Docker

1. Клонируйте репозиторий и перейдите в ветку `dev`:
   ```bash
   git clone https://github.com
   cd expertise-app
   git checkout dev
   ```

2. Создайте файл переменных окружения из шаблона:
   ```bash
   cp .env.example .env
   ```

3. Соберите и запустите все контейнеры:
   ```bash
   docker compose up -d --build
   ```

## Проверка работы после запуска
- **Веб-интерфейс (Frontend + Nginx):** http://localhost:3000
- **API и документация Swagger (Backend):** http://localhost:8000/docs
- **Проверка здоровья API:** http://localhost:8000/health

## Остановка и перезапуск
- Остановить контейнеры (данные в БД и файлы сохраняются):
  ```bash
  docker compose down
  ```
- Повторный запуск:
  ```bash
  docker compose up -d
  ```
