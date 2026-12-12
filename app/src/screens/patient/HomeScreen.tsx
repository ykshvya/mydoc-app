import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Appointment } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { AppointmentCard, ClinicSwitcher, TicketCard } from '../../components/common';
import { Button, Empty, ErrorBox, Icon, IconButton, Loader, Screen, Section, tap } from '../../ui/components';
import { C, F, R, S } from '../../ui/theme';
import { useApi } from '../../utils/useApi';

function greeting() {
  const h = new Date(Date.now() + 5 * 3600_000).getUTCHours();
  if (h < 5) return 'Доброй ночи';
  if (h < 12) return 'Доброе утро';
  if (h < 18) return 'Добрый день';
  return 'Добрый вечер';
}

export default function HomeScreen({ navigation }: any) {
  const { clinicName } = useAuth();
  const up = useApi<{ items: Appointment[] }>('/v1/patient/appointments?scope=upcoming');
  const notes = useApi<{ unread: number }>('/v1/notifications?role=patient');
  const [next, ...rest] = up.data?.items || [];

  const actions = [
    { icon: 'add-circle', label: 'Записаться', go: () => navigation.navigate('Booking') },
    { icon: 'document-text', label: 'Медкарта', go: () => navigation.navigate('Records') },
    { icon: 'time', label: 'История', go: () => navigation.navigate('History') },
    { icon: 'card', label: 'Оплата', go: () => navigation.navigate('Payments') },
  ];

  return (
    <Screen edges={['top']} refreshing={up.loading} onRefresh={() => { up.reload(); notes.reload(); }}>
      <View style={st.header}>
        <View style={{ flex: 1 }}>
          <Text style={st.hello}>{greeting()}</Text>
          <Text style={st.helloSub}>Как вы себя чувствуете?</Text>
        </View>
        <IconButton icon="notifications-outline" label="Уведомления" badge={notes.data?.unread}
                    onPress={() => navigation.navigate('Notifications', { role: 'patient' })} />
      </View>
      <ClinicSwitcher />

      {up.error ? <ErrorBox text={up.error} onRetry={up.reload} /> : null}
      {!up.data && up.loading ? <Loader /> : null}

      {next ? (
        <TicketCard a={next} onPress={() => navigation.navigate('Appointment', { id: next.id })} />
      ) : up.data ? (
        <Empty
          icon="calendar-outline"
          title="Записей пока нет"
          text={`В клинике «${clinicName}» у вас нет предстоящих приёмов`}
          action={<Button title="Записаться к врачу" icon="add" onPress={() => navigation.navigate('Booking')} />}
        />
      ) : null}

      <View style={st.actions}>
        {actions.map((a) => (
          <Pressable key={a.label} accessibilityRole="button" accessibilityLabel={a.label}
                     onPress={() => { tap(); a.go(); }} style={({ pressed }) => [st.action, pressed && { opacity: 0.75 }]}>
            <View style={st.actionIcon}><Icon name={a.icon} size={24} color={C.primary} /></View>
            <Text style={st.actionText}>{a.label}</Text>
          </Pressable>
        ))}
      </View>

      {rest.length ? (
        <>
          <Section>Ещё запланировано</Section>
          {rest.map((a) => <AppointmentCard key={a.id} a={a} onPress={() => navigation.navigate('Appointment', { id: a.id })} />)}
        </>
      ) : null}
    </Screen>
  );
}

const st = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', marginTop: S.s, marginBottom: S.l },
  hello: { fontSize: F.h1, fontWeight: '800', color: C.text, letterSpacing: -0.8 },
  helloSub: { fontSize: F.small, color: C.sub, marginTop: 2 },
  actions: { flexDirection: 'row', justifyContent: 'space-between', marginTop: S.xs, marginBottom: S.s },
  action: { width: '23%', alignItems: 'center' },
  actionIcon: { width: '100%', aspectRatio: 1, borderRadius: R.m, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontSize: F.tiny, color: C.text, marginTop: 7, fontWeight: '600' },
});
