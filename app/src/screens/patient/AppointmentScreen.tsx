import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { api, errorText } from '../../api/client';
import { Appointment, MedFile } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { Gallery, GlowCard, PulseLine, statusTone } from '../../components/common';
import { useNoScreenshots } from '../../security/AppLock';
import { Badge, Button, Card, ErrorBox, Icon, KV, Loader, Row, Screen, Section, T, tap } from '../../ui/components';
import { C, F, num, R, S } from '../../ui/theme';
import { fmtDate, fmtTime, money } from '../../utils/format';
import { showAlert } from '../../platform/dialog';
import { openExternal, openUrl } from '../../platform/openUrl';

export default function AppointmentScreen({ route, navigation }: any) {
  useNoScreenshots();
  const { clinicId } = useAuth();
  const clinic: string = route.params?.clinicId || clinicId;
  const id: number = route.params.id;
  const [a, setA] = useState<Appointment | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setErr(null);
    try {
      setA(await api<Appointment>('GET', `/v1/patient/appointments/${id}`, { clinic }));
    } catch (e) {
      setErr(errorText(e));
    }
  }, [id, clinic]);

  useEffect(() => {
    const unsub = navigation.addListener('focus', load);
    return unsub;
  }, [navigation, load]);

  const cancel = () =>
    showAlert('Отменить запись?', 'Время освободится для других пациентов', [
      { text: 'Нет', style: 'cancel' },
      {
        text: 'Отменить запись', style: 'destructive', onPress: async () => {
          setBusy(true);
          try {
            await api('DELETE', `/v1/patient/appointments/${id}`, { clinic });
            await load();
          } catch (e) {
            showAlert('Не удалось отменить', errorText(e));
          } finally {
            setBusy(false);
          }
        },
      },
    ]);

  const pay = async () => {
    setBusy(true);
    try {
      const r = await api<{ pay_url: string }>('POST', `/v1/patient/appointments/${id}/pay`, { clinic });
      await openUrl(r.pay_url);
      await load();
    } catch (e) {
      showAlert('Оплата недоступна', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (err) return <Screen><ErrorBox text={err} onRetry={load} /></Screen>;
  if (!a) return <Screen><Loader /></Screen>;

  const due = Math.max(a.total_cost - (a.paid || 0), 0);
  const upcoming = !a.past && !a.cancelled;
  const openFile = (f: MedFile) => navigation.navigate('FileView', { file: f });

  return (
    <Screen refreshing={false} onRefresh={load}>
      {route.params?.justBooked ? (
        <View style={st.booked}>
          <Icon name="checkmark-circle" size={24} color={C.primaryDark} />
          <View style={{ flex: 1 }}>
            <T bold style={{ color: C.primaryDark }}>Вы записаны</T>
            <T small style={{ color: C.primaryDark }}>Запись уже в системе клиники. Напоминание придёт в WhatsApp.</T>
          </View>
        </View>
      ) : null}

      <GlowCard style={{ marginBottom: S.m }}>
        <View style={st.top}>
          <View style={{ flex: 1 }}>
            <Text style={st.label}>{`Талон №${a.id}`}</Text>
            <Text style={[st.time, num, a.cancelled && { color: C.faint }]} maxFontSizeMultiplier={1.2}>{fmtTime(a.start)}</Text>
            <Text style={st.date}>{fmtDate(a.start)}</Text>
          </View>
          <Badge label={a.cancelled ? 'Отменена' : (a.paid && a.paid >= a.total_cost ? 'Оплачено' : a.status)}
                 tone={a.cancelled ? 'danger' : statusTone(a)} icon={!a.cancelled && a.paid && a.paid >= a.total_cost ? 'checkmark' : undefined} />
        </View>
        <PulseLine />
        <View style={{ paddingHorizontal: S.xl, paddingTop: S.xs, paddingBottom: S.l }}>
          <KV k="Врач" v={a.doctor.name} />
          <KV k="Услуга" v={a.services.map((x) => x.name).join(', ')} />
          <KV k="Клиника" v={`${a.clinic_name}, ${a.branch.name}`} />
          <KV k="Адрес" v={a.branch.address} />
          <KV k="Стоимость" v={money(a.total_cost)} />
        </View>
      </GlowCard>

      {upcoming ? (
        <View style={st.quick}>
          <Quick icon="calendar-outline" label="В календарь" onPress={() => openExternal(calendarUrl(a))} />
          <Quick icon="navigate-outline" label="Маршрут" onPress={() => openExternal(routeUrl(a))} />
          <Quick icon="share-outline" label="Поделиться" onPress={() => Share.share({ message: shareText(a) }).catch(() => undefined)} />
        </View>
      ) : null}

      {upcoming ? (
        <>
          <Card>
            <Text style={st.stepsTitle}>Перед приёмом</Text>
            <Step done title="Вы записаны" sub={a.from_app ? 'Через приложение MyDoc' : 'Через регистратуру'} />
            <Step done={due <= 0} title={due <= 0 ? 'Приём оплачен' : `Оплата ${money(due)}`} sub={due <= 0 ? 'Чек — в разделе «Оплата»' : 'Kaspi или на месте в клинике'} />
            <Step done={!!a.questionnaire_filled} title="Анкета перед приёмом" sub={a.questionnaire_filled ? 'Врач увидит ответы заранее' : '2 минуты — врач подготовится заранее'} last />
          </Card>
          {!a.questionnaire_filled ? (
            <Button title="Заполнить анкету" icon="clipboard-outline" onPress={() => navigation.navigate('Questionnaire', { id, clinicId: clinic })} style={{ marginBottom: S.s + 2 }} />
          ) : null}
          {due > 0 ? (
            <Button title={`Оплатить ${money(due)}`} icon="card-outline" kind={a.questionnaire_filled ? 'primary' : 'secondary'} onPress={pay} loading={busy} style={{ marginBottom: S.s + 2 }} />
          ) : null}
          {a.questionnaire_filled ? (
            <Button title="Изменить анкету" kind="ghost" onPress={() => navigation.navigate('Questionnaire', { id, clinicId: clinic })} style={{ marginBottom: S.xs }} />
          ) : null}
          <Row style={{ gap: S.s + 2 }}>
            <Button title="Перенести" kind="light" small style={{ flex: 1 }} disabled={!a.can_cancel || busy}
                    onPress={() => navigation.navigate('Reschedule', { appointment: a, clinicId: clinic })} />
            <Button title="Отменить" kind="danger" small style={{ flex: 1 }} disabled={!a.can_cancel || busy} onPress={cancel} />
          </Row>
          {!a.can_cancel ? <T small sub style={{ marginTop: S.s, textAlign: 'center' }}>Перенос и отмена недоступны: до приёма осталось меньше, чем разрешает клиника</T> : null}
        </>
      ) : null}

      {a.protocol ? (
        <>
          <Section>Заключение врача</Section>
          <Card onPress={() => navigation.navigate('Protocol', { id: a.protocol!.id, clinicId: clinic })}>
            <T bold>{a.protocol.template_name}</T>
            <T sub small>{a.protocol.doctor_name} · подписано</T>
            {a.protocol.values?.diagnosis ? <T style={{ marginTop: S.s }}>Диагноз: {String(a.protocol.values.diagnosis)}</T> : null}
            {a.protocol.values?.conclusion ? <T style={{ marginTop: S.s }}>{String(a.protocol.values.conclusion)}</T> : null}
          </Card>
        </>
      ) : a.past && !a.cancelled ? <T sub small style={{ marginTop: S.l }}>Заключение появится здесь, когда врач его подпишет</T> : null}

      {a.files && a.files.length ? (
        <>
          <Section>Снимки и результаты</Section>
          <Gallery files={a.files} onOpen={openFile} />
        </>
      ) : null}
    </Screen>
  );
}

function Step({ done, title, sub, last }: { done?: boolean; title: string; sub: string; last?: boolean }) {
  return (
    <View style={[st.step, !last && { marginBottom: S.m }]} accessibilityLabel={`${title}${done ? ', выполнено' : ''}`}>
      <View style={[st.stepDot, done ? st.stepDone : st.stepTodo]}>
        {done ? <Icon name="checkmark" size={16} color="#FFFFFF" /> : null}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[st.stepTitle, !done && { color: C.text }]}>{title}</Text>
        <Text style={st.stepSub}>{sub}</Text>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  quick: { flexDirection: 'row', gap: S.s, marginBottom: S.m },
  qBtn: { flex: 1, minWidth: 0, height: 72, borderRadius: R.m + 2, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center', gap: 4 },
  qText: { fontSize: F.tiny, fontWeight: '700', color: C.text },
  booked: { flexDirection: 'row', gap: S.m, alignItems: 'center', backgroundColor: C.primarySoft, borderRadius: R.l, padding: S.l, marginBottom: S.m },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: S.m, paddingHorizontal: S.xl, paddingTop: S.xl, paddingBottom: S.s },
  label: { fontSize: F.small + 1, fontWeight: '700', color: C.sub },
  time: { fontSize: 48, fontWeight: '800', color: C.primary, letterSpacing: -1.8, lineHeight: 54, marginTop: 4 },
  date: { fontSize: F.body, fontWeight: '600', color: C.text },
  stepsTitle: { fontSize: F.h3, fontWeight: '800', color: C.text, marginBottom: S.m },
  step: { flexDirection: 'row', gap: S.m, alignItems: 'flex-start' },
  stepDot: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  stepDone: { backgroundColor: C.primary },
  stepTodo: { borderWidth: 2, borderColor: C.primary, backgroundColor: C.card },
  stepTitle: { fontSize: F.body, fontWeight: '700', color: C.text },
  stepSub: { fontSize: F.small, color: C.sub, marginTop: 1, lineHeight: 19 },
});

function Quick({ icon, label, onPress }: { icon: string; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => { tap(); onPress(); }}
               style={({ pressed }) => [st.qBtn, pressed && { opacity: 0.7 }]}>
      <Icon name={icon} size={22} color={C.primary} />
      <Text style={st.qText} numberOfLines={1} maxFontSizeMultiplier={1.2}>{label}</Text>
    </Pressable>
  );
}

