import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Appointment } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { ClinicSwitcher, statusTone } from '../../components/common';
import { Badge, Empty, ErrorBox, Icon, IconButton, Loader, Row, Screen, tap } from '../../ui/components';
import { C, F, num, R, S } from '../../ui/theme';
import { fmtDate, fmtTime, todayKz, weekday } from '../../utils/format';
import { useApi } from '../../utils/useApi';

interface Schedule { date: string; items: Appointment[]; worktime: { branch_id: number; from: string; to: string }[] }

const DAY_W = 56;
const DAY_GAP = 8;

export default function ScheduleScreen({ navigation }: any) {
  const { clinicName } = useAuth();
  const days = Array.from({ length: 14 }, (_, i) => todayKz(i - 2));
  const [day, setDay] = useState(todayKz());
  const sch = useApi<Schedule>(`/v1/doctor/schedule?date=${day}`, [day]);
  const notes = useApi<{ unread: number }>('/v1/notifications?role=doctor');
  const items = sch.data?.items || [];
  const active = items.filter((a) => !a.cancelled);
  const done = active.filter((a) => a.protocol_status === 'signed').length;
  const withQ = active.filter((a) => a.questionnaire_filled).length;
  const hours = sch.data?.worktime.map((w) => `${fmtTime(w.from)}–${fmtTime(w.to)}`).join(', ');
  // «Сейчас» — первый за сегодня приём без подписанного протокола
  const gaps = freeWindows(sch.data?.worktime || [], active);
  // «Сейчас» — ближайший сегодняшний приём, который ещё не закончился и не закрыт протоколом
  const nowTs = Date.now();
  const nowId = day === todayKz()
    ? active.find((a) => a.protocol_status !== 'signed' && a.visit_state !== 'no_show' && new Date(a.end).getTime() > nowTs - 15 * 60e3)?.id
    : undefined;

  return (
    <Screen edges={['top']} refreshing={sch.loading} onRefresh={() => { sch.reload(); notes.reload(); }}>
      <Row style={{ gap: S.m, marginTop: S.s }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={st.title} numberOfLines={1}>{day === todayKz() ? 'Приёмы сегодня' : 'Приёмы'}</Text>
          <Text style={st.sub} numberOfLines={1}>{fmtDate(day)}{hours ? ` · ${hours}` : ''}</Text>
        </View>
        <IconButton icon="notifications-outline" label="Уведомления" badge={notes.data?.unread}
                    onPress={() => navigation.navigate('Notifications', { role: 'doctor' })} />
      </Row>
      <View style={{ marginTop: S.s }}><ClinicSwitcher /></View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -S.xl, marginTop: S.l }}
                  contentContainerStyle={{ paddingHorizontal: S.xl, gap: DAY_GAP }}>
        {days.map((d) => {
          const on = d === day;
          const today = d === todayKz();
          return (
            <Pressable key={d} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={fmtDate(d)}
                       onPress={() => { tap(); setDay(d); }} style={[st.day, on && st.dayOn]}>
              <Text style={[st.dayW, on && { color: 'rgba(255,255,255,0.85)' }]} maxFontSizeMultiplier={1.2}>{weekday(d)}</Text>
              <Text style={[st.dayN, num, on && { color: '#FFFFFF' }]} maxFontSizeMultiplier={1.2}>{Number(d.slice(8, 10))}</Text>
              <View style={[st.dot, { backgroundColor: today ? (on ? '#FFFFFF' : C.primary) : 'transparent' }]} />
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={st.stats}>
        <Stat n={active.length} label="записей" />
        <Stat n={done} label="подписано" />
        <Stat n={withQ} label="с анкетой" blue />
      </View>

      {gaps.length ? (
        <View style={st.gaps} accessibilityLabel={`Свободные окна: ${gaps.join(', ')}`}>
          <Icon name="time-outline" size={18} color={C.primaryDark} />
          <Text style={st.gapsText}>Свободно: <Text style={{ fontWeight: '800' }}>{gaps.join(' · ')}</Text></Text>
        </View>
      ) : null}

      {sch.error ? <ErrorBox text={sch.error} onRetry={sch.reload} /> : null}
      {!sch.data && sch.loading ? <Loader text="Загружаем расписание из МИС" /> : null}
      {sch.data && items.length === 0 ? (
        <Empty icon="cafe-outline" title="Свободный день" text={`На эту дату в клинике «${clinicName}» записей нет`} />
      ) : null}

      {items.map((a) => {
        const now = a.id === nowId;
        const signed = a.protocol_status === 'signed';
        return (
          <Pressable key={a.id} accessibilityRole="button"
                     accessibilityLabel={`${fmtTime(a.start)}, ${a.patient?.fio}${now ? ', текущий пациент' : ''}`}
                     onPress={() => { tap(); navigation.navigate('DoctorVisit', { appointment: a }); }}
                     style={({ pressed }) => [st.slot, pressed && { opacity: 0.85 }]}>
            <View style={st.timeCol}>
              <Text style={[st.time, num, now && { color: C.primary }, a.cancelled && { color: C.faint }]} maxFontSizeMultiplier={1.2}>{fmtTime(a.start)}</Text>
              <Text style={[st.talon, num]} maxFontSizeMultiplier={1.2}>{`№${a.id}`}</Text>
            </View>
            <View style={[st.card, now && st.cardNow, (signed || a.cancelled) && { opacity: 0.6 }]}>
              <Row style={{ gap: S.s, alignItems: 'flex-start' }}>
                <Text style={st.patient} numberOfLines={2}>{a.patient?.fio}</Text>
                {now ? <Badge label="Сейчас" tone="ok" /> : null}
              </Row>
              <Text style={st.service} numberOfLines={2}>
                {signed ? 'Принят · протокол подписан' : a.services.map((x) => x.name).join(', ')}
              </Text>
              {!signed ? (
                <Row style={{ marginTop: 8, gap: 6, flexWrap: 'wrap' }}>
                  {a.cancelled || a.status_code === 3 ? <Badge label={a.cancelled ? 'Отменена' : a.status} tone={statusTone(a)} /> : null}
                  {a.questionnaire_filled ? <Badge label="Анкета" tone="ok" icon="clipboard-outline" /> : null}
                  {a.protocol_status === 'draft' ? <Badge label="Черновик" tone="neutral" icon="create-outline" /> : null}
                </Row>
              ) : null}
            </View>
            <Icon name="chevron-forward" size={18} color={C.faint} style={{ marginLeft: 6 }} />
          </Pressable>
        );
      })}
    </Screen>
  );
}

// Окна от 30 минут внутри рабочего времени, не занятые записями из МИС
function freeWindows(wt: { from: string; to: string }[], items: Appointment[]) {
  const m = (iso: string) => { const t = iso.slice(11, 16); return Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)); };
  const hm = (x: number) => `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
  const busy = items.map((a) => [m(a.start), m(a.end)] as [number, number]).sort((a, b) => a[0] - b[0]);
  const out: string[] = [];
  for (const w of wt) {
    if (!w.from || !w.to) continue;
    let cur = m(w.from);
    const end = m(w.to);
    for (const [b0, b1] of busy) {
      if (b1 <= cur || b0 >= end) continue;
      if (b0 - cur >= 30) out.push(`${hm(cur)}–${hm(b0)}`);
      cur = Math.max(cur, b1);
    }
    if (end - cur >= 30) out.push(`${hm(cur)}–${hm(end)}`);
  }
  return out.slice(0, 4);
}

function Stat({ n, label, blue }: { n: number; label: string; blue?: boolean }) {
  return (
    <View style={st.stat}>
      <Text style={[st.statN, num, blue && { color: C.primary }]} maxFontSizeMultiplier={1.2}>{n}</Text>
      <Text style={st.statL} numberOfLines={1}>{label}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  title: { fontSize: F.h1, fontWeight: '800', color: C.text, letterSpacing: -0.6 },
  sub: { fontSize: F.small + 1, color: C.sub, marginTop: 2, fontWeight: '600' },
  day: { width: DAY_W, height: 72, borderRadius: R.m, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  dayOn: { backgroundColor: C.primary, borderColor: C.primary },
  dayW: { fontSize: F.tiny, color: C.sub, fontWeight: '600' },
  dayN: { fontSize: F.h2 - 2, color: C.text, fontWeight: '800', marginTop: 1 },
  dot: { width: 5, height: 5, borderRadius: 3, marginTop: 3 },
  gaps: { flexDirection: 'row', alignItems: 'center', gap: S.s, backgroundColor: C.primarySoft, borderRadius: R.m, paddingHorizontal: S.m, paddingVertical: S.m - 2, marginBottom: S.l, marginTop: -S.s },
  gapsText: { flex: 1, fontSize: F.small, color: C.primaryDark, fontWeight: '600' },
  stats: { flexDirection: 'row', gap: S.s, marginTop: S.l, marginBottom: S.l },
  stat: { flex: 1, backgroundColor: C.card, borderRadius: R.m, borderWidth: 1, borderColor: C.border, padding: S.m },
  statN: { fontSize: 26, fontWeight: '800', color: C.text, letterSpacing: -0.6 },
  statL: { fontSize: F.tiny, color: C.sub, marginTop: 1, fontWeight: '600' },
  slot: { flexDirection: 'row', alignItems: 'center', marginBottom: S.s + 2 },
  timeCol: { width: 62, alignSelf: 'flex-start', paddingTop: S.m },
  time: { fontSize: F.h3 - 1, fontWeight: '800', color: C.text },
  talon: { fontSize: 12, color: C.sub, fontWeight: '600', marginTop: 1 },
  card: { flex: 1, minWidth: 0, backgroundColor: C.card, borderRadius: R.m + 2, borderWidth: 1.5, borderColor: C.border, padding: S.m + 2 },
  cardNow: { borderColor: C.primary, backgroundColor: C.primarySoft },
  patient: { fontSize: F.body, fontWeight: '800', color: C.text, flexShrink: 1 },
  service: { fontSize: F.small, color: C.sub, marginTop: 2, fontWeight: '500' },
});
