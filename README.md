# «Экспертиза-Сириус» (ветка `dev`)

Веб-система автоматизации внутреннего экспертного контроля материалов к открытому опубликованию для КВЭК **АНОО ВО «Университет «Сириус»**.

---

## 1. Запуск после включения ноутбука (если пакеты уже установлены)

Вставьте этот блок целиком в терминал — контейнеры и локальная нейросеть поднимутся, и сайт откроется в браузере:

```bash
cd ~/expertise-app
if command -v ollama >/dev/null 2>&1; then
  pgrep -f "ollama serve" >/dev/null || OLLAMA_HOST=0.0.0.0 ollama serve >/tmp/ollama.log 2>&1 &
fi
docker compose up -d --build
sleep 3 && xdg-open "http://localhost:3000" >/dev/null 2>&1 &
```

---

## 2. Полная установка с нуля на любой Linux (без повторного скачивания уже установленных пакетов)

Единый код для **Ubuntu / Debian / Pop!_OS / Astra Linux (`apt`)**, **Fedora / RHEL (`dnf`)**, **Arch / Manjaro (`pacman`)** и **openSUSE (`zypper`)**. Скрипт проверяет, какие пакеты уже установлены, и ставит только недостающее:

```bash
# 1. Установка только недостающих системных пакетов
if command -v apt-get >/dev/null 2>&1; then
  PKGS=""
  for p in git curl python3 nodejs npm docker.io; do dpkg -s "$p" >/dev/null 2>&1 || PKGS="$PKGS $p"; done
  docker compose version >/dev/null 2>&1 || PKGS="$PKGS docker-compose-v2"
  [ -n "$PKGS" ] && sudo apt-get update && sudo apt-get install -y $PKGS
elif command -v dnf >/dev/null 2>&1; then
  sudo dnf install -y git curl python3 nodejs npm docker docker-compose-plugin
elif command -v pacman >/dev/null 2>&1; then
  sudo pacman -Syu --needed --noconfirm git curl python nodejs npm docker docker-compose
elif command -v zypper >/dev/null 2>&1; then
  sudo zypper install -y git curl python3 nodejs npm docker docker-compose
fi
sudo systemctl enable --now docker 2>/dev/null || true

# 2. Установка локальной нейросети Ollama и модели qwen2.5:1.5b (если ещё не установлены)
command -v ollama >/dev/null 2>&1 || (curl -fsSL https://ollama.cominstall.sh | sh)
pgrep -f "ollama serve" >/dev/null || OLLAMA_HOST=0.0.0.0 ollama serve >/tmp/ollama.log 2>&1 &
sleep 2
ollama list 2>/dev/null | grep -q "qwen2.5:1.5b" || ollama pull qwen2.5:1.5b

# 3. Клонирование ветки dev, настройка .env, сборка и запуск
if [ ! -d expertise-app ]; then
  git clone -b dev --single-branch https://https://github.comolgasergeevna00-collab/expertise-app.git
fi
cd expertise-app && git checkout dev
if [ ! -f .env ]; then
  python3 -c 'import secrets; from pathlib import Path; s=Path(".env.example").read_text(); s=s.replace("POSTGRES_PASSWORD=","POSTGRES_PASSWORD="+secrets.token_hex(16)).replace("POSTGRES_APP_PASSWORD=","POSTGRES_APP_PASSWORD="+secrets.token_hex(16)).replace("SECRET_KEY=","SECRET_KEY="+secrets.token_hex(32)).replace("DEMO_MODE=false","DEMO_MODE=true").replace("COOKIE_SECURE=true","COOKIE_SECURE=false"); Path(".env").write_text(s)'
fi
(cd frontend && ([ -d node_modules ] || npm install --no-audit --no-fund) && npm run build)
sudo docker compose up -d --build
sleep 3 && xdg-open "http://localhost:3000" >/dev/null 2>&1 &
```

---

## 3. Тестовые учётные записи (общий пароль: `Sirius2026!`)

