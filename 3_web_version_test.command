#!/bin/bash
# Собрать веб-версию и открыть демо-стенд в браузере на этом Mac — так же, как его увидит жюри.
source "$(dirname "$0")/_mac_common.sh"
need_python; need_node; setup_app
free_port 8080; free_port 8090
echo "Собираю веб-версию (1–3 минуты)..."
bash "$ROOT/app/build_web.sh" || { echo "Сборка не удалась — пришлите текст ошибки выше."; pause_exit; }
( sleep 3; open "http://localhost:8080/jury" ) &
DEMO_MODE=1 WEB_DIR="$ROOT/web" python3 start_demo.py
pause_exit 0
