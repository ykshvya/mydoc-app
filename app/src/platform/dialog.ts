import { Alert, AlertButton, Platform } from 'react-native';

// Alert.alert в браузере ничего не показывает, поэтому там — штатные confirm/alert.
// Кнопки без style: 'cancel' предлагаются по очереди; отказ от всех = «Отмена».
export function showAlert(title: string, message?: string, buttons?: AlertButton[]) {
  if (Platform.OS !== 'web') {
    Alert.alert(title, message, buttons);
    return;
  }
  const text = message ? `${title}\n\n${message}` : title;
  const actions = (buttons || []).filter((b) => b.style !== 'cancel');
  const cancel = (buttons || []).find((b) => b.style === 'cancel');
  if (actions.length === 0 || (actions.length === 1 && !cancel)) {
    window.alert(text);
    actions[0]?.onPress?.();
    return;
  }
  for (const b of actions) {
    if (window.confirm(actions.length > 1 ? `${text}\n\n${b.text}?` : text)) {
      b.onPress?.();
      return;
    }
  }
  cancel?.onPress?.();
}
