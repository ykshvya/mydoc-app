#!/usr/bin/env bash
# Готовит Expo-проект из исходников app/: создаёт (SDK 58), ставит зависимости, копирует код.
# MOBILE_DIR — куда (по умолчанию mydoc-mobile рядом с app/). Нужен Node.js 20+ и интернет.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${MOBILE_DIR:-$ROOT/mydoc-mobile}"
if [ ! -f "$WORK/package.json" ]; then
  mkdir -p "$(dirname "$WORK")"
  (cd "$(dirname "$WORK")" && npx --yes create-expo-app@latest "$(basename "$WORK")" --template blank-typescript@sdk-58)
fi
cd "$WORK"
npx expo install @react-navigation/native @react-navigation/native-stack @react-navigation/bottom-tabs \
  react-native-screens react-native-safe-area-context expo-secure-store expo-local-authentication \
  expo-screen-capture expo-image-picker expo-crypto expo-web-browser expo-notifications expo-constants \
  expo-status-bar expo-linear-gradient expo-haptics @expo/vector-icons react-native-svg \
  react-dom react-native-web @expo/metro-runtime
rm -rf src && cp -R "$ROOT/app/src" ./src && cp "$ROOT/app/App.tsx" ./App.tsx
cp "$ROOT/app/eas.json" ./eas.json
node "$ROOT/app/patch_app_json.js" app.json
echo "Expo-проект готов: $WORK"
