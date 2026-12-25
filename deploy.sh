#!/usr/bin/env bash
set -e

echo "=== Подготовка и запуск «Экспертиза-Сириус» (Low-RAM VPS Ready) ==="

# 1. Если на дешевом сервере нет swap — создаем 2 ГБ, чтобы сервер не упал по памяти
if [ "$(swapon --show | wc -l)" -eq 0 ] && [ "$(id -u)" -eq 0 ]; then
  fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo "[OK] Создан swap-файл 2 ГБ"
fi

# 2. Генерируем .env с уникальными секретами, если его еще нет
if [ ! -f .env ]; then
  cp .env.example .env
  DB_PASS=$(python3 -c 'import secrets; print(secrets.token_hex(12))')
  SEC_KEY=$(python3 -c 'import secrets; print(secrets.token_hex(32))')
  sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=${DB_PASS}/" .env 2>/dev/null || echo "POSTGRES_PASSWORD=${DB_PASS}" >> .env
  sed -i "s/^SECRET_KEY=.*/SECRET_KEY=${SEC_KEY}/" .env 2>/dev/null || echo "SECRET_KEY=${SEC_KEY}" >> .env
  echo "[OK] Сгенерирован защищённый файл .env"
fi

# 3. Запускаем контейнеры с лимитами памяти
docker compose up -d --build
docker compose ps
echo "=== Готово! Сайт доступен на порту 3000 ==="
