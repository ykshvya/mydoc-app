import { LinearGradient } from 'expo-linear-gradient';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Appointment } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { ClinicSwitcher, statusTone } from '../../components/common';
import { Badge, Empty, ErrorBox, Icon, IconButton, Loader, Row, Screen, tap } from '../../ui/components';
import { C, F, G, num, R, S } from '../../ui/theme';
import { fmtDate, fmtTime, todayKz, weekday } from '../../utils/format';
import { useApi } from '../../utils/useApi';

interface Schedule { date: string; items: Appointment[]; worktime: { branch_id: number; from: string; to: string }[] }

export default function ScheduleScreen({ navigation }: any) {
  const { clinicName } = useAuth();
  const days = Array.from({ length: 14 }, (_, i) => todayKz(i - 2));
  const [day, setDay] = useState(todayKz());
  const sch = useApi<Schedule>(`/v1/doctor/schedule?date=${day}`, [day]);
  const notes = useApi<{ unread: number }>('/v1/notifications?role=doctor');
  const items = sch.data?.items || [];
  const active = items.filter((a) => !a.cancelled);
  const done = active.filter((a) => a.protocol_status === 'signed').length;
  const hours = sch.data?.worktime.map((w) => `${fmtTime(w.from)}–${fmtTime(w.to)}`).join(', ');

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <LinearGradient colors={G.doctor} style={st.head}>
        <SafeAreaView edges={['top']}>
          <Row style={{ justifyContent: 'space-between', marginTop: S.s }}>
            <View style={{ flex: 1 }}>
              <Text style={st.headDate}>{day === todayKz() ? 'Сегодня' : fmtDate(day)}</Text>
              <Text style={st.headSub}>{hours ? `Приём ${hours}` : 'Нет часов приёма'}</Text>
            </View>
            <IconButton icon="notifications-outline" label="Уведомления" tone="onDark" badge={notes.data?.unread}
                        onPress={() => navigation.navigate('Notifications', { role: 'doctor' })} />
          </Row>
          <View style={{ marginTop: S.l }}><ClinicSwitcher onDark /></View>
          <Row style={{ gap: S.m }}>
            <View style={st.stat}>
              <Text style={[st.statNum, num]}>{active.length}</Text>
              <Text style={st.statLabel}>пациентов</Text>
            </View>
            <View style={st.stat}>
              <Text style={[st.statNum, num, { color: C.mint }]}>{done}</Text>
              <Text style={st.statLabel}>протоколов подписано</Text>
            </View>
          </Row>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: S.l, marginHorizontal: -S.xl }}
                      contentContainerStyle={{ paddingHorizontal: S.xl, gap: S.s }}>
            {days.map((d) => {
              const on = d === day;
              return (
                <Pressable key={d} accessibilityRole="button" accessibilityState={{ selected: on }}
                           accessibilityLabel={fmtDate(d)}
                           onPress={() => { tap(); setDay(d); }} style={[st.day, on && st.dayOn]}>
                  <Text style={[st.dayWeek, on && { color: C.doctor }]}>{weekday(d)}</Text>
                  <Text style={[st.dayNum, num, on && { color: C.doctor }]}>{Number(d.slice(8, 10))}</Text>
                  {d === todayKz() ? <View style={[st.todayDot, on && { backgroundColor: C.primary }]} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </SafeAreaView>
      </LinearGradient>

      <Screen edges={[]} refreshing={sch.loading} onRefresh={() => { sch.reload(); notes.reload(); }}>
        {sch.error ? <ErrorBox text={sch.error} onRetry={sch.reload} /> : null}
        {!sch.data && sch.loading ? <Loader text="Загружаем расписание из МИС" /> : null}
        {sch.data && items.length === 0 ? (
          <Empty icon="cafe-outline" title="Свободный день" text={`На эту дату в клинике «${clinicName}» записей нет`} />
        ) : null}
        {items.map((a, i) => (
          <Pressable key={a.id} accessibilityRole="button"
                     accessibilityLabel={`${fmtTime(a.start)}, ${a.patient?.fio}`}
                     onPress={() => { tap(); navigation.navigate('DoctorVisit', { appointment: a }); }}
                     style={({ pressed }) => [st.slot, pressed && { opacity: 0.85 }]}>
            <View style={st.rail}>
              <Text style={[st.slotTime, num, a.cancelled && { color: C.faint }]}>{fmtTime(a.start)}</Text>
              <View style={[st.railDot, { backgroundColor: a.protocol_status === 'signed' ? C.ok : a.cancelled ? C.border : C.primary }]} />
              {i < items.length - 1 ? <View style={st.railLine} /> : null}
            </View>
            <View style={[st.slotCard, a.cancelled && { opacity: 0.55 }]}>
              <Text style={st.patient} numberOfLines={1}>{a.patient?.fio}</Text>
              <Text style={st.service} numberOfLines={1}>{a.services.map((x) => x.name).join(', ')}</Text>
              <Row style={{ marginTop: 8, gap: 6, flexWrap: 'wrap' }}>
                <Badge label={a.cancelled ? 'Отменена' : a.status} tone={statusTone(a)} dot />
                {a.questionnaire_filled ? <Badge label="Анкета заполнена" tone="accent" /> : null}
                {a.protocol_status === 'signed' ? <Badge label="Подписан" tone="ok" /> : null}
                {a.protocol_status === 'draft' ? <Badge label="Черновик" tone="warn" /> : null}
              </Row>
            </View>
            <Icon name="chevron-forward" size={18} color={C.faint} style={{ marginLeft: 4 }} />
          </Pressable>
        ))}
      </Screen>
    </View>
  );
}

const st = StyleSheet.create({
  head: { paddingHorizontal: S.xl, paddingBottom: S.l, borderBottomLeftRadius: R.l, borderBottomRightRadius: R.l },
  headDate: { fontSize: F.h1, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.8 },
  headSub: { fontSize: F.small, color: 'rgba(255,255,255,0.65)', marginTop: 2 },
  stat: { flex: 1, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 16, padding: S.m + 2 },
  statNum: { fontSize: 30, fontWeight: '800', color: '#FFFFFF', letterSpacing: -1 },
  statLabel: { fontSize: F.tiny, color: 'rgba(255,255,255,0.65)', marginTop: 2 },
  day: { width: 52, height: 68, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  dayOn: { backgroundColor: '#FFFFFF' },
  dayWeek: { fontSize: F.tiny, color: 'rgba(255,255,255,0.6)', fontWeight: '600' },
  dayNum: { fontSize: F.h2, color: '#FFFFFF', fontWeight: '800', marginTop: 2 },
  todayDot: { position: 'absolute', bottom: 7, width: 5, height: 5, borderRadius: 3, backgroundColor: C.mint },
  slot: { flexDirection: 'row', alignItems: 'center', marginBottom: S.s + 2 },
  rail: { width: 62, alignSelf: 'stretch', alignItems: 'flex-start', paddingTop: S.l },
  slotTime: { fontSize: F.h3, fontWeight: '800', color: C.text, letterSpacing: -0.4 },
  railDot: { position: 'absolute', right: 6, top: S.l + 7, width: 9, height: 9, borderRadius: 5 },
  railLine: { position: 'absolute', right: 10, top: S.l + 20, bottom: -S.l, width: 1, backgroundColor: C.border },
  slotCard: { flex: 1, backgroundColor: C.card, borderRadius: R.m, padding: S.l },
  patient: { fontSize: F.body, fontWeight: '700', color: C.text },
  service: { fontSize: F.small - 1, color: C.sub, marginTop: 2 },
});