const utc = (iso: string) => new Date(iso).toISOString().replace(/[-:]|\.\d{3}/g, '');
const place = (a: Appointment) => [a.clinic_name, a.branch.name, a.branch.address].filter(Boolean).join(', ');

// Событие в Google/Apple-календаре по ссылке — без доступа приложения к календарю телефона
function calendarUrl(a: Appointment) {
  // URLSearchParams в React Native реализован не полностью — собираем строку сами
  const q: Record<string, string> = {
    action: 'TEMPLATE',
    text: `Приём: ${a.services.map((x) => x.name).join(', ')}`,
    dates: `${utc(a.start)}/${utc(a.end)}`,
    details: `Врач: ${a.doctor.name}. Талон №${a.id}. Запись в приложении MyDoc.`,
    location: place(a),
  };
  return 'https://calendar.google.com/calendar/render?' + Object.entries(q).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
}

// 2ГИС — самые подробные карты Казахстана
function routeUrl(a: Appointment) {
  return `https://2gis.kz/search/${encodeURIComponent(place(a))}`;
}

// Например, записали маму — отправить ей время и адрес в мессенджер
function shareText(a: Appointment) {
  return `Запись к врачу: ${fmtDate(a.start)}, ${fmtTime(a.start)}\n${a.doctor.name} — ${a.services.map((x) => x.name).join(', ')}\n${place(a)}\nТалон №${a.id}`;
}
