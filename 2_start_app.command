#!/bin/bash
# Только приложение (Expo). Сервер запускается отдельно: 1_start_server.command
source "$(dirname "$0")/_mac_common.sh"
need_node; setup_app
cd "$ROOT/mydoc-mobile" && npx expo start -c
pause_exit 0
