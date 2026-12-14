import * as WebBrowser from 'expo-web-browser';
import { Linking, Platform } from 'react-native';

// Оплата и документы открываются отдельной страницей шлюза.
// В браузере окно после await может заблокироваться — тогда просто переходим по ссылке.
export async function openUrl(url: string) {
  if (Platform.OS === 'web') {
    const w = window.open(url, '_blank', 'noopener');
    if (!w) window.location.assign(url);
    return;
  }
  await WebBrowser.openBrowserAsync(url);
}

// Звонок, WhatsApp, карты, календарь: на телефоне открываем системным приложением, а не во встроенном браузере
export async function openExternal(url: string) {
  if (Platform.OS === 'web') {
    if (/^(tel|mailto):/.test(url)) { window.location.href = url; return; }
    const w = window.open(url, '_blank', 'noopener');
    if (!w) window.location.assign(url);
    return;
  }
  await Linking.openURL(url).catch(() => undefined);
}
