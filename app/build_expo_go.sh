#!/usr/bin/env bash
# Сборка JS-пакета для Expo Go (iPhone и Android) в папку expo/ — её раздаёт шлюз по протоколу expo-updates.
# Expo Go с мая 2026 открывает самостоятельно размещённые проекты только с обычным JS (без байткода Hermes).
# GATEWAY_URL — адрес стенда, к которому обращается приложение.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${MOBILE_DIR:-$ROOT/mydoc-mobile}"
[ -f "$WORK/package.json" ] || MOBILE_DIR="$WORK" bash "$ROOT/app/prepare_mobile.sh"
cd "$WORK"
rm -rf "$ROOT/expo"
EXPO_PUBLIC_GATEWAY_URL="${GATEWAY_URL:-https://mydoc-demo.onrender.com}" \
  npx expo export --platform ios --platform android --no-bytecode --output-dir "$ROOT/expo"
npx expo config --json --type public > "$ROOT/expo/expoConfig.json"
echo "Готово: пакет для Expo Go в папке expo/"
