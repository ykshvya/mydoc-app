#!/usr/bin/env bash
# Сборка веб-версии приложения из исходников app/ в папку web/ (её раздаёт шлюз).
# Нужен Node.js 20+ и интернет. Запуск: bash app/build_web.sh   (из папки mydoc-app)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${MOBILE_DIR:-$ROOT/mydoc-mobile}"

if [ ! -f "$WORK/package.json" ]; then
  (cd "$(dirname "$WORK")" && npx --yes create-expo-app@latest "$(basename "$WORK")" --template blank-typescript@sdk-58)
fi
cd "$WORK"
npx expo install @react-navigation/native @react-navigation/native-stack @react-navigation/bottom-tabs \
  react-native-screens react-native-safe-area-context expo-secure-store expo-local-authentication \
  expo-screen-capture expo-image-picker expo-crypto expo-web-browser expo-notifications expo-constants \
  expo-status-bar expo-linear-gradient expo-haptics @expo/vector-icons \
  react-dom react-native-web @expo/metro-runtime
rm -rf src && cp -R "$ROOT/app/src" ./src && cp "$ROOT/app/App.tsx" ./App.tsx
cp "$ROOT/app/eas.json" ./eas.json
node "$ROOT/app/patch_app_json.js" app.json
rm -rf "$ROOT/web"
npx expo export --platform web --output-dir "$ROOT/web"
echo "Готово: веб-версия в папке web/"
