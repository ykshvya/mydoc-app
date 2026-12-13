# Общие проверки для .command-скриптов на macOS
cd "$(dirname "$0")" || exit 1
ROOT="$(pwd)"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

pause_exit() { echo; read -r -n1 -p "Нажмите любую клавишу, чтобы закрыть окно..."; exit "${1:-1}"; }

need_python() {
  if ! python3 -c 'import sys; sys.exit(sys.version_info < (3, 9))' >/dev/null 2>&1; then
    echo "Нужен Python 3.9 или новее."
    echo "  Вариант 1: в Терминале выполните  xcode-select --install"
    echo "  Вариант 2: скачайте установщик с https://www.python.org/downloads/macos/"
    open "https://www.python.org/downloads/macos/" 2>/dev/null
    pause_exit
  fi
}

need_node() {
  if ! command -v npx >/dev/null 2>&1; then
    echo "Нужен Node.js (LTS). Открываю страницу загрузки — установите .pkg и запустите этот файл снова."
    open "https://nodejs.org/en/download" 2>/dev/null
    pause_exit
  fi
}

# Освобождает порт, только если его держит наш python
free_port() {
  for pid in $(lsof -ti "tcp:$1" -sTCP:LISTEN 2>/dev/null); do
    name="$(ps -p "$pid" -o comm= 2>/dev/null)"
    case "$name" in
      *[Pp]ython*) echo "Порт $1 занят старым сервером (PID $pid) — останавливаю"; kill "$pid" 2>/dev/null; sleep 1 ;;
      *) echo "Порт $1 занят программой «$name» (PID $pid). Закройте её и запустите снова."; pause_exit ;;
    esac
  done
}

setup_app() {
  if [ ! -d "$ROOT/mydoc-mobile/node_modules/expo-linear-gradient" ] || [ ! -d "$ROOT/mydoc-mobile/node_modules/react-native-web" ] || [ ! -d "$ROOT/mydoc-mobile/node_modules/react-native-svg" ]; then
    echo "Первый запуск: ставлю приложение (3–5 минут, нужен интернет)..."
    bash "$ROOT/app/setup.sh" || { echo "Установка не удалась — пришлите текст ошибки выше."; pause_exit; }
  fi
  # Свежие исходники из app/ при каждом запуске
  cp -R "$ROOT/app/src" "$ROOT/mydoc-mobile/"
  cp "$ROOT/app/App.tsx" "$ROOT/mydoc-mobile/App.tsx"
  cp "$ROOT/app/eas.json" "$ROOT/mydoc-mobile/eas.json"
}
