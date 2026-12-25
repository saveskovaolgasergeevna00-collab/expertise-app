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
- Свободные порты: **`3000`** (веб-интерфейс) и **`8000`** (REST API)

### Вариант 2: Без Docker (локальная разработка)
- Git
- Python **3.12** (на Python 3.14 см. примечание в разделе локальной установки)
- Node.js **20+** (проверено на **v22**) и `npm`

---

## Установка с нуля и быстрый запуск (если ещё не установлены Docker / Git / Node.js)

Ниже приведены готовые команды для чистой системы. Если **Git**, **Node.js** и **Docker** у вас уже установлены — сразу переходите к **Шагу 2** для вашей ОС.

---

### 1. Windows (PowerShell)

**Шаг 1. Установка программ с нуля** (выполните в **PowerShell от имени Администратора**):
```powershell
winget install --id Git.Git -e --source winget; winget install --id OpenJS.NodeJS.LTS -e --source winget; winget install --id Docker.DockerDesktop -e --source winget
```
> **Важно:** после установки **перезагрузите компьютер**, запустите **Docker Desktop** и дождитесь зелёного статуса `Engine running` в левом нижнем углу.

**Шаг 2. Скачивание, сборка и запуск** (в обычном **PowerShell**):
```powershell
git clone -b dev --single-branch https://github.com/saveskovaolgasergeevna00-collab/expertise-app.git

cd expertise-app
Copy-Item .env.example .env
cd frontend; npm install --no-audit --no-fund; npm run build; cd ..
docker compose up -d --build
Start-Process "http://localhost:3000"
```

---

### 2. Ubuntu / Debian / Pop!_OS / Linux Mint

**Шаг 1. Установка программ с нуля** (если не установлены):
```bash
sudo apt update && sudo apt install -y git curl nodejs npm docker.io docker-compose-v2
sudo systemctl enable --now docker
```

**Шаг 2. Скачивание, сборка и запуск:**
```bash
git clone -b dev --single-branch https://github.com/saveskovaolgasergeevna00-collab/expertise-app.git

cd expertise-app
cp .env.example .env
(cd frontend && npm install --no-audit --no-fund && npm run build)
sudo docker compose up -d --build
xdg-open "http://localhost:3000" >/dev/null 2>&1 &
```

---

### 3. Fedora / RHEL / CentOS

**Шаг 1. Установка программ с нуля** (если не установлены):
```bash
sudo dnf install -y git nodejs npm docker docker-compose
sudo systemctl enable --now docker
```

**Шаг 2. Скачивание, сборка и запуск:**
```bash
git clone -b dev --single-branch https://github.com/saveskovaolgasergeevna00-collab/expertise-app.git

cd expertise-app
cp .env.example .env
(cd frontend && npm install --no-audit --no-fund && npm run build)
sudo docker compose up -d --build
xdg-open "http://localhost:3000" >/dev/null 2>&1 &
```

---

### 4. Arch Linux / Manjaro / EndeavourOS

**Шаг 1. Установка программ с нуля** (если не установлены):
```bash
sudo pacman -Syu --noconfirm git nodejs npm docker docker-compose
sudo systemctl enable --now docker
```

**Шаг 2. Скачивание, сборка и запуск:**
```bash
git clone -b dev --single-branch https://github.com/saveskovaolgasergeevna00-collab/expertise-app.git

cd expertise-app
cp .env.example .env
(cd frontend && npm install --no-audit --no-fund && npm run build)
sudo docker compose up -d --build
xdg-open "http://localhost:3000" >/dev/null 2>&1 &
```

---

### 5. macOS (Терминал)

**Шаг 1. Установка программ с нуля** (через Homebrew, если не установлены):
```bash
brew install git node && brew install --cask docker
```
> Откройте **Docker Desktop** из папки «Программы» и дождитесь запуска движка.

**Шаг 2. Скачивание, сборка и запуск:**
```bash
git clone -b dev --single-branch https://github.com/saveskovaolgasergeevna00-collab/expertise-app.git

cd expertise-app
cp .env.example .env
(cd frontend && npm install --no-audit --no-fund && npm run build)
docker compose up -d --build
open "http://localhost:3000"
```

---

> **Подсказка:** если браузер открылся на пару секунд раньше, чем запустились контейнеры, просто нажмите **`F5`** (`Ctrl + R`) на странице `http://localhost:3000`.

