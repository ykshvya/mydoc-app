# MyDoc Mobile — мобильное приложение для пациентов и врачей

## Проверка на телефоне

| Платформа | Как открыть |
|---|---|
| **Android** | Скачать APK: https://mydoc-demo.onrender.com/download/mydoc.apk (или файл [`downloads/mydoc.apk`](downloads/mydoc.apk) в этом репозитории) |
| **iOS (Expo Go)** | Установите Expo Go из App Store и откройте `exps://mydoc-demo.onrender.com/expo` или наведите камеру iPhone на QR-код ниже |
| Все ссылки и QR-код | https://mydoc-demo.onrender.com/install |

<img src="docs/qr-ios-expo-go.png" width="220" alt="QR-код для запуска в Expo Go">

На экране входа нажмите «Войти как пациент» или «Войти как врач»: для каждого проверяющего создаётся своя карта пациента.
Постоянные тестовые учётки: пациент `+7 701 000 00 01` / `patient123`, врач `+7 702 000 00 01` / `doctor123`.
Приложение работает с сервером круглосуточно, компьютер разработчика включённым держать не нужно.


Прототип для хакатона: одно приложение iOS/Android (React Native + TypeScript, Expo) для всех клиник MyDoc
и шлюз безопасности между приложением и API MyDoc.

```
Телефон (Expo Go)  ──HTTPS──►  Шлюз (gateway/)  ──►  api.my-doc.kz
  токена МИС нет               токены клиник, вход, роли,      или эмулятор
                               очередь под лимит API, протоколы   (mock_mydoc/)
```

## Публичный стенд для жюри

Одна ссылка, без общего Wi-Fi и общего аккаунта: веб-версия приложения, демо-вход с отдельной картой
для каждого проверяющего, входящие WhatsApp прямо в приложении. Пошагово: [docs/DEPLOY.md](docs/DEPLOY.md).
Проверить у себя: `3_web_version_test.command`.

## Запуск на Mac (двойной клик)

1. Один раз: установите Node.js LTS с https://nodejs.org (Python 3 на Mac уже есть или ставится командой `xcode-select --install`).
2. Дважды кликните **start_mac.command**. Если macOS не даёт открыть — правый клик → «Открыть» → «Открыть».
3. Первый запуск ставит приложение (3–5 минут). Потом поднимается сервер и показывается QR-код.
4. На iPhone (та же Wi-Fi сеть) отсканируйте QR камерой — откроется Expo Go.
5. На вопрос macOS «Разрешить входящие подключения для python» ответьте «Разрешить».

Отдельно: `1_start_server.command` — только сервер, `2_start_app.command` — только приложение.
Панель МИС-эмулятора: http://127.0.0.1:8080/admin

## Запуск на Windows в два клика

1. `1_start_server.bat` — эмулятор MyDoc, шлюз и демо-данные; адрес для приложения прописывается сам.
2. `2_start_app.bat` — Expo; отсканируйте QR-код в Expo Go (телефон в той же Wi-Fi).

Первый раз перед этим один раз выполните `powershell -ExecutionPolicy Bypass -File app\setup.ps1`.

## Быстрый старт вручную (≈10 минут)

Нужно: Python 3.10+, Node.js LTS, Expo Go на телефоне (App Store / Google Play).

```bash
# 1. Бэкенд: эмулятор MyDoc + шлюз + демо-данные одной командой
python start_demo.py --fresh
#    скопируйте напечатанный адрес EXPO_PUBLIC_GATEWAY_URL

# 2. Приложение (Windows PowerShell; на Mac/Linux — bash app/setup.sh)
powershell -ExecutionPolicy Bypass -File app\setup.ps1
#    впишите адрес в mydoc-mobile\.env
cd mydoc-mobile
npx expo start            # телефон в той же Wi-Fi: сканируйте QR в Expo Go
npx expo start --tunnel   # телефон в другой сети (онлайн-проверка жюри)
```

Для онлайн-проверки шлюз тоже нужно открыть наружу: `cloudflared tunnel --url http://localhost:8080`
(бесплатно, без регистрации) и вписать выданный `https://…trycloudflare.com` в `EXPO_PUBLIC_GATEWAY_URL`
и `GATEWAY_PUBLIC_URL`.

### Работа с настоящим API MyDoc

```bash
cp gateway/.env.example gateway/.env   # впишите MYDOC_BASE_URL=https://api.my-doc.kz/api и токены
python start_demo.py --real
python gateway/gateway.py create-doctor --phone 7702... --clinic c1 --mis-user-id <id из /users> --password ...
```
Пациенты входят через «Получить пароль в WhatsApp» — шлюз находит карточку по телефону в каждой клинике.

## Демо-учётки (эмулятор)

| Роль | Телефон | Пароль | Что показать |
|---|---|---|---|
| Пациент | 7 701 000 00 01 | patient123 | 2 клиники, запись, протоколы, снимки УЗИ, анализы, оплата |
| Пациент | 7 701 000 00 02 | patient123 | 1 клиника |
| Врач | 7 702 000 00 01 | doctor123 | работает в обеих клиниках — переключение, разные расписания |
| Врач + пациент | 7 702 000 00 02 | doctor123 | две роли, выбор режима |
| Врач | 7 702 000 00 03 | doctor123 | только «Юг» — проверка, что «Север» недоступен; вход по коду WhatsApp |

Админка «десктопной МИС» (журнал записей из API, протоколы, WhatsApp, аудит): ссылку печатает `start_demo.py`.

## Тесты

```bash
python -m unittest tests/test_e2e.py -v     # 19 сквозных тестов: сценарии ТЗ + изоляция клиник и ролей
```

## Документы

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — архитектура и использованные методы API MyDoc
- [docs/SECURITY.md](docs/SECURITY.md) — модель угроз, меры защиты, соответствие OWASP MASVS
- [docs/SCOPE.md](docs/SCOPE.md) — что реализовано, ограничения, вопросы к заказчику
- [docs/DEMO.md](docs/DEMO.md) — сценарий демонстрации на iOS и Android
