#!/bin/bash
# Выложить проект в ваш репозиторий GitHub (лучше приватный). Render потом берёт код оттуда.
source "$(dirname "$0")/_mac_common.sh"
cd "$ROOT"
command -v git >/dev/null || { echo "Нет git. Выполните в Терминале: xcode-select --install"; pause_exit; }
if grep -rqs "test-hkt-" --include=*.py --include=*.json --include=*.ts --include=*.tsx --include=*.md --include=*.yaml . ; then
  echo "СТОП: в файлах найден токен тестового API. Уберите его в gateway/.env (он не публикуется)."; pause_exit
fi
read -r -p "Адрес репозитория (например https://github.com/lirve/mydoc-app.git): " URL
[ -z "$URL" ] && pause_exit
[ -d .git ] || git init -q -b main
git add -A
git commit -q -m "MyDoc Mobile: демо-стенд" || true
git remote remove origin 2>/dev/null; git remote add origin "$URL"
echo "Отправляю. Если GitHub спросит пароль — вставьте персональный токен (Settings → Developer settings → Tokens)."
git push -u origin main && echo "Готово: код на GitHub." || echo "Не получилось. Проще всего — GitHub Desktop: File → Add Local Repository → эта папка → Publish."
pause_exit 0
