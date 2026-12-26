# «Экспертиза-Сириус» (ветка `dev`)

Веб-система автоматизации внутреннего экспертного контроля материалов к открытому опубликованию для КВЭК АНОО ВО «Университет «Сириус».

## Содержание

* [О проекте](#о-проекте)
* [Архитектура и состав сервисов](#архитектура-и-состав-сервисов)
* [Запуск на Windows](#запуск-на-windows)
* [Запуск на Linux](#запуск-на-linux)
* [Конфигурация окружения](#конфигурация-окружения)
* [Тестовые учётные записи](#тестовые-учётные-записи)
* [Тестирование и работа разработчика](#тестирование-и-работа-разработчика)
* [Диагностика частых проблем](#диагностика-частых-проблем)

---

## О проекте

Система переводит процесс подачи, проверки, распределения и согласования материалов к открытому опубликованию в единый цифровой контур с разграничением прав доступа и автоматизированным контролем ограничений.

### Ключевые возможности

* **Ролевая модель доступа (RBAC):** отдельные рабочие сценарии для автора, секретаря КВЭК, председателя КВЭК, профильных экспертов и администратора ИБ.
* **Контроль ограничений при назначении экспертов:** учёт предметной области (робототехника, биология и др.), статуса отсутствия (отпуск / больничный) и конфликта интересов.
* **Локальный ИИ-контур (опционально):** работа с локальной языковой моделью `qwen2.5:1.5b` через Ollama без передачи проверяемых материалов во внешние облачные сервисы.
* **Безопасность и верификация:** раздельные учётные данные БД для администратора и приложения, настройка защищённых cookie для production-контура и 14 сквозных автотестов безопасности и бизнес-логики (`pytest`).

### Рекомендуемый маршрут демонстрации (для жюри)

1. Разверните систему с `DEMO_MODE=true` по инструкции для [Windows](#запуск-на-windows) или [Linux](#запуск-на-linux) и откройте `http://localhost:3000`.
2. Используйте учётные записи из раздела [Тестовые учётные записи](#тестовые-учётные-записи), чтобы пройти путь материала по ролям: **Автор → Секретарь КВЭК → Профильный эксперт → Председатель КВЭК**, а также проверить ограничения для экспертов в отпуске (`expert_sazonov@sirius.ru`) и с конфликтом интересов (`expert_karabelskiy@sirius.ru`).
3. Запустите набор сквозных автотестов командой `docker compose exec -T backend python -m pytest -v` (ожидаемый результат — `14/14 passed`).

---

## Архитектура и состав сервисов

Проект оркестрируется через **Docker Compose** и состоит из следующих компонентов:

| Компонент | Назначение | Доступ / Статус |
|---|---|---|
| `frontend` | Клиентское веб-приложение (Node.js / npm сборка) | `http://localhost:3000` (`Up`) |
| `backend` | Серверная логика на Python, RBAC, автотесты `pytest` | Внутренний сервис (`healthy`) |
| `db` | Реляционная база данных PostgreSQL | Внутренний сервис (`healthy`) |
| `Ollama` *(хост, опционально)* | Локальный инференс модели `qwen2.5:1.5b` | Хост-сервис (`OLLAMA_HOST=0.0.0.0`) |

### Системные требования

* **Общие:** свободный порт `3000`, доступ в интернет для первичной загрузки образов Docker (и модели `qwen2.5:1.5b` при использовании Ollama).
* **Windows:** Windows 10/11, **Docker Desktop** (с включённым **WSL 2**), **Git**, **Python 3**.
* **Linux:** Ubuntu / Debian / Pop!_OS / Astra (`apt`), Fedora / RHEL (`dnf`), Arch (`pacman`) или openSUSE (`zypper`) — зависимости устанавливаются автоматически скриптом ниже.

---

## Запуск на Windows

### Первая установка и запуск (PowerShell)

#### Шаг 1. Запустите Docker Desktop

Откройте **Docker Desktop** через меню «Пуск» и дождитесь полной загрузки. Проверить готовность можно в PowerShell командой:

```powershell
docker info
```

#### Шаг 2. Скачайте проект

В PowerShell выполните по очереди:

```powershell
cd "$env:USERPROFILE\Downloads"
git clone --branch dev --single-branch [https://github.com/saveskovaolgasergeevna00-collab/expertise-app.git](https://github.com/saveskovaolgasergeevna00-collab/expertise-app.git) expertise-app-local
cd expertise-app-local
```

#### Шаг 3. Настройте `.env`

Создайте и откройте файл настроек (если `.env` уже существует, первую команду пропустите):

```powershell
Copy-Item .env.example .env
notepad .env
```

Сгенерируйте пароли и секретный ключ в PowerShell:

```powershell
python -c "import secrets; print('POSTGRES_PASSWORD=' + secrets.token_hex(16)); print('POSTGRES_APP_PASSWORD=' + secrets.token_hex(16)); print('SECRET_KEY=' + secrets.token_hex(32))"
```

Вставьте эти три строки в `.env` вместо пустых значений и обновите два параметра для локального запуска:

```env
DEMO_MODE=true
COOKIE_SECURE=false
```

Сохраните файл и закройте Блокнот.

> **Опционально (локальный ИИ):** если требуется проверка ИИ-функций, установите Ollama для Windows, запустите её и загрузите модель командой `ollama pull qwen2.5:1.5b`.

#### Шаг 4. Соберите и запустите контейнеры

Первый запуск займёт пару минут:

```powershell
docker compose up -d --build
```

Проверьте статус контейнеров:

```powershell
docker compose ps
```

Контейнеры `db` и `backend` должны быть в статусе `healthy`, а `frontend` — `Up`.

#### Шаг 5. Откройте сайт

Перейдите в браузере по адресу `http://localhost:3000`.

### Повторный запуск Windows после перезагрузки ПК

1. Откройте **Docker Desktop** через меню «Пуск» и дождитесь полной загрузки.
2. В PowerShell выполните:

```powershell
cd "$env:USERPROFILE\Downloads\expertise-app-local"
docker compose up -d
```

3. Откройте `http://localhost:3000`.

---

## Запуск на Linux

### Полная установка с нуля

Скрипт пропускает уже установленные пакеты, настраивает Docker и Ollama, клонирует ветку `dev`, генерирует `.env`, собирает фронтенд и поднимает контейнеры:

```bash
if command -v apt-get >/dev/null 2>&1; then
  PKGS=""; for p in git curl python3 nodejs npm docker.io; do dpkg -s "$p" >/dev/null 2>&1 || PKGS="$PKGS $p"; done
  docker compose version >/dev/null 2>&1 || PKGS="$PKGS docker-compose-v2"
  [ -n "$PKGS" ] && sudo apt-get update && sudo apt-get install -y $PKGS
elif command -v dnf >/dev/null 2>&1; then sudo dnf install -y git curl python3 nodejs npm docker docker-compose-plugin
elif command -v pacman >/dev/null 2>&1; then sudo pacman -Syu --needed --noconfirm git curl python nodejs npm docker docker-compose
elif command -v zypper >/dev/null 2>&1; then sudo zypper install -y git curl python3 nodejs npm docker docker-compose
fi
sudo systemctl enable --now docker 2>/dev/null || true
command -v ollama >/dev/null 2>&1 || (curl -fsSL [https://ollama.com/install.sh](https://ollama.com/install.sh) | sh)
pgrep -f "ollama serve" >/dev/null || OLLAMA_HOST=0.0.0.0 ollama serve >/tmp/ollama.log 2>&1 &
sleep 2; ollama list 2>/dev/null | grep -q "qwen2.5:1.5b" || ollama pull qwen2.5:1.5b
[ -d expertise-app ] || git clone -b dev --single-branch [https://github.com/saveskovaolgasergeevna00-collab/expertise-app.git](https://github.com/saveskovaolgasergeevna00-collab/expertise-app.git)
cd expertise-app && git checkout dev
[ -f .env ] || python3 -c 'import secrets; from pathlib import Path; s=Path(".env.example").read_text(); s=s.replace("POSTGRES_PASSWORD=","POSTGRES_PASSWORD="+secrets.token_hex(16)).replace("POSTGRES_APP_PASSWORD=","POSTGRES_APP_PASSWORD="+secrets.token_hex(16)).replace("SECRET_KEY=","SECRET_KEY="+secrets.token_hex(32)).replace("DEMO_MODE=false","DEMO_MODE=true").replace("COOKIE_SECURE=true","COOKIE_SECURE=false"); Path(".env").write_text(s)'
(cd frontend && ([ -d node_modules ] || npm install --no-audit --no-fund) && npm run build)
sudo docker compose up -d --build && sleep 3 && xdg-open "http://localhost:3000" >/dev/null 2>&1 &
```

### Быстрый запуск Linux после перезагрузки

```bash
cd ~/expertise-app
if command -v ollama >/dev/null 2>&1; then
  pgrep -f "ollama serve" >/dev/null || OLLAMA_HOST=0.0.0.0 ollama serve >/tmp/ollama.log 2>&1 &
fi
docker compose up -d --build
sleep 3 && xdg-open "http://localhost:3000" >/dev/null 2>&1 &
```

---

## Конфигурация окружения

Все настройки задаются в файле `.env` на основе шаблона `.env.example` (файл `.env` не должен коммититься в репозиторий):

| Переменная | Назначение | Локальный демо-запуск | Production |
|---|---|---|---|
| `POSTGRES_PASSWORD` | Пароль администратора PostgreSQL | Случайная hex-строка (32 символа) | Случайная hex-строка |
| `POSTGRES_APP_PASSWORD` | Пароль прикладного пользователя БД | Случайная hex-строка (32 символа) | Случайная hex-строка |
| `SECRET_KEY` | Ключ подписи сессий / токенов | Случайная hex-строка (64 символа) | Случайная hex-строка |
| `DEMO_MODE` | Загрузка тестовых пользователей и демо-данных | `true` | `false` |
| `COOKIE_SECURE` | Передача auth-cookie только по HTTPS | `false` *(для `http://localhost`)* | `true` *(обязательно при HTTPS)* |

---

## Тестовые учётные записи

Доступны при `DEMO_MODE=true`. Общий пароль для всех аккаунтов: **`Sirius2026!`**

| Роль в системе | ФИО пользователя | Логин (Email) |
|---|---|---|
| Председатель КВЭК | Денисенко Наталья Дмитриевна | `chair@sirius.ru` |
| Секретарь КВЭК | Евсеева Елена Викторовна | `secretary@sirius.ru` |
| Эксперт (Робототехника) | Ненашев Андрей Сергеевич | `expert_rob@sirius.ru` |
| Эксперт (Биология) | Рябикова Татьяна Викторовна | `expert_ryabikova@sirius.ru` |
| Эксперт (Отпуск / Больничный) | Сазонов Алексей Эдуардович | `expert_sazonov@sirius.ru` |
| Эксперт (Конфликт интересов) | Карабельский Александр Владимирович | `expert_karabelskiy@sirius.ru` |
| Автор (Обучающийся) | Соколов Иван Петрович | `author1@sirius.ru` |
| Администратор ИБ | Синюхин Андрей Борисович | `admin@sirius.ru` |

---

## Тестирование и работа разработчика

### Автотесты (14/14)

Прогон полного набора сквозных автотестов безопасности и бизнес-логики внутри запущенного контейнера `backend`:

```bash
docker compose exec -T backend python -m pytest -v
```

### Основные команды управления контейнерами

```bash
# Статус всех сервисов
docker compose ps

# Пересборка и запуск после изменений в коде
docker compose up -d --build

# Просмотр логов backend (последние 60 строк)
docker compose logs --tail 60 backend

# Логи всех сервисов в реальном времени
docker compose logs -f

# Остановка контейнеров с сохранением данных в БД
docker compose down

# Полный сброс томов БД и разворачивание чистого демо-состояния
docker compose down -v
docker compose up -d --build
```

### Локальная сборка фронтенда

Если требуется пересобрать фронтенд локально вне контейнера (требуется Node.js LTS):

```bash
cd frontend
npm install --no-audit --no-fund
npm run build
cd ..
```

---

## Диагностика частых проблем

* **Команда `docker info` выдаёт ошибку на Windows:** убедитесь, что Docker Desktop запущен и полностью инициализировался (зелёный индикатор Engine running), а в системе активирован WSL 2.
* **Сайт на `http://localhost:3000` не открывается или падает с ошибкой:** проверьте статус через `docker compose ps` и посмотрите логи `docker compose logs --tail 60 backend`. Убедитесь, что порт `3000` не занят другим процессом.
* **Не сохраняется авторизация на `http://localhost:3000`:** проверьте, что в `.env` установлено `COOKIE_SECURE=false` и после правки контейнеры перезапущены (`docker compose up -d`).
* **После смены паролей в `.env` база не подключается:** PostgreSQL применяет `POSTGRES_PASSWORD` только при первой инициализации тома. Пересоздайте том командой `docker compose down -v && docker compose up -d --build`.
* **Контейнер `backend` не видит локальную Ollama:** убедитесь, что Ollama запущена с биндингом на все интерфейсы (`OLLAMA_HOST=0.0.0.0`) и модель `qwen2.5:1.5b` загружена (`ollama list`).
