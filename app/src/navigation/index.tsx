import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthContext';
import LoginScreen from '../screens/auth/LoginScreen';
import RegisterScreen from '../screens/auth/RegisterScreen';
import RoleSelectScreen from '../screens/auth/RoleSelectScreen';
import FileViewScreen from '../screens/common/FileViewScreen';
import InboxScreen from '../screens/common/InboxScreen';
import NotificationsScreen from '../screens/common/NotificationsScreen';
import ProfileScreen from '../screens/common/ProfileScreen';
import DoctorVisitScreen from '../screens/doctor/DoctorVisitScreen';
import PatientScreen from '../screens/doctor/PatientScreen';
import ProtocolEditorScreen from '../screens/doctor/ProtocolEditorScreen';
import ScheduleScreen from '../screens/doctor/ScheduleScreen';
import AppointmentScreen from '../screens/patient/AppointmentScreen';
import BookingScreen from '../screens/patient/BookingScreen';
import HistoryScreen from '../screens/patient/HistoryScreen';
import DoctorsScreen from '../screens/patient/DoctorsScreen';
import AssistantScreen from '../screens/patient/AssistantScreen';
import HomeScreen from '../screens/patient/HomeScreen';
import PaymentsScreen from '../screens/patient/PaymentsScreen';
import ProtocolScreen, { VisitScreen } from '../screens/patient/ProtocolScreen';
import QuestionnaireScreen from '../screens/patient/QuestionnaireScreen';
import RecordsScreen from '../screens/patient/RecordsScreen';
import RescheduleScreen from '../screens/patient/RescheduleScreen';
import { Icon, Loader, tap } from '../ui/components';
import { C, F, H } from '../ui/theme';

const Stack = createNativeStackNavigator();
const Tabs = createBottomTabNavigator();

const theme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: C.bg, primary: C.primary, card: C.bg, text: C.text, border: C.border } };
const stackOpts = {
  headerTintColor: C.text,
  headerTitleStyle: { color: C.text, fontWeight: '800' as const, fontSize: 18 },
  headerTitleAlign: 'center' as const,
  headerBackTitle: 'Назад',
  headerShadowVisible: false,
  headerStyle: { backgroundColor: C.bg },
  contentStyle: { backgroundColor: C.bg },
  animation: 'slide_from_right' as const,
};

const TAB_ICONS: Record<string, string> = {
  Home: 'home', Records: 'document-text', Payments: 'card', Profile: 'person',
  Schedule: 'calendar', DoctorProfile: 'person',
};

