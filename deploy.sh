#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -f .env ]; then
  python3 -c 'import secrets; from pathlib import Path; s=Path(".env.example").read_text(); s=s.replace("POSTGRES_PASSWORD=","POSTGRES_PASSWORD="+secrets.token_hex(16)).replace("POSTGRES_APP_PASSWORD=","POSTGRES_APP_PASSWORD="+secrets.token_hex(16)).replace("SECRET_KEY=","SECRET_KEY="+secrets.token_hex(32)).replace("DEMO_MODE=false","DEMO_MODE=true").replace("COOKIE_SECURE=true","COOKIE_SECURE=false"); Path(".env").write_text(s)'
fi
if command -v ollama >/dev/null 2>&1; then
  pgrep -f "ollama serve" >/dev/null || OLLAMA_HOST="${OLLAMA_HOST:-127.0.0.1:11434}" ollama serve >/tmp/ollama.log 2>&1 &
fi
docker compose up -d --build
sleep 4 && curl -fsS http://localhost:3000/api/health && echo " -> ГОТОВО: http://localhost:3000"