---

## Полная установка и запуск через Docker Compose

### 1. Клонирование репозитория

```bash
git clone -b dev --single-branch https://github.com/saveskovaolgasergeevna00-collab/expertise-app.git
/saveskovaolgasergeevna00-collab/expertise-app.git
cd expertise-app
```

Если нужный код находится в ветке `feat/mvp-complete`, переключитесь на неё:

```bash
git checkout dev
```

### 2. Настройка переменных окружения

Скопируйте шаблон `.env.example` в `.env`:

```bash
cp .env.example .env
```

*(В Windows PowerShell: `Copy-Item .env.example .env`)*

Сгенерируйте случайные значения для `POSTGRES_PASSWORD` и `SECRET_KEY` и пропишите их в `.env` (например, через Python):

```bash
python3 -c 'import secrets; print("POSTGRES_PASSWORD=" + secrets.token_hex(12)); print("SECRET_KEY=" + secrets.token_hex(32))'
```

### 3. Сборка и запуск всех сервисов

```bash
docker compose up -d --build
```

*(На Linux, если пользователь ещё не перезашёл после добавления в группу `docker`, используйте `sudo docker compose up -d --build`.)*

### 4. Проверка готовности

Дождитесь, пока `db` и `backend` перейдут в статус `healthy`:

```bash
docker compose ps
curl http://localhost:8000/health
curl http://localhost:3000/api/health
```

Ожидаемый ответ на оба запроса:

```json
{"status":"ok","db":"ok"}
```

### 5. Открытие в браузере

- **Веб-приложение:** `http://localhost:3000`
- **Swagger / OpenAPI документация API:** `http://localhost:8000/docs`
- **ReDoc:** `http://localhost:8000/redoc`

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

Общий пароль для всех демонстрационных аккаунтов: **`Sirius2026!`**

Также можно зарегистрировать нового автора прямо на вкладке **«Регистрация автора»** на экране входа.

| Роль | Логин | ФИО | Примечание |
|---|---|---|---|
| Автор (обучающийся) | `author1@sirius.ru` | Соколов Иван Петрович | Маршрут А / Б, науч. рук. Петров П.П. |
| Автор | `author2@sirius.ru` | Морозова Анна Сергеевна | Проверка изоляции заявок |
| Секретарь КВЭК | `secretary@sirius.ru` | Евсеева Елена Викторовна | Прием, направление, маршрутизация, заключения, архив |
| Председатель КВЭК | `chair@sirius.ru` | Денисенко Наталья Дмитриевна | Утверждение итогового заключения |
| Эксперт (Маршрут А) | `expert_rob@sirius.ru` | Ненашев Андрей Сергеевич | Конфликт интересов в заявке М20 |
| Эксперт (Замещающий А) | `expert_ryabikova@sirius.ru` | Рябикова Татьяна Викторовна | Замещает Ненашева А.С. |
| Эксперт (В отпуске) | `expert_vac@sirius.ru` | Сазонов Алексей Эдуардович | Статус `vacation` |
| Эксперт (Замещающий А, Б) | `expert_karabelskiy@sirius.ru` | Карабельский Александр Владимирович | Замещает Сазонова А.Э. |
| Эксперт (Маршрут Б) | `expert_koroleva@sirius.ru` | Королева Анна Павловна | Основной состав Б |
| Эксперт (Замещающий Б) | `expert_sinyukhin@sirius.ru` | Синюхин Андрей Борисович | Замещает Королеву А.П. |
| Администратор | `admin@sirius.ru` | Администратор Системы | Без доступа к текстам материалов |

---

## Переменные окружения

Описываются в `.env` (шаблон — [.env.example](.env.example)):

| Переменная | Назначение | Пример / по умолчанию |
|---|---|---|
| `POSTGRES_DB` | Имя базы данных PostgreSQL | `ekspertiza` |
| `POSTGRES_USER` | Пользователь PostgreSQL | `ekspertiza` |
| `POSTGRES_PASSWORD` | Пароль пользователя PostgreSQL | задать свой |
| `SECRET_KEY` | Секрет для подписи JWT-сессий | случайная hex-строка (64 символа) |
| `CORS_ORIGINS` | Разрешённые источники CORS (через запятую) | `http://localhost:3000,http://127.0.0.1:3000` |

