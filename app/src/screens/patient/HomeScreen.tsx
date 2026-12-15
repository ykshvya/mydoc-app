import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Appointment, RecordItem } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { AppointmentCard, ClinicSwitcher, TicketCard } from '../../components/common';
import { Button, Empty, ErrorBox, Icon, IconBox, IconButton, Loader, Screen, Section, tap } from '../../ui/components';
import { C, F, R, S } from '../../ui/theme';
import { fmtShort } from '../../utils/format';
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
  const rec = useApi<{ items: RecordItem[] }>('/v1/patient/records');
  const past = useApi<{ items: Appointment[] }>('/v1/patient/appointments?scope=past');
  const myDoctors = doctorsFrom(past.data?.items || []);
  const [next, ...rest] = up.data?.items || [];
  const recent = (rec.data?.items || []).slice(0, 3);

  // Быстрые действия в один ряд, как «Перевести / Оплатить» в банке. Запись — единственная малиновая.
  const narrow = useWindowDimensions().width < 360;
  const actions = [
    { icon: 'calendar-outline', label: 'Запись', color: C.brand, go: () => navigation.navigate('Booking') },
    { icon: 'document-text-outline', label: 'Медкарта', color: C.primary, go: () => navigation.navigate('Records') },
    { icon: 'time-outline', label: 'История', color: C.primary, go: () => navigation.navigate('History') },
    { icon: 'people-outline', label: 'Врачи', color: C.primary, go: () => navigation.navigate('Doctors') },
  ];

  return (
    <Screen edges={['top']} refreshing={up.loading} onRefresh={() => { up.reload(); notes.reload(); rec.reload(); past.reload(); }}>
      <View style={st.header}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={st.hello} numberOfLines={1}>{greeting()}</Text>
          <ClinicSwitcher />
        </View>
        <IconButton icon="notifications-outline" label="Уведомления" badge={notes.data?.unread}
                    onPress={() => navigation.navigate('Notifications', { role: 'patient' })} />
      </View>

      {up.error ? <ErrorBox text={up.error} onRetry={up.reload} /> : null}
      {!up.data && up.loading ? <Loader /> : null}

      {next ? (
        <TicketCard a={next} more={rest.length > 0}
                    onPress={() => navigation.navigate('Appointment', { id: next.id })}
                    onQuestionnaire={() => navigation.navigate('Questionnaire', { id: next.id })} />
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
                     onPress={() => { tap(); a.go(); }} style={({ pressed }) => [st.action, pressed && { opacity: 0.7 }]}>
            <View style={st.actionIcon}><Icon name={a.icon} size={26} color={a.color} /></View>
            <Text style={[st.actionText, narrow && { fontSize: 12 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} maxFontSizeMultiplier={1.2}>{a.label}</Text>
          </Pressable>
        ))}
      </View>

      <Pressable accessibilityRole="button" accessibilityLabel="Подобрать врача по жалобам"
                 onPress={() => { tap(); navigation.navigate('Assistant'); }}
                 style={({ pressed }) => [st.ai, pressed && { opacity: 0.85 }]}>
        <View style={st.aiIcon}><Icon name="sparkles" size={22} color="#FFFFFF" /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={st.aiTitle}>Не знаете, к какому врачу?</Text>
          <Text style={st.aiSub}>Опишите, что беспокоит, — ИИ подберёт специалиста</Text>
        </View>
        <Icon name="chevron-forward" size={20} color={C.primaryDark} />
      </Pressable>

      {rest.length ? (
        <>
          <Section>Ещё запланировано</Section>
          {rest.map((a) => <AppointmentCard key={a.id} a={a} onPress={() => navigation.navigate('Appointment', { id: a.id })} />)}
        </>
      ) : null}

      {myDoctors.length ? (
        <>
          <Section>Мои врачи</Section>
          {/* врачи из реальной истории посещений: повторная запись в одно касание */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -S.xl }}
                      contentContainerStyle={{ paddingHorizontal: S.xl, gap: S.m }}>
            {myDoctors.map((d) => (
              <View key={d.last.doctor.id} style={st.doc}>
                <View style={st.docTop}>
                  <View style={st.avatar}><Text style={st.avatarText}>{initials(d.last.doctor.name)}</Text></View>
                  <Text style={[st.visits, { fontVariant: ['tabular-nums'] }]}>{visitsWord(d.count)}</Text>
                </View>
                <Text style={st.docName} numberOfLines={2}>{d.last.doctor.name}</Text>
                <Text style={[st.docSub, { minHeight: 36 }]} numberOfLines={2}>{d.last.services.map((x) => x.name).join(', ') || 'Приём'}</Text>
                <Text style={st.docSub} numberOfLines={1}>Последний визит {fmtShort(d.last.start)}</Text>
                <Button title="Записаться снова" kind="secondary" small style={{ marginTop: S.m }}
                        onPress={() => navigation.navigate('Booking', {
                          clinicId: d.last.clinic_id,
                          repeat: { branchId: d.last.branch.id, serviceId: d.last.services[0]?.id, doctorId: d.last.doctor.id },
                        })} />
              </View>
            ))}
          </ScrollView>
        </>
      ) : null}

      {recent.length ? (
        <>
          <Section action={<Pressable accessibilityRole="button" hitSlop={10} onPress={() => navigation.navigate('Records')}><Text style={st.link}>Все</Text></Pressable>}>
            Недавние заключения
          </Section>
          <View style={st.list}>
            {recent.map((r, i) => (
              <Pressable key={`${r.kind}-${r.id}`} accessibilityRole="button"
                         onPress={() => { tap(); r.kind === 'protocol' ? navigation.navigate('Protocol', { id: r.id }) : navigation.navigate('Visit', { record: r }); }}
                         style={({ pressed }) => [st.row, i > 0 && st.rowLine, pressed && { backgroundColor: C.bg }]}>
                <IconBox name="document-text-outline" size={44} iconSize={22} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={st.rowTitle} numberOfLines={1}>{r.title}</Text>
                  <Text style={st.rowSub} numberOfLines={1}>{fmtShort(r.date)} · {r.doctor}</Text>
                </View>
                <Icon name="chevron-forward" size={18} color={C.faint} />
              </Pressable>
            ))}
          </View>
        </>
      ) : null}
    </Screen>
  );
}

