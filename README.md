# «Экспертиза-Сириус» (ветка `dev`)

Веб-система автоматизации внутреннего экспертного контроля материалов к открытому опубликованию для КВЭК **АНОО ВО «Университет «Сириус»**.

---

## 1. Linux: быстрый запуск после перезагрузки (если пакеты уже установлены)

```bash
cd ~/expertise-app
if command -v ollama >/dev/null 2>&1; then
  pgrep -f "ollama serve" >/dev/null || OLLAMA_HOST=0.0.0.0 ollama serve >/tmp/ollama.log 2>&1 &
fi
docker compose up -d --build
sleep 3 && xdg-open "http://localhost:3000" >/dev/null 2>&1 &
```

## 2. Linux: полная установка с нуля (пропускает уже установленные пакеты)

Подходит для **Ubuntu / Debian / Pop!_OS / Astra (`apt`)**, **Fedora / RHEL (`dnf`)**, **Arch (`pacman`)** и **openSUSE (`zypper`)**:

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
command -v ollama >/dev/null 2>&1 || (curl -fsSL https://ollama.com/install.sh | sh)
pgrep -f "ollama serve" >/dev/null || OLLAMA_HOST=0.0.0.0 ollama serve >/tmp/ollama.log 2>&1 &
sleep 2; ollama list 2>/dev/null | grep -q "qwen2.5:1.5b" || ollama pull qwen2.5:1.5b
[ -d expertise-app ] || git clone -b dev --single-branch https://github.com/saveskovaolgasergeevna00-collab/expertise-app.git
cd expertise-app && git checkout dev
[ -f .env ] || python3 -c 'import secrets; from pathlib import Path; s=Path(".env.example").read_text(); s=s.replace("POSTGRES_PASSWORD=","POSTGRES_PASSWORD="+secrets.token_hex(16)).replace("POSTGRES_APP_PASSWORD=","POSTGRES_APP_PASSWORD="+secrets.token_hex(16)).replace("SECRET_KEY=","SECRET_KEY="+secrets.token_hex(32)).replace("DEMO_MODE=false","DEMO_MODE=true").replace("COOKIE_SECURE=true","COOKIE_SECURE=false"); Path(".env").write_text(s)'
(cd frontend && ([ -d node_modules ] || npm install --no-audit --no-fund) && npm run build)
sudo docker compose up -d --build && sleep 3 && xdg-open "http://localhost:3000" >/dev/null 2>&1 &
```

---

## 3. Windows: быстрый запуск после включения ПК (PowerShell)

Откройте **PowerShell** и выполните:

```powershell
cd $HOME\expertise-app
if (-not (docker info 2>$null)) { Start-Process "$Env:ProgramFiles\Docker\Docker\Docker Desktop.exe"; while (-not (docker info 2>$null)) { Start-Sleep 3 } }
if ((Get-Command ollama -ErrorAction SilentlyContinue) -and (-not (Get-Process ollama -ErrorAction SilentlyContinue))) { Start-Process ollama -ArgumentList "serve" -WindowStyle Hidden }
docker compose up -d --build
Start-Sleep 3; Start-Process "http://localhost:3000"
```

## 4. Windows: полная установка с нуля (PowerShell от имени администратора)

Откройте PowerShell от имени администратора (**`Win + R` -> `powershell` -> `Ctrl + Shift + Enter`**) и вставьте:

```powershell
# 1. Установка только недостающих программ (Git, Python, Node.js, Docker Desktop, Ollama)
foreach ($pkg in @("Git.Git","Python.Python.3.12","OpenJS.NodeJS.LTS","Docker.DockerDesktop","Ollama.Ollama")) {
  winget list --id $pkg -e --accept-source-agreements *> $null
  if ($LASTEXITCODE -ne 0) { winget install --id $pkg -e --accept-source-agreements --accept-package-agreements }
}
$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")

# 2. Запуск Docker Desktop и загрузка модели qwen2.5:1.5b в Ollama
if (-not (docker info 2>$null)) { Start-Process "$Env:ProgramFiles\Docker\Docker\Docker Desktop.exe"; while (-not (docker info 2>$null)) { Start-Sleep 3 } }
if (Get-Command ollama -ErrorAction SilentlyContinue) {
  if (-not (Get-Process ollama -ErrorAction SilentlyContinue)) { Start-Process ollama -ArgumentList "serve" -WindowStyle Hidden }
  Start-Sleep 2; if (-not ((ollama list 2>$null) -match "qwen2.5:1.5b")) { ollama pull qwen2.5:1.5b }
}

# 3. Клонирование ветки dev, создание .env (UTF-8 без BOM), сборка и запуск
cd $HOME; if (-not (Test-Path expertise-app)) { git clone -b dev --single-branch https://github.com/saveskovaolgasergeevna00-collab/expertise-app.git }
cd expertise-app; git checkout dev
if (-not (Test-Path .env)) {
  $p1 = -join ((1..16) | ForEach-Object { '{0:x2}' -f (Get-Random -Max 256) })
  $p2 = -join ((1..16) | ForEach-Object { '{0:x2}' -f (Get-Random -Max 256) })
  $sk = -join ((1..32) | ForEach-Object { '{0:x2}' -f (Get-Random -Max 256) })
  $s = (Get-Content .env.example -Raw) -replace 'POSTGRES_PASSWORD=.*',"POSTGRES_PASSWORD=$p1" -replace 'POSTGRES_APP_PASSWORD=.*',"POSTGRES_APP_PASSWORD=$p2" -replace 'SECRET_KEY=.*',"SECRET_KEY=$sk" -replace 'DEMO_MODE=false','DEMO_MODE=true' -replace 'COOKIE_SECURE=true','COOKIE_SECURE=false'
  [System.IO.File]::WriteAllText("$PWD\.env", $s)
}
cd frontend; if (-not (Test-Path node_modules)) { npm install --no-audit --no-fund }; npm run build; cd ..
docker compose up -d --build
Start-Sleep 3; Start-Process "http://localhost:3000"
```

---

## 5. Тестовые учётные записи (общий пароль: `Sirius2026!`)

| Роль в системе | ФИО пользователя | Логин (Email) |
| :--- | :--- | :--- |
| **Председатель КВЭК** | Денисенко Наталья Дмитриевна | `chair@sirius.ru` |
| **Секретарь КВЭК** | Евсеева Елена Викторовна | `secretary@sirius.ru` |
| **Эксперт (Робототехника)** | Ненашев Андрей Сергеевич | `expert_rob@sirius.ru` |
| **Эксперт (Биология)** | Рябикова Татьяна Викторовна | `expert_ryabikova@sirius.ru` |
| **Эксперт (Отпуск / Больничный)** | Сазонов Алексей Эдуардович | `expert_sazonov@sirius.ru` |
| **Эксперт (Конфликт интересов)** | Карабельский Александр Владимирович | `expert_karabelskiy@sirius.ru` |
| **Автор (Обучающийся)** | Соколов Иван Петрович | `author1@sirius.ru` |
| **Администратор ИБ** | Синюхин Андрей Борисович | `admin@sirius.ru` |

## 6. Управление и запуск автотестов (14/14)

```bash
# Прогнать все 14 сквозных автотестов безопасности и бизнес-логики
docker compose exec -T backend python -m pytest -v

# Остановить контейнеры
docker compose down
```
