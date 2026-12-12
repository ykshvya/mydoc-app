import { Platform } from 'react-native';

// Адрес шлюза. Телефон: EXPO_PUBLIC_GATEWAY_URL в .env (http://<IP-ноутбука>:8080 или адрес стенда).
// Браузер: веб-версию раздаёт сам шлюз, поэтому адрес — тот же сайт, откуда открыта страница.
// В приложении НЕТ токена МИС — только адрес нашего шлюза.
const fromEnv = (process.env.EXPO_PUBLIC_GATEWAY_URL || 'http://192.168.1.10:8080').replace(/\/$/, '');
const RAW_URL = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : fromEnv;

// http допустим только в разработке (демо в локальной Wi-Fi сети) и при открытии с этого же компьютера.
// Релизная сборка с http-адресом не отправит ни одного запроса: пароли и медданные идут только по TLS.
const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(RAW_URL);
if (!__DEV__ && !RAW_URL.startsWith('https://') && !local) {
  throw new Error('GATEWAY_URL must use https in production builds');
}

export const GATEWAY_URL = RAW_URL;

// Через сколько миллисекунд в фоне приложение требует разблокировку
export const LOCK_AFTER_MS = 60_000;
