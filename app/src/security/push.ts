import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from '../api/client';

export async function registerForPush() {
  if (Platform.OS === 'web') return; // в браузере — центр уведомлений внутри приложения
  try {
    const perm = await Notifications.getPermissionsAsync();
    let granted = perm.granted;
    if (!granted) granted = (await Notifications.requestPermissionsAsync()).granted;
    if (!granted) return;
    const projectId =
      (Constants.expoConfig as any)?.extra?.eas?.projectId ?? (Constants as any)?.easConfig?.projectId;
    const { data } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    await api('POST', '/v1/push/register', { body: { token: data, platform: Platform.OS }, clinic: null });
  } catch {
    // push недоступен (Expo Go / нет projectId) — работаем через центр уведомлений
  }
}
