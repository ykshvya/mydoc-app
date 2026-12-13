import * as LocalAuthentication from 'expo-local-authentication';
import * as ScreenCapture from 'expo-screen-capture';
import React, { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../auth/AuthContext';
import { LOCK_AFTER_MS } from '../config';
import { Button, Icon } from '../ui/components';
import { C, F, S } from '../ui/theme';

// В браузере нет ни Face ID, ни системного кода телефона: блокировка и шторка — только в мобильном приложении.
// Сессия веб-версии живёт до закрытия вкладки (sessionStorage) и истекает по токенам, как и везде.
export function AppLock({ children }: { children: ReactNode }) {
  if (Platform.OS === 'web') return <View style={{ flex: 1 }}>{children}</View>;
  return <NativeLock>{children}</NativeLock>;
}

function NativeLock({ children }: { children: ReactNode }) {
  const { status, logout } = useAuth();
  const [cover, setCover] = useState(false);
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const leftAt = useRef<number | null>(null);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'inactive' || s === 'background') {
        setCover(true);
        if (leftAt.current == null) leftAt.current = Date.now();
      } else if (s === 'active') {
        setCover(false);
        if (leftAt.current && Date.now() - leftAt.current > LOCK_AFTER_MS && status === 'signedIn') setLocked(true);
        leftAt.current = null;
      }
    });
    return () => sub.remove();
  }, [status]);

  const unlock = useCallback(async () => {
    setBusy(true);
    try {
      const has = (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
      if (!has) {
        // на телефоне нет ни биометрии, ни кода — безопаснее войти заново
        await logout();
        setLocked(false);
        return;
      }
      const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'Разблокировать MyDoc', cancelLabel: 'Отмена' });
      if (r.success) setLocked(false);
    } finally {
      setBusy(false);
    }
  }, [logout]);

  useEffect(() => {
    if (locked) unlock();
  }, [locked, unlock]);

  const showLock = locked && status === 'signedIn';

  return (
    <View style={{ flex: 1 }}>
      {children}
      {(cover || showLock) && (
        <View style={[StyleSheet.absoluteFill, styles.cover]}>
          <View style={styles.mark}><Icon name="lock-closed" size={26} color={C.primary} /></View>
          <Text style={styles.logo}>MyDoc</Text>
          <Text style={styles.sub}>Медицинские данные защищены</Text>
          {showLock && !cover ? (
            <View style={{ marginTop: S.xl, alignSelf: 'stretch', paddingHorizontal: S.xl }}>
              <Button title="Разблокировать" icon="finger-print" onPress={unlock} loading={busy} />
              <Button title="Выйти" kind="ghost" onPress={() => { setLocked(false); logout(); }} style={{ marginTop: S.s }} />
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

export function useNoScreenshots() {
  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    const tag = 'medical-' + Math.random().toString(36).slice(2);
    ScreenCapture.preventScreenCaptureAsync(tag).catch(() => undefined);
    return () => {
      ScreenCapture.allowScreenCaptureAsync(tag).catch(() => undefined);
    };
  }, []);
}

const styles = StyleSheet.create({
  cover: { backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', zIndex: 100 },
  mark: { width: 56, height: 56, borderRadius: 18, backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center', marginBottom: S.l },
  logo: { color: C.text, fontSize: 36, fontWeight: '800', letterSpacing: -1.5 },
  sub: { color: C.sub, fontSize: F.small + 1, marginTop: S.s, fontWeight: '600' },
});
