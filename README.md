# Экспертиза-Сириус

Веб-система автоматизации внутреннего экспертного контроля материалов, предназначенных к открытому опубликованию в АНОО ВО «Университет «Сириус» (кейс хакатона **HACK 2026/27**).

---

## Содержание

- [Архитектура и стек](#архитектура-и-стек)
- [Требования](#требования)
- [Полная установка и запуск через Docker Compose](#полная-установка-и-запуск-через-docker-compose)
- [Локальная установка без Docker (для разработки)](#локальная-установка-без-docker-для-разработки)
- [Тестовые учетные записи (М12)](#тестовые-учетные-записи-м12)
- [Переменные окружения](#переменные-окружения)
- [Структура проекта](#структура-проекта)
- [Информационная безопасность и 152-ФЗ](#информационная-безопасность-и-152-фз)
- [Проверка и автотесты](#проверка-и-автотесты)

---

## Архитектура и стек

- **Frontend (`frontend/`):** React 18 + TypeScript + Parcel. В Docker собирается в статический бандл и отдаётся через `nginx:1.27-alpine` на порту `3000` (контейнер слушает `8080`). Запросы `/api/*` проксируются Nginx на `http://backend:8000/*`.
- **Backend (`backend/`):** FastAPI (Python 3.12) + SQLAlchemy 2.0 + Pydantic + ReportLab (PDF с `DejaVuSans`) + `python-docx` (DOCX) + `pypdf`. Точка входа: `app.main:app`, healthcheck: `GET /health`.
- **База данных (`db`):** PostgreSQL 16 (`postgres:16-alpine`). При первом запуске таблицы и синтетические тестовые данные (М12) создаются автоматически.
- **Хранилище файлов:** Docker-том `backend_uploads` (файлы хранятся под UUID-именами).
- **Внешние справочные ресурсы:** `https://www.ecguide.ru/` и `https://fstec.ru/` (поиск по спискам контролируемых товаров и технологий ФСТЭК).

Интеграция с корпоративным Yandex SSO предусмотрена на следующие итерации; в текущей версии реализована полноценная регистрация авторов, вход по паролю (`PBKDF2-HMAC-SHA256` + `HttpOnly` JWT-сессия) и Личный кабинет для каждой роли.

---

## Требования

### Вариант 1: Docker (рекомендуется)
- Git
- Docker Engine **24+** (или Docker Desktop)
- Docker Compose **v2+** (`docker compose version`)
- Свободный порт: **`3000`** (веб-интерфейс по HTTP) или **`80` / `443`** (HTTPS через `docker-compose.tls.yml`). Контейнер `backend` (`8000`) изолирован во внутренней сети Docker, а `db` (`5432`) привязан только к `127.0.0.1`.

### Вариант 2: Без Docker (локальная разработка)
- Git
- Python **3.12** (на Python 3.14 см. примечание в разделе локальной установки)
- Node.js **20+** (проверено на **v22**) и `npm`

---

## Полная установка и запуск через Docker Compose

### 1. Клонирование репозитория

```bash
git clone https://github.com/saveskovaolgasergeevna00-collab/expertise-app.git
cd expertise-app
```

### 2. Настройка переменных окружения

Скопируйте шаблон `.env.example` в `.env`:

```bash
cp .env.example .env
```

*(В Windows PowerShell: `Copy-Item .env.example .env`)*

Сгенерируйте случайные значения для `POSTGRES_PASSWORD`, `POSTGRES_APP_PASSWORD` и `SECRET_KEY` и пропишите их в `.env` (например, через Python):

```bash
python3 -c 'import secrets; print("POSTGRES_PASSWORD=" + secrets.token_hex(12)); print("POSTGRES_APP_PASSWORD=" + secrets.token_hex(12)); print("SECRET_KEY=" + secrets.token_hex(32))'
```

Для локальной HTTP-демонстрации с тестовыми аккаунтами М12 установите в `.env`:
`DEMO_MODE=true` и `COOKIE_SECURE=false`. Для рабочего контура с HTTPS оставьте `DEMO_MODE=false` и `COOKIE_SECURE=true`.

### 3. Сборка и запуск всех сервисов

```bash
docker compose up -d --build
```

*(На Linux, если пользователь ещё не перезашёл после добавления в группу `docker`, используйте `sudo docker compose up -d --build`.)*

#### Запуск с TLS/HTTPS (рекомендуется для рабочего контура)

Поместите сертификат и ключ в `./certs/server.crt` и `./certs/server.key`, затем запустите с TLS-оверлеем:

```bash
docker compose -f docker-compose.yml -f docker-compose.tls.yml up -d --build
```

### 4. Проверка готовности

Дождитесь, пока `db` и `backend` перейдут в статус `healthy`:

```bash
docker compose ps
curl http://localhost:3000/api/health
```

Ожидаемый ответ:

```json
{"status":"ok","db":"ok"}
```

### 5. Открытие в браузере

- **Веб-приложение:** `http://localhost:3000` (или `https://<домен>` при запуске с `docker-compose.tls.yml`)

### 6. Полезные команды управления

```bash
# Посмотреть логи всех сервисов (или только backend)
docker compose logs -f
docker compose logs -f backend

# Остановить контейнеры (данные БД сохранятся)
docker compose down

# Полный сброс с пересозданием БД и повторной загрузкой тестовых данных
docker compose down -v
docker compose up -d --build
```

---

## Локальная установка без Docker (для разработки)

### Backend (FastAPI)

```bash
cd backend
python3 -m venv .venv

# Linux / macOS:
source .venv/bin/activate
# Windows PowerShell:
# .venv\Scripts\Activate.ps1

pip install --upgrade pip
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

- Без переменной `DATABASE_URL` бэкенд автоматически использует локальную SQLite-базу `backend/dev.db` и заполняет её тестовыми данными при первом старте.
- **Примечание для Python 3.14:** для `psycopg-binary` может не существовать колеса версии `3.2.3`. Используйте Python **3.12** (как в Docker) либо для локального запуска с SQLite установите пакеты без `psycopg[binary]` или обновите его до `>=3.2.10`.

### Frontend (React + Parcel)

В отдельном терминале:

```bash
cd frontend
npm install
npm start
```

Приложение откроется на `http://localhost:3000` и будет обращаться к API по адресу `http://localhost:8000` (настраивается в `frontend/src/api/config.ts`).

---

## Тестовые учетные записи (М12)

Создаются автоматически при первом запуске, только если в `.env` задано `DEMO_MODE=true`. Общий пароль для демонстрационных аккаунтов: **`Sirius2026!`**

Также можно зарегистрировать нового автора прямо на вкладке **«Регистрация автора»** на экране входа (обязательно полное ФИО).

| Роль | Логин | ФИО | Примечание |
|---|---|---|---|
| Автор (обучающийся) | `author1@sirius.ru` | Соколов Иван Петрович | Маршрут А / Б, науч. рук. Петров П.П. |
| Автор | `author2@sirius.ru` | Морозова Анна Сергеевна | Проверка изоляции заявок |
| Секретарь КВЭК | `secretary@sirius.ru` | Евсеева Елена Викторовна | Прием, направление, маршрутизация, заключения, архив |
| Председатель КВЭК | `chair@sirius.ru` | Денисенко Наталья Дмитриевна | Утверждение итогового заключения |
| Эксперт (Маршрут А) | `expert_rob@sirius.ru` | Ненашев Анатолий Сергеевич | Конфликт интересов в заявке М20 |
| Эксперт (Замещающий А) | `expert_ryabikova@sirius.ru` | Рябикова Татьяна Владимировна | Замещает Ненашева А.С. |
| Эксперт (В отпуске) | `expert_vac@sirius.ru` | Сазонов Алексей Эдуардович | Статус `vacation` |
| Эксперт (Замещающий А, Б) | `expert_karabelskiy@sirius.ru` | Карабельский Александр Владимирович | Замещает Сазонова А.Э. |
| Эксперт (Маршрут Б) | `expert_koroleva@sirius.ru` | Королёва Анастасия Павловна | Основной состав Б |
| Эксперт (Замещающий Б) | `expert_sinyukhin@sirius.ru` | Синюхин Андрей Борисович | Замещает Королёву А.П. |
| Администратор | `admin@sirius.ru` | Администратор Системы | Без доступа к текстам материалов |

---

## Переменные окружения

Описываются в `.env` (шаблон — [.env.example](.env.example)):

| Переменная | Назначение | Пример / по умолчанию |
|---|---|---|
| `POSTGRES_DB` | Имя базы данных PostgreSQL | `ekspertiza` |
| `POSTGRES_USER` | Административный пользователь БД (миграции) | `ekspertiza` |
| `POSTGRES_PASSWORD` | Пароль административного пользователя БД | задать свой |
| `POSTGRES_APP_USER` | Прикладной пользователь БД с минимальными правами | `ekspertiza_app` |
| `POSTGRES_APP_PASSWORD` | Пароль прикладного пользователя БД | задать свой |
| `SECRET_KEY` | Секрет для подписи JWT-сессий (мин. 32 символа) | случайная hex-строка (64 символа) |
| `DEMO_MODE` | Включение демо-аккаунтов М12 (`true` / `false`) | `false` |
| `COOKIE_SECURE` | Флаг `Secure` для cookie (`true` для HTTPS, `false` для HTTP) | `true` |
| `CORS_ORIGINS` | Разрешённые источники CORS (через запятую) | `http://localhost:3000,http://127.0.0.1:3000` |

Дополнительно в `backend` поддерживаются `DATABASE_URL`, `DATABASE_MIGRATION_URL`, `UPLOAD_DIR`, `SEED_DATA_DIR`, `MAX_UPLOAD_MB` (по умолчанию `15`), `SESSION_TTL_HOURS` (по умолчанию `4`), `BOOTSTRAP_ADMIN_LOGIN` и `BOOTSTRAP_ADMIN_PASSWORD` (для создания первичного администратора при `DEMO_MODE=false`).

---

## Структура проекта

```text
expertise-app/
├── backend/
│   ├── app/
│   │   ├── api/            # auth.py, applications.py, admin.py
│   │   ├── core/           # config.py, database.py, security.py, seed.py
│   │   ├── models/         # SQLAlchemy-модели
│   │   ├── services/       # routing.py, docs_gen.py, files.py
│   │   └── main.py         # точка входа FastAPI
│   ├── db/init-roles.sh    # инициализация роли БД с минимальными правами
│   ├── tests/test_e2e.py   # 11 сквозных E2E и ИБ автотестов
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── api/            # config.ts, client.ts, applications.ts
│   │   ├── assets/         # логотип Университета «Сириус»
│   │   ├── components/     # ApplicationWizard, ApplicationDetailModal, ConfirmDialog, ExpertStatusesBar, ProtectedDocumentViewer, SiriusLogo, StatusBadge
│   │   ├── pages/          # LoginPage, ProfilePage, ProtectedPreviewPage, Author/Secretary/Expert/Admin Dashboard
│   │   ├── types/          # domain.ts
│   │   ├── App.tsx
│   │   └── App.css
│   ├── nginx.conf          # reverse proxy /api -> backend:8000 (HTTP + CSP)
│   ├── nginx.tls.conf      # reverse proxy с TLS 1.2/1.3 и HSTS
│   ├── Dockerfile
│   ├── package.json
│   └── package-lock.json
├── docs/
│   ├── api-contract.md     # описание всех REST-эндпоинтов
│   ├── test-cases/         # qa_checklist.md
│   └── test-data/          # синтетические фикстуры М12 (JSON, DOCX, PDF)
├── docker-compose.yml
├── docker-compose.tls.yml
├── .env.example
└── README.md
```

---

## Информационная безопасность и 152-ФЗ

- **Пароли, сессии и отзыв токенов:** хранение паролей в виде `PBKDF2-HMAC-SHA256` (260 000 итераций, уникальная соль); JWT-cookie `sirius_session` (`HttpOnly`, `SameSite=Lax`, `Secure`, TTL 4 часа) с серверным отзывом через `token_version` при выходе, смене пароля, блокировке или смене роли; проверка `X-CSRF-Token` (`Double Submit Cookie`) для всех изменяющих запросов.
- **Разграничение прав (RBAC) и анти-конфликт:** серверная проверка ролей, владения и конечного автомата статусов; жёсткий запрет самоэкспертизы (автор, соавторы, редакторы); кворум учитывает только актуальный состав комиссии; администратор получает `403` при доступе к заявкам и файлам и защищён от самоблокировки/самоудаления. Скачивание исходных материалов экспертом заблокировано (`403`), доступен только защищённый просмотр с водяным знаком.
- **Проверка файлов:** потоковое чтение с лимитом 15 МБ (`413` при превышении), белый список расширений (`.pdf`, `.docx`, `.doc`, `.txt`), проверка magic bytes, защита от zip-bomb в DOCX, лимит страниц/символов в PDF и хранение под UUID-именами.
- **БД и аудит:** прикладной сервис работает под ролью PostgreSQL `ekspertiza_app` с правами `SELECT, INSERT` (без `UPDATE`/`DELETE`) на `audit_logs`; журнал действий сериализуется в транзакции с SHA-256 хеш-цепочкой (`prev_hash` → `entry_hash`) и белым списком полей `details`.
- **Сеть и заголовки:** строгий `Content-Security-Policy` (`script-src 'self'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Permissions-Policy`, `Cache-Control: no-store` на выгрузках и скачивании, дифференцированный rate limiting, защита CSV-экспорта от формульных инъекций, внутренняя сеть Docker для `backend` и готовый TLS-оверлей `docker-compose.tls.yml`.

---

## Проверка и автотесты

```bash
# Сквозные E2E-тесты бэкенда внутри контейнера (11/11)
docker compose exec -T backend python -m pytest -v

# Проверка типов и production-сборка фронтенда
cd frontend
npm run typecheck
npm run build
npm audit --omit=dev
```

Подробное описание эндпоинтов: [docs/api-contract.md](docs/api-contract.md).
Чек-лист QA: [docs/test-cases/qa_checklist.md](docs/test-cases/qa_checklist.md).
