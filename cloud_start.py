#!/usr/bin/env python3
"""Запуск демо-стенда в облаке (Render, любой Docker-хостинг).

Поднимает эмулятор МИС на 127.0.0.1 (наружу не виден) и шлюз на $PORT.
Шлюз отдаёт API, веб-версию приложения (WEB_DIR) и страницу для жюри /jury.
С настоящим тестовым API: задайте MYDOC_REAL=1, MYDOC_BASE_URL и токены MYDOC_TOKEN_C1/C2.
"""
import os
import sys
import tempfile
import threading

ROOT = os.path.dirname(os.path.abspath(__file__))
env = os.environ

real = env.get("MYDOC_REAL") == "1"
env.setdefault("DEMO_MODE", "0" if real else "1")  # гостевой вход — только на эмуляторе
if real:
    # на реальной МИС гостевой вход создавал бы карты в живой клинике — выключаем всегда, как и админку эмулятора
    env["DEMO_MODE"] = "0"
    env["ADMIN_ALLOW_REMOTE"] = "0"
    # реальные клиники MyDoc: MYDOC_TOKEN (и при необходимости MYDOC_TOKEN_2), адрес API — MYDOC_BASE_URL
    env.setdefault("CLINICS_FILE", "clinics.real.json")
    env.setdefault("MYDOC_BASE_URL", "https://api.my-doc.kz/api")
env.setdefault("TRUST_PROXY", "1")          # за балансировщиком облака
env.setdefault("GATEWAY_QUIET", "0")
env.setdefault("WEB_DIR", os.path.join(ROOT, "web"))
env.setdefault("EXPO_DIR", os.path.join(ROOT, "expo"))
env.setdefault("DOWNLOADS_DIR", os.path.join(ROOT, "downloads"))
env.setdefault("GATEWAY_DB", os.path.join(tempfile.gettempdir(), "mydoc-demo.sqlite3"))
if env.get("RENDER_EXTERNAL_URL"):
    env.setdefault("GATEWAY_PUBLIC_URL", env["RENDER_EXTERNAL_URL"])

if not real:
    sys.path.insert(0, os.path.join(ROOT, "mock_mydoc"))
    # лимит МИС «1 запрос в 2 с» на стенде ослаблен: проверяющих много одновременно
    env.setdefault("MOCK_RATE_INTERVAL", "0.2")
    env.setdefault("MYDOC_MIN_INTERVAL", "0.25")
    env.setdefault("MOCK_QUIET", "1")
    import mock_mydoc
    mock = mock_mydoc.make_server("127.0.0.1", 8090)
    threading.Thread(target=mock.serve_forever, daemon=True).start()
    env["MYDOC_BASE_URL"] = "http://127.0.0.1:8090/api"
    env["MYDOC_TOKEN_C1"] = "mock-north-token"
    env["MYDOC_TOKEN_C2"] = "mock-south-token"

sys.path.insert(0, os.path.join(ROOT, "gateway"))
import gateway  # noqa: E402

gateway.init()
if real:
    # пароли задаются сразу, связка с картами МИС — в фоне (лимит API 1 запрос в 2 с)
    def _warm():
        gateway.seed_accounts()
        for cid in gateway.CFG.clients:  # каталог врачей собираем заранее, чтобы на показе он открылся сразу
            gateway.warm_catalog(cid)
    threading.Thread(target=_warm, daemon=True).start()
else:
    gateway.seed_demo()
port = int(env.get("PORT", "8080"))
print(f"Демо-стенд: порт {port}, веб-версия: {'есть' if os.path.isdir(env['WEB_DIR']) else 'нет (только API и /jury)'}")
gateway.serve("0.0.0.0", port)
