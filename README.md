# «Экспертиза-Сириус» (ветка `dev`)

Веб-система автоматизации внутреннего экспертного контроля материалов к открытому опубликованию для Комиссии по экспортному контролю (КВЭК) **АНОО ВО «Университет «Сириус»**.

---

## 1. Установка зависимостей на чистый Linux

Выберите ваш дистрибутив и установите `git`, `curl`, `python3`, `nodejs`/`npm`, `docker` и плагин `docker-compose`.

### Ubuntu / Debian / Pop!_OS / Astra Linux
```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git python3 nodejs npm docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo usermod -aG docker "\$USER"
```
*(Если команда `docker-compose-v2` недоступна в старом репозитории, установите `docker-compose-plugin` или `docker-compose`).*

### Fedora / RHEL / Rocky Linux / AlmaLinux
```bash
sudo dnf install -y git curl python3 nodejs npm docker docker-compose-plugin
sudo systemctl enable --now docker
sudo usermod -aG docker "\$USER"
```

### Arch Linux / Manjaro
```bash
sudo pacman -Syu --needed git curl python nodejs npm docker docker-compose
sudo systemctl enable --now docker
sudo usermod -aG docker "\$USER"
```

### openSUSE (Leap / Tumbleweed)
```bash
sudo zypper install -y git curl python3 nodejs npm docker docker-compose
sudo systemctl enable --now docker
sudo usermod -aG docker "\$USER"
```

> **Важно:** после выполнения `sudo usermod -aG docker "$USER"` перезайдите в систему (или выполните `newgrp docker`), чтобы запускать Docker без `sudo`.

---

## 2. Установка локальной нейросети Ollama (опционально для ИИ-чата КВЭК)

Система полностью автономна и соответствует **152-ФЗ**: нейросеть работает локально без отправки данных во внешние облака. Если Ollama не установлена или не запущена, система автоматически переключится на встроенный офлайн-анализатор по правилам КВЭК.

```bash
# Установка Ollama (единый скрипт для всех дистрибутивов Linux)
curl -fsSL https://ollama.com | sh

# Запуск сервера Ollama с доступом из Docker-контейнера и загрузка лёгкой модели (1.5B)
OLLAMA_HOST=0.0.0.0 ollama serve >/tmp/ollama.log 2>&1 &
sleep 3
ollama pull qwen2.5:1.5b
```

---

## 3. Клонирование ветки `dev`, сборка и запуск системы

### Вариант А — автоматический запуск одной командой (`./deploy.sh`)
```bash
git clone -b dev --single-branch https://github.com
cd expertise-app
(cd frontend && npm install --no-audit --no-fund && npm run build)
./deploy.sh
```

Скрипт `./deploy.sh` сам выполнит:
1. Генерацию `.env` с криптостойкими случайными паролями БД и ключом сессий (`SECRET_KEY`).
2. Фоновый запуск `ollama serve` (если Ollama установлена).
3. Сборку образов `db-init`, `backend`, `frontend` и запуск изолированных контейнеров (`no-new-privileges: true`).
4. Проверку готовности по адресу **`http://localhost:3000`**.

### Вариант Б — пошаговая сборка вручную
```bash
git clone -b dev --single-branch https://github.com
cd expertise-app

# 1. Создание .env с надёжными случайными ключами и паролями
python3 -c 'import secrets; from pathlib import Path; s=Path(".env.example").read_text(); s=s.replace("POSTGRES_PASSWORD=","POSTGRES_PASSWORD="+secrets.token_hex(16)).replace("POSTGRES_APP_PASSWORD=","POSTGRES_APP_PASSWORD="+secrets.token_hex(16)).replace("SECRET_KEY=","SECRET_KEY="+secrets.token_hex(32)).replace("DEMO_MODE=false","DEMO_MODE=true").replace("COOKIE_SECURE=true","COOKIE_SECURE=false"); Path(".env").write_text(s)'

# 2. Установка зависимостей и сборка фронтенда
(cd frontend && npm install --no-audit --no-fund && npm run typecheck && npm run build)

# 3. Сборка и запуск всех Docker-контейнеров
docker compose up -d --build
```

---

## 4. Управление контейнерами и запуск автотестов

* **Открыть сайт в браузере:** `http://localhost:3000`
* **Запустить все 14 сквозных автотестов безопасности и бизнес-логики:**
  ```bash
  docker compose exec -T backend python -m pytest -v
  ```
* **Посмотреть статус и логи контейнеров:**
  ```bash
  docker compose ps
  docker compose logs -f backend
  ```
* **Остановить проект:**
  ```bash
  docker compose down
  ```
* **Полный сброс базы данных к исходному состоянию:**
  ```bash
  docker compose down -v && ./deploy.sh
  ```

---

## 5. Тестовые учётные записи (пароль ко всем: `Sirius2026!`)

| Роль в системе | ФИО пользователя | Логин (Email) | Возможности |
| :--- | :--- | :--- | :--- |
| **Председатель КВЭК** | Денисенко Наталья Дмитриевна | `chair@sirius.ru` | Утверждение заключений при единогласии 3/3, двухпанельный ИИ-просмотр, подача своих заявок |
| **Секретарь КВЭК** | Евсеева Елена Викторовна | `secretary@sirius.ru` | Приём заявок, автомаршрутизация (А и Б), формирование заключений, подача своих заявок |
| **Эксперт (Робототехника)** | Ненашев Андрей Сергеевич | `expert_rob@sirius.ru` | Оценка по пунктам А–Ж, двухпанельный ИИ-просмотр документа, подача своих заявок |
| **Эксперт (Биология)** | Рябикова Татьяна Викторовна | `expert_ryabikova@sirius.ru` | Оценка по пунктам А–Ж, двухпанельный ИИ-просмотр документа, подача своих заявок |
| **Эксперт (В отпуске)** | Сазонов Алексей Эдуардович | `expert_sazonov@sirius.ru` | Демонстрация автозамещения при отпуске и больничном |
| **Эксперт (Конфликт интересов)** | Карабельский Александр Владимирович | `expert_karabelskiy@sirius.ru` | Демонстрация исключения при совпадении с автором/соавтором |
| **Автор (Обучающийся)** | Соколов Иван Петрович | `author1@sirius.ru` | Подача заявок, контроль срока 15 раб. дней, авторская справка с научным руководителем |
| **Администратор ИБ** | Синюхин Андрей Борисович | `admin@sirius.ru` | Управление пользователями и справочниками, аудит, мягкое удаление (без доступа к текстам заявок и ИИ) |
