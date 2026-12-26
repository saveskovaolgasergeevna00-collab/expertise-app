# «Экспертиза-Сириус»

Веб-система автоматизации внутреннего экспертного контроля материалов к открытому опубликованию для КВЭК АНОО ВО «Университет «Сириус».

## Содержание

* [О проекте](#о-проекте)
* [Архитектура и состав сервисов](#архитектура-и-состав-сервисов)
* [Запуск на Windows](#запуск-на-windows)
* [Запуск на Linux](#запуск-на-linux)
* [Production и TLS-режим](#production-и-tls-режим)
* [Конфигурация окружения](#конфигурация-окружения)
* [Тестовые учётные записи](#тестовые-учётные-записи)
* [Тестирование и работа разработчика](#тестирование-и-работа-разработчика)

---

## О проекте

Система переводит процесс подачи, проверки, распределения и согласования материалов к открытому опубликованию в единый цифровой контур с разграничением прав доступа и автоматизированным контролем ограничений.

### Ключевые возможности

* **Ролевая модель доступа (RBAC):** отдельные рабочие сценарии для автора, секретаря КВЭК, председателя КВЭК, профильных экспертов и администратора ИБ.
* **Контроль ограничений при назначении экспертов:** учёт предметной области (робототехника, биология и др.), статуса отсутствия (отпуск / больничный / командировка), текущей нагрузки и конфликта интересов (автор, соавтор, редактор).
* **Локальный ИИ-контур (опционально):** работа с локальной языковой моделью `qwen2.5:1.5b` через Ollama без передачи проверяемых материалов во внешние облачные сервисы; при отсутствии Ollama автоматически используется офлайн-проверка КВЭК по ключевым маркерам.
* **Безопасность и верификация:** изолированный одноразовый сервис миграций (`db-init`), разделение ролей PostgreSQL (`ekspertiza` / `ekspertiza_app`), неизменяемый журнал аудита с хеш-цепочкой, CSRF-защита, CSP и 14 сквозных автотестов безопасности и бизнес-логики (`pytest`).

### Рекомендуемый маршрут демонстрации (для жюри)

1. Разверните систему с `DEMO_MODE=true` по инструкции для [Windows](#запуск-на-windows) или [Linux](#запуск-на-linux) и откройте `http://localhost:3000`.
2. Используйте учётные записи из раздела [Тестовые учётные записи](#тестовые-учётные-записи), чтобы пройти путь материала по ролям: **Автор → Секретарь КВЭК → Профильный эксперт → Председатель КВЭК**, а также проверить ограничения для экспертов в отпуске (`expert_vac@sirius.ru`) и с конфликтом интересов (`expert_karabelskiy@sirius.ru`).
3. Запустите набор сквозных автотестов:
   ```bash
   docker compose exec -T -e PYTHONPATH=/app backend python -m pytest -v -p no:cacheprovider
   ```
   Ожидаемый результат — `14 passed`.

---

## Архитектура и состав сервисов

Проект оркестрируется через **Docker Compose** и состоит из следующих компонентов:

| Компонент | Назначение | Доступ / Статус |
|---|---|---|
| `db` | PostgreSQL 16 (владелец схемы и ограниченная прикладная роль) | Внутренний сервис (`healthy`, `127.0.0.1:5432`) |
| `db-init` | Одноразовый контейнер миграций схемы, ролей и демо-данных | Завершается с кодом `0` до старта `backend` |
| `backend` | FastAPI, RBAC, генерация PDF/DOCX, аудит, автотесты `pytest` | Внутренний сервис (`healthy`) |
| `frontend` | Multi-stage сборка React/TypeScript (Node 22 → Nginx 1.27) | `http://localhost:3000` (`Up`) |
| `Ollama` *(хост, опционально)* | Локальный инференс модели `qwen2.5:1.5b` | Хост-сервис (`127.0.0.1:11434`) |

### Системные требования

* **Общие:** свободный порт `3000`, доступ в интернет для первичной загрузки образов Docker (и модели `qwen2.5:1.5b` при использовании Ollama).
* **Windows:** Windows 10/11, **Docker Desktop** (с включённым **WSL 2**), **Git**, **Python 3**.
* **Linux:** Ubuntu / Debian / Pop!_OS / Astra (`apt`), Fedora / RHEL (`dnf`), Arch (`pacman`) или openSUSE (`zypper`).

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
git clone https://github.com/saveskovaolgasergeevna00-collab/expertise-app.git expertise-app-local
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

Вставьте эти три строки в `.env` вместо пустых значений и обновите два параметра для локального демо-запуска:

```env
DEMO_MODE=true
COOKIE_SECURE=false
```

Сохраните файл и закройте Блокнот.

> **Опционально (локальный ИИ):** если требуется проверка ИИ-функций с моделью, установите Ollama для Windows, запустите её и загрузите модель командой `ollama pull qwen2.5:1.5b`.

#### Шаг 4. Соберите и запустите контейнеры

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

```powershell
cd "$env:USERPROFILE\Downloads\expertise-app-local"
docker compose up -d
```

---

## Запуск на Linux

### Полная установка с нуля

Скрипт устанавливает недостающие пакеты (Docker, Git, Python 3), клонирует ветку `main`, генерирует криптостойкие секреты в `.env` и поднимает контейнеры (сборка фронтенда выполняется автоматически внутри Docker):

```bash
if command -v apt-get >/dev/null 2>&1; then
  PKGS=""; for p in git curl python3 docker.io; do dpkg -s "$p" >/dev/null 2>&1 || PKGS="$PKGS $p"; done
  docker compose version >/dev/null 2>&1 || PKGS="$PKGS docker-compose-v2"
  [ -n "$PKGS" ] && sudo apt-get update && sudo apt-get install -y $PKGS
elif command -v dnf >/dev/null 2>&1; then sudo dnf install -y git curl python3 docker docker-compose-plugin
elif command -v pacman >/dev/null 2>&1; then sudo pacman -Syu --needed --noconfirm git curl python docker docker-compose
elif command -v zypper >/dev/null 2>&1; then sudo zypper install -y git curl python3 docker docker-compose
fi
sudo systemctl enable --now docker 2>/dev/null || true
[ -d expertise-app ] || git clone https://github.com/saveskovaolgasergeevna00-collab/expertise-app.git
cd expertise-app && git checkout main
[ -f .env ] || python3 -c 'import secrets; from pathlib import Path; s=Path(".env.example").read_text(); s=s.replace("POSTGRES_PASSWORD=","POSTGRES_PASSWORD="+secrets.token_hex(16)).replace("POSTGRES_APP_PASSWORD=","POSTGRES_APP_PASSWORD="+secrets.token_hex(16)).replace("SECRET_KEY=","SECRET_KEY="+secrets.token_hex(32)).replace("DEMO_MODE=false","DEMO_MODE=true").replace("COOKIE_SECURE=true","COOKIE_SECURE=false"); Path(".env").write_text(s)'
sudo docker compose up -d --build && sleep 4 && curl -fsS http://localhost:3000/api/health
```

> **Опционально (локальная модель Ollama):**
> ```bash
> curl -fsSL https://ollama.com/install.sh | sh
> OLLAMA_HOST=127.0.0.1:11434 ollama serve >/tmp/ollama.log 2>&1 &
> ollama pull qwen2.5:1.5b
> ```

### Быстрый запуск Linux после перезагрузки

```bash
cd ~/expertise-app
./deploy.sh
```

---

## Production и TLS-режим

Для боевого развёртывания используйте профиль `docker-compose.tls.yml` (HTTPS, HSTS, редирект HTTP → HTTPS) и безопасные настройки `.env`:

- `DEMO_MODE=false` (отключает демо-аккаунты, демо-каталог и OpenAPI `/docs`);
- `COOKIE_SECURE=true` (обязательно для HTTPS);
- `BOOTSTRAP_ADMIN_LOGIN` / `BOOTSTRAP_ADMIN_PASSWORD` — однократное создание администратора при пустой БД;
- `TRUSTED_PROXIES` — список доверенных прокси-подсетей (по умолчанию `127.0.0.1/32,::1/128,172.16.0.0/12`).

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

Создаются только при `DEMO_MODE=true`. В целях безопасности единый пароль для привилегированных и обычных учётных записей не используется — актуальные учётные данные для входа берутся из конфигурации стенда / вывода инициализации `db-init`.

| Роль в системе | ФИО пользователя | Логин (Email) |
|---|---|---|
| Председатель КВЭК | Денисенко Наталья Дмитриевна | `chair@sirius.ru` |
| Секретарь КВЭК | Евсеева Елена Викторовна | `secretary@sirius.ru` |
| Эксперт (Робототехника) | Ненашев Анатолий Сергеевич | `expert_rob@sirius.ru` |
| Эксперт (ИТ и ИИ) | Рябикова Татьяна Владимировна | `expert_ryabikova@sirius.ru` |
| Эксперт (ИТ и ИИ) | Королёва Анастасия Павловна | `expert_koroleva@sirius.ru` |
| Эксперт (ИТ и ИИ) | Синюхин Андрей Борисович | `expert_sinyukhin@sirius.ru` |
| Эксперт (Отпуск) | Сазонов Алексей Эдуардович | `expert_vac@sirius.ru` |
| Эксперт (Конфликт интересов) | Карабельский Александр Владимирович | `expert_karabelskiy@sirius.ru` |
| Автор (Обучающийся) | Соколов Иван Петрович | `author1@sirius.ru` |
| Автор (Сотрудник) | Морозова Анна Сергеевна | `author2@sirius.ru` |
| Администратор ИБ | Администратор Системы | `admin@sirius.ru` |

---

## Тестирование и работа разработчика

### Автотесты (14/14)

Прогон полного набора сквозных автотестов безопасности и бизнес-логики внутри запущенного контейнера `backend`:

```bash
docker compose exec -T -e PYTHONPATH=/app backend python -m pytest -v -p no:cacheprovider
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

# Полный сброс томов БД и разворачивание чистого состояния
docker compose down -v
docker compose up -d --build
```
