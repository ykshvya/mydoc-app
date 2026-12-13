#!/usr/bin/env bash
# То же для macOS/Linux:  bash app/setup.sh  (из папки mydoc-app)
set -e
cd "$(dirname "$0")/.."
if [ ! -d mydoc-mobile ]; then
  # SDK 58 — та же версия, что у Expo Go на телефоне
  npx --yes create-expo-app@latest mydoc-mobile --template blank-typescript@sdk-58
fi
cd mydoc-mobile
npx expo install @react-navigation/native @react-navigation/native-stack @react-navigation/bottom-tabs \
  react-native-screens react-native-safe-area-context expo-secure-store expo-local-authentication \
  expo-screen-capture expo-image-picker expo-crypto expo-web-browser expo-notifications expo-constants expo-status-bar expo-linear-gradient expo-haptics @expo/vector-icons react-native-svg \
  react-dom react-native-web @expo/metro-runtime
cp -R ../app/src ./
cp ../app/App.tsx ./App.tsx
cp ../app/eas.json ./eas.json
node ../app/patch_app_json.js app.json
[ -f .env ] || cp ../app/.env.example .env
echo "Готово. Впишите адрес шлюза в mydoc-mobile/.env и запустите: npx expo start"