Дополнительно в `backend` поддерживаются `DATABASE_URL`, `UPLOAD_DIR`, `SEED_DATA_DIR`, `MAX_UPLOAD_MB` (по умолчанию `15`), `SESSION_TTL_HOURS` (по умолчанию `12`), `COOKIE_SECURE` (`true` для продакшена с HTTPS).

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
│   ├── tests/test_e2e.py   # 9 сквозных E2E и ИБ автотестов
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── api/            # config.ts, client.ts, applications.ts
│   │   ├── assets/         # логотип Университета «Сириус»
│   │   ├── components/     # ApplicationWizard, ApplicationDetailModal, StatusBadge
│   │   ├── pages/          # LoginPage, ProfilePage, Author/Secretary/Expert/Admin Dashboard
│   │   ├── types/          # domain.ts
│   │   ├── App.tsx
│   │   └── App.css
│   ├── nginx.conf          # reverse proxy /api -> backend:8000
│   ├── Dockerfile
│   ├── package.json
│   └── package-lock.json
├── docs/
│   ├── api-contract.md     # описание всех REST-эндпоинтов
│   ├── test-cases/         # qa_checklist.md
│   └── test-data/          # синтетические фикстуры М12 (JSON, DOCX, PDF)
├── docker-compose.yml
├── .env.example
└── README.md
```

---

## Информационная безопасность и 152-ФЗ

- **Пароли и сессии:** хранение паролей в виде `PBKDF2-HMAC-SHA256` (260 000 итераций, уникальная соль); JWT-cookie `sirius_session` (`HttpOnly`, `SameSite=Lax`) и проверка `X-CSRF-Token` (`Double Submit Cookie`) для всех изменяющих запросов.
- **Разграничение прав (RBAC):** серверная проверка ролей и владения (автор видит только свои заявки, эксперт — только назначенные, администратор получает `403` при доступе к заявкам и файлам и защищён от самоблокировки). Скачивание исходных материалов экспертом заблокировано (`403`), доступен только просмотр в браузере.
- **Проверка файлов:** белый список расширений (`.pdf`, `.docx`, `.doc`, `.txt`), ограничение 15 МБ, проверка magic bytes (`%PDF-`, `PK\x03\x04`), хранение под UUID-именами.
- **Аудит и защита:** неизменяемый журнал действий с SHA-256 хеш-цепочкой (`prev_hash` → `entry_hash`), rate limiting (300 req/min на IP), заголовки `X-Content-Type-Options: nosniff` и `X-Frame-Options: SAMEORIGIN`, защита CSV-экспорта от формульных инъекций.
- **Контейнеры и секреты:** сервисы работают от непривилегированных пользователей (`appuser`, `nginx`); `.env` исключён через `.gitignore`.

---

## Проверка и автотесты

```bash
# Сквозные E2E-тесты бэкенда внутри контейнера (9/9)
docker compose exec -T backend python -m pytest -v

# Проверка типов и production-сборка фронтенда
cd frontend
npm run typecheck
npm run build
npm audit --omit=dev
```

Подробное описание эндпоинтов: [docs/api-contract.md](docs/api-contract.md).
Чек-лист QA: [docs/test-cases/qa_checklist.md](docs/test-cases/qa_checklist.md).


## Локальный ИИ-ассистент КВЭК и соответствие Инструкции / ТЗ

- **Изоляция и безопасность (152-ФЗ):** ИИ-чат доступен **исключительно назначенным экспертам и председателю КВЭК** только по их заявкам (администратор, секретарь и автор получают `403 Forbidden`). Встроена защита от посторонних запросов (оффтоп-фильтр), ограничение длины промпта (`1200` символов), анти-флуд (`6` запросов в минуту) и автоматическая подстройка контекста под доступные CPU/ОЗУ сервера.
- **Автозапуск:** скрипт `./deploy.sh` автоматически запускает фоновую службу `Ollama` (если она установлена на сервере) и задаёт лимиты памяти контейнеров.
- **Учёт всех шагов Инструкции КВЭК (01–06):** проверка строки аффилиации Университета «Сириус» (RU/EN), памятка согласования служебной записки в СЭД «Тесса» при внешней экспертизе (Шаг 05), подача на повторную экспертизу при изменении материалов, режим подачи заявок сотрудниками с автоблокировкой самоэкспертизы и учёт больничных.
