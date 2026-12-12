#!/usr/bin/env python3
"""Запуск эмулятора и шлюза: python start_demo.py [--real] [--fresh]"""
import argparse
import os
import socket
import sys
import threading

ROOT = os.path.dirname(os.path.abspath(__file__))


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))  # пакет не отправляется, только выбор интерфейса
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--real", action="store_true", help="работать с настоящим API MyDoc")
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--fresh", action="store_true", help="удалить локальную базу шлюза и создать заново")
    a = ap.parse_args()
    ip = lan_ip()
    os.environ.setdefault("GATEWAY_PUBLIC_URL", f"http://{ip}:{a.port}")

    if not a.real:
        sys.path.insert(0, os.path.join(ROOT, "mock_mydoc"))
        os.environ.setdefault("MOCK_RATE_INTERVAL", "0")
        os.environ.setdefault("MOCK_QUIET", "1")
        import mock_mydoc
        mock = mock_mydoc.make_server("127.0.0.1", 8090)
        threading.Thread(target=mock.serve_forever, daemon=True).start()
        os.environ["MYDOC_BASE_URL"] = "http://127.0.0.1:8090/api"
        os.environ["MYDOC_TOKEN_C1"] = "mock-north-token"
        os.environ["MYDOC_TOKEN_C2"] = "mock-south-token"
        os.environ.setdefault("MYDOC_MIN_INTERVAL", "0")
        os.environ.setdefault("GATEWAY_DB", os.path.join(ROOT, "gateway", "demo.sqlite3"))
        print("● Эмулятор MyDoc API запущен (2 клиники)")

    db = os.environ.get("GATEWAY_DB", os.path.join(ROOT, "gateway", "gateway.sqlite3"))
    if a.fresh:
        for suffix in ("", "-wal", "-shm"):
            if os.path.exists(db + suffix):
                try:
                    os.remove(db + suffix)
                except PermissionError:
                    print(f"  (!) {os.path.basename(db + suffix)} занят другим процессом — оставляю, демо-данные всё равно обновятся")
                    break

    sys.path.insert(0, os.path.join(ROOT, "gateway"))
    import gateway
    gateway.init()
    if not a.real:
        gateway.seed_demo()

    url = f"http://{ip}:{a.port}"
    for env_dir in (os.path.join(ROOT, "mydoc-mobile"), os.path.join(ROOT, "app")):
        if os.path.isdir(env_dir):
            with open(os.path.join(env_dir, ".env" if env_dir.endswith("mobile") else ".env.example"), "w", encoding="utf-8") as f:
                f.write(f"# Адрес шлюза, прописан автоматически start_demo.py\nEXPO_PUBLIC_GATEWAY_URL={url}\n")
    print()
    print(f"  Адрес для приложения: {url}  (уже прописан в mydoc-mobile/.env)")
    print(f"  Проверка: откройте {url}/v1/health — должно быть {{\"ok\": true}}")
    print("  Телефон и компьютер должны быть в одной Wi-Fi сети. Это окно не закрывайте.")
    print()
    try:
        gateway.serve("0.0.0.0", a.port)
    except KeyboardInterrupt:
        print("\nСервер остановлен.")


if __name__ == "__main__":
    main()
