import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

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
