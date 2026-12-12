import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const isWeb = Platform.OS === 'web';

// На телефоне сессия лежит в Keychain / Keystore и не попадает в резервные копии.
// В браузере такого хранилища нет, поэтому sessionStorage: живёт до закрытия вкладки,
// недоступен другим сайтам, а CSP шлюза не даёт выполнить чужой скрипт на нашей странице.
export const secureStorage = {
  async get(key: string): Promise<string | null> {
    if (isWeb) {
      try { return window.sessionStorage.getItem(key); } catch { return null; }
    }
    return SecureStore.getItemAsync(key);
  },
  async set(key: string, value: string): Promise<void> {
    if (isWeb) {
      try { window.sessionStorage.setItem(key, value); } catch { /* приватный режим — живём в памяти */ }
      return;
    }
    await SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  },
  async remove(key: string): Promise<void> {
    if (isWeb) {
      try { window.sessionStorage.removeItem(key); } catch { /* нечего удалять */ }
      return;
    }
    await SecureStore.deleteItemAsync(key);
  },
};
