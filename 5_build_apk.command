#!/bin/bash
# Собрать APK для Android в облаке Expo (бесплатно, очередь бывает 10–90 минут).
# Перед первым запуском впишите адрес стенда в app/eas.json (EXPO_PUBLIC_GATEWAY_URL).
source "$(dirname "$0")/_mac_common.sh"
need_node; setup_app
cd "$ROOT/mydoc-mobile"
npx --yes eas-cli@latest whoami >/dev/null 2>&1 || npx --yes eas-cli@latest login
npx --yes eas-cli@latest init --non-interactive --force 2>/dev/null || npx --yes eas-cli@latest init
npx --yes eas-cli@latest build -p android --profile preview
echo
echo "Ссылка на APK — выше (Build details) и на expo.dev. Вставьте её в Render → Environment → APK_URL."
pause_exit 0