// Врачи, у которых пациент уже был: по последнему визиту, самые частые — первыми
function doctorsFrom(items: Appointment[]) {
  const by = new Map<number, { last: Appointment; count: number }>();
  for (const a of items) {
    if (a.cancelled || !a.doctor?.id) continue;
    const cur = by.get(a.doctor.id);
    if (!cur) by.set(a.doctor.id, { last: a, count: 1 });
    else {
      cur.count += 1;
      if (a.start > cur.last.start) cur.last = a;
    }
  }
  return [...by.values()].sort((x, y) => y.count - x.count || (y.last.start > x.last.start ? 1 : -1)).slice(0, 6);
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

function visitsWord(n: number) {
  const m10 = n % 10, m100 = n % 100;
  const w = m10 === 1 && m100 !== 11 ? 'визит' : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 'визита' : 'визитов';
  return `${n} ${w}`;
}

const st = StyleSheet.create({
  ai: { flexDirection: 'row', alignItems: 'center', gap: S.m, backgroundColor: C.primarySoft, borderRadius: R.l, padding: S.l, marginTop: S.l },
  aiIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  aiTitle: { fontSize: F.body, fontWeight: '800', color: C.text },
  aiSub: { fontSize: F.small, color: C.primaryDark, marginTop: 2, fontWeight: '600' },
  doc: { width: 220, backgroundColor: C.card, borderRadius: R.l, borderWidth: 1, borderColor: C.border, padding: S.l },
  docTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: S.m },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.primarySoft, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: F.body, fontWeight: '800', color: C.primaryDark },
  visits: { fontSize: F.tiny, fontWeight: '700', color: C.sub },
  docName: { fontSize: F.body, fontWeight: '800', color: C.text, minHeight: 42, lineHeight: 21 },
  docSub: { fontSize: F.small - 1, color: C.sub, marginTop: 3, fontWeight: '500' },
  header: { flexDirection: 'row', alignItems: 'center', gap: S.m, marginTop: S.s, marginBottom: S.l },
  hello: { fontSize: F.h2 + 2, fontWeight: '800', color: C.text, letterSpacing: -0.5, marginBottom: 2 },
  actions: { flexDirection: 'row', gap: S.s, marginTop: S.xs },
  action: { flex: 1, alignItems: 'center', minWidth: 0 },
  actionIcon: { width: '100%', maxWidth: 72, aspectRatio: 1, borderRadius: R.l, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontSize: F.small, color: C.text, marginTop: 8, fontWeight: '700' },
  link: { fontSize: F.body - 1, fontWeight: '700', color: C.primaryDark },
  list: { backgroundColor: C.card, borderRadius: R.l, borderWidth: 1, borderColor: C.border, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: S.m, paddingHorizontal: S.l, paddingVertical: S.m, minHeight: 68 },
  rowLine: { borderTopWidth: 1, borderTopColor: C.line },
  rowTitle: { fontSize: F.body, fontWeight: '700', color: C.text },
  rowSub: { fontSize: F.small, color: C.sub, marginTop: 2, fontWeight: '500' },
});