| Роль | ФИО | Логин |
| :--- | :--- | :--- |
| **Председатель КВЭК** | Денисенко Наталья Дмитриевна | `chair@sirius.ru` |
| **Секретарь КВЭК** | Евсеева Елена Викторовна | `secretary@sirius.ru` |
| **Эксперт (Робототехника)** | Ненашев Андрей Сергеевич | `expert_rob@sirius.ru` |
| **Эксперт (Биология)** | Рябикова Татьяна Викторовна | `expert_ryabikova@sirius.ru` |
| **Эксперт (Отпуск / Больничный)** | Сазонов Алексей Эдуардович | `expert_sazonov@sirius.ru` |
| **Эксперт (Конфликт интересов)** | Карабельский Александр Владимирович | `expert_karabelskiy@sirius.ru` |
| **Автор (Обучающийся)** | Соколов Иван Петрович | `author1@sirius.ru` |
| **Администратор ИБ** | Синюхин Андрей Борисович | `admin@sirius.ru` |

## 4. Запуск автотестов и управление

- **Прогнать все 14 автотестов ИБ и бизнес-логики:** `docker compose exec -T backend python -m pytest -v`
- **Остановить систему:** `docker compose down`

---

## 5. Запуск и установка на Windows (PowerShell)

### А. Быстрый запуск после включения ПК (если пакеты уже установлены)
```powershell
cd $HOME\expertise-app
if (-not (docker info 2>$null)) { Start-Process "$Env:ProgramFiles\Docker\Docker\Docker Desktop.exe"; while (-not (docker info 2>$null)) { Start-Sleep 3 } }
if ((Get-Command ollama -ErrorAction SilentlyContinue) -and (-not (Get-Process ollama -ErrorAction SilentlyContinue))) { Start-Process ollama -ArgumentList "serve" -WindowStyle Hidden }
docker compose up -d --build
Start-Sleep 3; Start-Process "http://localhost:3000"
```

### Б. Полная установка с нуля на Windows (через `gh`, пропускает уже установленное)
```powershell
# 1. Установка недостающих пакетов (Git, GitHub CLI, Python, Node.js, Docker, Ollama)
foreach ($pkg in @("Git.Git","GitHub.cli","Python.Python.3.12","OpenJS.NodeJS.LTS","Docker.DockerDesktop","Ollama.Ollama")) {
  winget list --id $pkg -e *> $null; if ($LASTEXITCODE -ne 0) { winget install --id $pkg -e --accept-source-agreements --accept-package-agreements }
}
$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")

# 2. Авторизация в GitHub CLI и запуск Docker Desktop
gh auth status *> $null; if ($LASTEXITCODE -ne 0) { gh auth login }
if (-not (docker info 2>$null)) { Start-Process "$Env:ProgramFiles\Docker\Docker\Docker Desktop.exe"; while (-not (docker info 2>$null)) { Start-Sleep 3 } }

# 3. Установка модели qwen2.5:1.5b в Ollama (если ещё не скачана)
if (-not (Get-Process ollama -ErrorAction SilentlyContinue)) { Start-Process ollama -ArgumentList "serve" -WindowStyle Hidden }
Start-Sleep 2; if (-not ((ollama list 2>$null) -match "qwen2.5:1.5b")) { ollama pull qwen2.5:1.5b }

# 4. Клонирование ветки dev, настройка .env, сборка и запуск
cd $HOME; if (-not (Test-Path expertise-app)) { gh repo clone saveskovaolgasergeevna00-collab/expertise-app -- -b dev --single-branch }
cd expertise-app; git checkout dev
if (-not (Test-Path .env)) {
  $p1 = -join ((1..16) | ForEach-Object { '{0:x2}' -f (Get-Random -Max 256) })
  $p2 = -join ((1..16) | ForEach-Object { '{0:x2}' -f (Get-Random -Max 256) })
  $sk = -join ((1..32) | ForEach-Object { '{0:x2}' -f (Get-Random -Max 256) })
  $s = (Get-Content .env.example -Raw) -replace 'POSTGRES_PASSWORD=.*',"POSTGRES_PASSWORD=$p1" -replace 'POSTGRES_APP_PASSWORD=.*',"POSTGRES_APP_PASSWORD=$p2" -replace 'SECRET_KEY=.*',"SECRET_KEY=$sk" -replace 'DEMO_MODE=false','DEMO_MODE=true' -replace 'COOKIE_SECURE=true','COOKIE_SECURE=false'
  Set-Content .env $s -Encoding UTF8
}
cd frontend; if (-not (Test-Path node_modules)) { npm install --no-audit --no-fund }; npm run build; cd ..
docker compose up -d --build
Start-Sleep 3; Start-Process "http://localhost:3000"
```
