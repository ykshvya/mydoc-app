# Демо-стенд MyDoc Mobile: веб-версия приложения + шлюз + эмулятор МИС в одном контейнере.

# ---- 1. Сборка веб-версии (Expo → статические файлы) ----
FROM node:22-slim AS web
WORKDIR /build
COPY app/ ./app/
ENV CI=1 EXPO_NO_TELEMETRY=1 MOBILE_DIR=/build/mydoc-mobile
ARG GATEWAY_URL=https://mydoc-demo.onrender.com
RUN bash app/build_web.sh
# пакет для Expo Go; если не соберётся — стенд всё равно поднимется с веб-версией
RUN GATEWAY_URL=$GATEWAY_URL bash app/build_expo_go.sh || (echo "Expo Go bundle skipped" && mkdir -p /build/expo)

# ---- 2. Сервер: только стандартная библиотека Python ----
FROM python:3.12-slim
WORKDIR /srv
COPY gateway/ ./gateway/
COPY mock_mydoc/ ./mock_mydoc/
COPY cloud_start.py ./
COPY --from=web /build/web ./web
COPY --from=web /build/expo ./expo
COPY downloads/ ./downloads/
RUN useradd --system --no-create-home mydoc && rm -f gateway/.env gateway/*.sqlite3*
USER mydoc
ENV PYTHONUNBUFFERED=1 PORT=8080
EXPOSE 8080
CMD ["python", "cloud_start.py"]
