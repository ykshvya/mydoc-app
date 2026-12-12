#!/bin/bash
# MyDoc Mobile — запуск на Mac одним двойным кликом: сервер + приложение.
source "$(dirname "$0")/_mac_common.sh"
need_python; need_node; setup_app
free_port 8080; free_port 8090

echo "Запускаю сервер (лог: server.log)..."
python3 start_demo.py > server.log 2>&1 &
SERVER_PID=$!
trap 'kill $SERVER_PID 2>/dev/null; echo; echo "Сервер остановлен."' EXIT

for i in $(seq 1 30); do
  curl -sf http://127.0.0.1:8080/v1/health >/dev/null 2>&1 && break
  if ! kill -0 $SERVER_PID 2>/dev/null; then echo "Сервер не запустился:"; cat server.log; pause_exit; fi
  sleep 1
done
grep -E "Адрес для приложения|Эмулятор" server.log
echo "  Панель МИС (журнал, WhatsApp, аудит): http://127.0.0.1:8080/admin"
echo "  Если macOS спросит «Разрешить входящие подключения для python» — нажмите «Разрешить»."
echo
echo "Запускаю приложение. Отсканируйте QR камерой iPhone (откроется Expo Go)."
echo "Остановить всё: Ctrl+C или закрыть окно."
echo
cd "$ROOT/mydoc-mobile" && npx expo start -c
