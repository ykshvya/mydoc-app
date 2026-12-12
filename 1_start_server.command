#!/bin/bash
# Только сервер (эмулятор МИС + шлюз). Окно не закрывать.
source "$(dirname "$0")/_mac_common.sh"
need_python
free_port 8080; free_port 8090
python3 start_demo.py "$@"
pause_exit 0
