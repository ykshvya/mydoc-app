import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import React from 'react';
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
import HomeScreen from '../screens/patient/HomeScreen';
import PaymentsScreen from '../screens/patient/PaymentsScreen';
import ProtocolScreen, { VisitScreen } from '../screens/patient/ProtocolScreen';
import QuestionnaireScreen from '../screens/patient/QuestionnaireScreen';
import RecordsScreen from '../screens/patient/RecordsScreen';
import RescheduleScreen from '../screens/patient/RescheduleScreen';
import { Icon, Loader } from '../ui/components';
import { C } from '../ui/theme';

const Stack = createNativeStackNavigator();
const Tabs = createBottomTabNavigator();

const theme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: C.bg, primary: C.primary } };
const stackOpts = {
  headerTintColor: C.primary, headerTitleStyle: { color: C.text, fontWeight: '700' as const }, headerBackTitle: 'Назад',
  headerShadowVisible: false, headerStyle: { backgroundColor: C.bg }, contentStyle: { backgroundColor: C.bg },
};
const icon = (name: string) => ({ focused, color }: { focused: boolean; color: string }) => (
  <Icon name={focused ? name : `${name}-outline`} size={24} color={color} />
);
const tabOpts = {
  headerShown: false, tabBarActiveTintColor: C.primary, tabBarInactiveTintColor: C.faint,
  tabBarStyle: { backgroundColor: C.card, borderTopWidth: 0, elevation: 0, height: 86, paddingTop: 8 },
  tabBarLabelStyle: { fontSize: 11, fontWeight: '600' as const },
};
const doctorTabOpts = { ...tabOpts, tabBarActiveTintColor: C.doctor };

function PatientTabs() {
  return (
    <Tabs.Navigator screenOptions={tabOpts}>
      <Tabs.Screen name="Home" component={HomeScreen} options={{ title: 'Главная', tabBarIcon: icon('home') }} />
      <Tabs.Screen name="Records" component={RecordsScreen} options={{ title: 'Медкарта', tabBarIcon: icon('document-text') }} />
      <Tabs.Screen name="Payments" component={PaymentsScreen} options={{ title: 'Оплата', tabBarIcon: icon('card') }} />
      <Tabs.Screen name="Profile" component={ProfileScreen} options={{ title: 'Профиль', tabBarIcon: icon('person-circle') }} />
    </Tabs.Navigator>
  );
}

function DoctorTabs() {
  return (
    <Tabs.Navigator screenOptions={doctorTabOpts}>
      <Tabs.Screen name="Schedule" component={ScheduleScreen} options={{ title: 'Расписание', tabBarIcon: icon('calendar') }} />
      <Tabs.Screen name="DoctorProfile" component={ProfileScreen} options={{ title: 'Профиль', tabBarIcon: icon('person-circle') }} />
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
            <Stack.Screen name="Booking" component={BookingScreen} options={{ title: 'Запись' }} />
            <Stack.Screen name="Appointment" component={AppointmentScreen} options={{ title: 'Приём' }} />
            <Stack.Screen name="Reschedule" component={RescheduleScreen} options={{ title: 'Перенос' }} />
            <Stack.Screen name="Questionnaire" component={QuestionnaireScreen} options={{ title: 'Анкета' }} />
            <Stack.Screen name="History" component={HistoryScreen} options={{ title: 'История посещений' }} />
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
