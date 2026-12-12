#!/usr/bin/env bash
# Сборка веб-версии в папку web/ (её раздаёт шлюз). Запуск: bash app/build_web.sh   (из папки mydoc-app)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${MOBILE_DIR:-$ROOT/mydoc-mobile}"
MOBILE_DIR="$WORK" bash "$ROOT/app/prepare_mobile.sh"
cd "$WORK"
rm -rf "$ROOT/web"
npx expo export --platform web --output-dir "$ROOT/web"
echo "Готово: веб-версия в папке web/"