// Плавающее тёмное меню, как в банковских приложениях: активный раздел — голубая капсула с подписью,
// остальные — крупные иконки с подписью для экранного диктора.
function FloatingTabBar({ state, descriptors, navigation }: any) {
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: Math.max(insets.bottom, 12) + 4, alignItems: 'center' }}>
      <View style={{
        flexDirection: 'row', alignItems: 'center', gap: 4, justifyContent: 'space-between', height: H.tabBar, borderRadius: H.tabBar / 2, backgroundColor: C.nav,
        paddingHorizontal: 6, width: '92%', maxWidth: 440,
        shadowColor: '#202833', shadowOpacity: 0.25, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 10,
      }}>
        {state.routes.map((route: any, i: number) => {
          const focused = state.index === i;
          const label = descriptors[route.key].options.title ?? route.name;
          const icon = TAB_ICONS[route.name] || 'ellipse';
          const go = () => {
            const e = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !e.defaultPrevented) { tap(); navigation.navigate(route.name); }
          };
          return (
            <Pressable key={route.key} accessibilityRole="tab" accessibilityState={{ selected: focused }} accessibilityLabel={label}
                       onPress={go} hitSlop={4}
                       style={{
                         // неактивные вкладки фиксированной ширины, активная забирает остаток — подпись влезает даже на 320 pt
                         ...(focused ? { flex: 1 } : { width: 48 }), height: 52, borderRadius: 26, flexDirection: 'row', gap: 6,
                         alignItems: 'center', justifyContent: 'center', backgroundColor: focused ? C.primary : 'transparent', paddingHorizontal: 6,
                       }}>
              <Icon name={focused ? icon : `${icon}-outline`} size={focused ? 21 : 24} color={focused ? '#FFFFFF' : '#C9D1DB'} />
              {focused ? (
                <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ color: '#FFFFFF', fontSize: F.small, fontWeight: '700', flexShrink: 1 }}>{label}</Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const tabOpts = { headerShown: false };
const doctorTabOpts = tabOpts;

function PatientTabs() {
  return (
    <Tabs.Navigator screenOptions={tabOpts} tabBar={(p) => <FloatingTabBar {...p} />}>
      <Tabs.Screen name="Home" component={HomeScreen} options={{ title: 'Главная' }} />
      <Tabs.Screen name="Records" component={RecordsScreen} options={{ title: 'Медкарта' }} />
      <Tabs.Screen name="Payments" component={PaymentsScreen} options={{ title: 'Оплата' }} />
      <Tabs.Screen name="Profile" component={ProfileScreen} options={{ title: 'Профиль' }} />
    </Tabs.Navigator>
  );
}

function DoctorTabs() {
  return (
    <Tabs.Navigator screenOptions={doctorTabOpts} tabBar={(p) => <FloatingTabBar {...p} />}>
      <Tabs.Screen name="Schedule" component={ScheduleScreen} options={{ title: 'Приёмы' }} />
      <Tabs.Screen name="DoctorProfile" component={ProfileScreen} options={{ title: 'Профиль' }} />
    </Tabs.Navigator>
  );
}

export default function RootNavigation() {
  const { status, role } = useAuth();
  if (status === 'loading') return <Loader text="MyDoc" />;

  return (
    <NavigationContainer theme={theme}>
      <Stack.Navigator screenOptions={stackOpts}>
        {status === 'signedOut' ? (
          <>
            <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
            <Stack.Screen name="Register" component={RegisterScreen} options={{ title: '' }} />
          </>
        ) : role === null ? (
          <Stack.Screen name="RoleSelect" component={RoleSelectScreen} options={{ headerShown: false }} />
        ) : role === 'patient' ? (
          <>
            <Stack.Screen name="PatientTabs" component={PatientTabs} options={{ headerShown: false }} />
            <Stack.Screen name="Booking" component={BookingScreen} options={{ title: 'Запись к врачу' }} />
            <Stack.Screen name="Appointment" component={AppointmentScreen} options={{ title: 'Талон на приём' }} />
            <Stack.Screen name="Reschedule" component={RescheduleScreen} options={{ title: 'Перенос' }} />
            <Stack.Screen name="Questionnaire" component={QuestionnaireScreen} options={{ title: 'Анкета' }} />
            <Stack.Screen name="History" component={HistoryScreen} options={{ title: 'История посещений' }} />
            <Stack.Screen name="Doctors" component={DoctorsScreen} options={{ title: 'Врачи клиники' }} />
            <Stack.Screen name="Assistant" component={AssistantScreen} options={{ title: 'Подбор врача' }} />
            <Stack.Screen name="Protocol" component={ProtocolScreen} options={{ title: 'Заключение' }} />
            <Stack.Screen name="Visit" component={VisitScreen} options={{ title: 'Приём' }} />
            <Stack.Screen name="FileView" component={FileViewScreen} options={{ title: 'Документ' }} />
            <Stack.Screen name="Notifications" component={NotificationsScreen} options={{ title: 'Уведомления' }} />
            <Stack.Screen name="Inbox" component={InboxScreen} options={{ title: 'Входящие WhatsApp' }} />
          </>
        ) : (
          <>
            <Stack.Screen name="DoctorTabs" component={DoctorTabs} options={{ headerShown: false }} />
            <Stack.Screen name="DoctorVisit" component={DoctorVisitScreen} options={{ title: 'Приём' }} />
            <Stack.Screen name="Patient" component={PatientScreen} options={{ title: 'Пациент' }} />
            <Stack.Screen name="ProtocolEditor" component={ProtocolEditorScreen} options={{ title: 'Протокол' }} />
            <Stack.Screen name="FileView" component={FileViewScreen} options={{ title: 'Файл' }} />
            <Stack.Screen name="Notifications" component={NotificationsScreen} options={{ title: 'Уведомления' }} />
            <Stack.Screen name="Inbox" component={InboxScreen} options={{ title: 'Входящие WhatsApp' }} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
