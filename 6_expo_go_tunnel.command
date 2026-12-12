#!/bin/bash
# Запасной путь для iPhone, как в инструкции организаторов: Expo Go через туннель Expo.
# Приложение работает с облачным стендом, поэтому сервер на этом Mac запускать не нужно,
# но окно должно оставаться открытым, а Mac — включённым и в интернете.
source "$(dirname "$0")/_mac_common.sh"
need_node; setup_app
cd "$ROOT/mydoc-mobile"
printf 'EXPO_PUBLIC_GATEWAY_URL=https://mydoc-demo.onrender.com\n' > .env
[ -d node_modules/@expo/ngrok ] || npm install --no-save @expo/ngrok@^4.1.0
echo "Ссылка exp://…exp.direct и QR-код появятся ниже — их и отправляйте в форму как ссылку для iOS."
npx expo start --tunnel -c
pause_exit 0
