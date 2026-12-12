import { StatusBar } from 'expo-status-bar';
import React, { ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from './src/auth/AuthContext';
import RootNavigation from './src/navigation';
import { AppLock } from './src/security/AppLock';

// На широком экране веб-версия показывается колонкой шириной с телефон, а не растягивается на весь монитор.
function WebFrame({ children }: { children: ReactNode }) {
  if (Platform.OS !== 'web') return <>{children}</>;
  return (
    <View style={{ flex: 1, backgroundColor: '#DDE2EC', alignItems: 'center' }}>
      <View style={{ flex: 1, width: '100%', maxWidth: 480, overflow: 'hidden', backgroundColor: '#F2F4F8' }}>{children}</View>
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <WebFrame>
        <AuthProvider>
          <AppLock>
            <StatusBar style="dark" />
            <RootNavigation />
          </AppLock>
        </AuthProvider>
      </WebFrame>
    </SafeAreaProvider>
  );
}
