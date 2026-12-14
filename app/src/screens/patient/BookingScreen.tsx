import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, errorText } from '../../api/client';
import { Branch, Clinic } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { Button, Card, Chip, ErrorBox, KV, Loader, Row, Screen, Section, T, tap } from '../../ui/components';
import { C, F, num, R, S } from '../../ui/theme';
import { fmtDate, fmtShort, money, uuid, weekday } from '../../utils/format';

interface Service { id: number; name: string; cost: number; duration_min: number; first_date: string }
interface Staff { id: number; name: string; position: string; cost: number }

export default function BookingScreen({ navigation, route }: any) {
  const { clinicId, reloadMe } = useAuth();
  const [clinics, setClinics] = useState<Clinic[] | null>(null);
  const [clinic, setClinic] = useState<string | null>(route.params?.clinicId || clinicId);
  const [branch, setBranch] = useState<Branch | null>(null);
  const [services, setServices] = useState<Service[] | null>(null);
  const [service, setService] = useState<Service | null>(null);
  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [doctor, setDoctor] = useState<Staff | null>(null);
  const [dates, setDates] = useState<string[]>([]);
  const [date, setDate] = useState<string | null>(null);
  const [slots, setSlots] = useState<string[] | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [gridW, setGridW] = useState(0);
  const idem = useRef<string>(uuid());
  // после каждого выбора плавно подводим экран к следующему шагу — не нужно искать его скроллом
  const scroller = useRef<any>(null);
  const seen = useRef(new Set<string>());
  const anchor = (key: string, end = false) => (
    <View onLayout={(e) => {
      if (seen.current.has(key)) return;
      seen.current.add(key);
      const y = e.nativeEvent.layout.y;
      setTimeout(() => {
        if (end) scroller.current?.scrollToEnd({ animated: true });
        else scroller.current?.scrollTo({ y: Math.max(0, y - S.s), animated: true });
      }, 60);
    }} />
  );

  const guard = useCallback(async (fn: () => Promise<void>) => {
    setErr(null);
    setBusy(true);
    try { await fn(); } catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  }, []);

  useEffect(() => {
    guard(async () => {
      const r = await api<{ items: Clinic[] }>('GET', '/v1/clinics', { clinic: null });
      setClinics(r.items);
    });
  }, [guard]);

  const pickBranch = (b: Branch) => {
    setBranch(b); setService(null); setDoctor(null); setDate(null); setTime(null); setServices(null);
    guard(async () => {
      const r = await api<{ items: Service[] }>('GET', `/v1/patient/booking/services?branch_id=${b.id}`, { clinic });
      setServices(r.items);
    });
  };

  const pickService = (s: Service) => {
    setService(s); setDoctor(null); setDate(null); setTime(null); setStaff(null);
    guard(async () => {
      const r = await api<{ items: Staff[] }>('GET', `/v1/patient/booking/staff?branch_id=${branch!.id}&service_id=${s.id}`, { clinic });
      setStaff(r.items);
    });
  };

  const loadSlots = (d: Staff, day?: string) =>
    guard(async () => {
      const q = `/v1/patient/booking/slots?branch_id=${branch!.id}&service_id=${service!.id}&staff_id=${d.id}${day ? `&date=${day}` : ''}`;
      const r = await api<{ date: string; available_dates: string[]; slots: { time: string }[] }>('GET', q, { clinic });
      setDates(r.available_dates);
      setDate(r.date);
      setSlots(r.slots.map((x) => x.time));
      setTime(null);
    });

  const pickDoctor = (d: Staff) => { setDoctor(d); loadSlots(d); };

  // «Записаться снова»: проходим филиал → услугу → врача сами и сразу показываем свободное время
  const repeat = useRef<{ branchId: number; serviceId?: number; doctorId: number } | null>(route.params?.repeat || null);
  const currentClinicR = clinics?.find((c) => c.id === clinic);
  useEffect(() => {
    const r = repeat.current;
    if (!r || busy) return;
    if (!branch && currentClinicR) {
      const b = currentClinicR.branches.find((x) => x.id === r.branchId);
      if (b) pickBranch(b); else repeat.current = null;
    } else if (branch && services && !service) {
      const sv = services.find((x) => x.id === r.serviceId) || (services.length === 1 ? services[0] : undefined);
      if (sv) pickService(sv); else repeat.current = null;
    } else if (service && staff && !doctor) {
      const d = staff.find((x) => x.id === r.doctorId);
      repeat.current = null;
      if (d) pickDoctor(d);
    }
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const confirm = () =>
    guard(async () => {
      const a = await api('POST', '/v1/patient/appointments', {
        clinic,
        idempotencyKey: idem.current,
        body: { branch_id: branch!.id, service_id: service!.id, staff_id: doctor!.id, date, time },
      });
      idem.current = uuid();
      // запись в новую клинику: шлюз создал карту по ИИН — обновляем список клиник пациента
      if (clinic !== clinicId) await reloadMe().catch(() => undefined);
      navigation.replace('Appointment', { id: a.id, clinicId: clinic, justBooked: true });
    });

  const currentClinic = clinics?.find((c) => c.id === clinic);
  const STEPS = ['филиал', 'услуга', 'врач', 'время', 'проверка'];
  const step = !branch ? 0 : !service ? 1 : !doctor ? 2 : !time ? 3 : 4;

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
    <Screen scrollRef={scroller}>
      <View style={st.progress} accessibilityLabel={`Шаг ${step + 1} из 5: ${STEPS[step]}`}>
        {STEPS.map((x, i) => <View key={x} style={[st.seg, i <= step && { backgroundColor: C.primary }]} />)}
      </View>
      <Text style={st.stepText}>Шаг {step + 1} из 5: {STEPS[step]}</Text>
      {err ? <ErrorBox text={err} /> : null}
      {!clinics ? <Loader /> : null}

      {clinics ? (
        <>
          <Section>Клиника</Section>
          <Row style={{ flexWrap: 'wrap' }}>
            {clinics.map((c) => (
              <Chip key={c.id} label={c.name} active={clinic === c.id}
                    onPress={() => { setClinic(c.id); setBranch(null); setServices(null); setService(null); setDoctor(null); }} />
            ))}
          </Row>
          {currentClinic ? (
            <>
              <Section>Филиал</Section>
              {currentClinic.branches.map((b) => (
                <Card key={b.id} onPress={() => pickBranch(b)} style={branch?.id === b.id ? st.selected : undefined}>
                  <T bold>{b.name}</T>
                  {b.address ? <T sub small>{b.address}</T> : null}
                </Card>
              ))}
            </>
          ) : null}
        </>
      ) : null}

      {branch && services ? (
        <>
          {anchor(`svc-${branch.id}`)}
          <Section>Услуга</Section>
          {services.length === 0 ? <T sub>В этом филиале нет услуг для онлайн-записи</T> : null}
          {services.map((s) => (
            <Card key={s.id} onPress={() => pickService(s)} style={service?.id === s.id ? st.selected : undefined}>
              <Row style={{ justifyContent: 'space-between' }}>
                <T bold style={{ flex: 1 }}>{s.name}</T>
                <T bold style={{ color: C.primaryDark }}>{money(s.cost)}</T>
              </Row>
              <T sub small>{s.duration_min} мин{s.first_date ? ` · ближайшая запись ${fmtShort(s.first_date)}` : ''}</T>
            </Card>
          ))}
        </>
      ) : null}

      {service && staff ? (
        <>
          {anchor(`doc-${service.id}`)}
          <Section>Врач</Section>
          {staff.map((d) => (
            <Card key={d.id} onPress={() => pickDoctor(d)} style={doctor?.id === d.id ? st.selected : undefined}>
              <T bold>{d.name}</T>
              <T sub small>{d.position}</T>
            </Card>
          ))}
        </>
      ) : null}

      {doctor && dates.length ? (
        <>
          {anchor(`day-${doctor.id}`)}
          <Section>Выберите день</Section>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -S.xl }}
                      contentContainerStyle={{ paddingHorizontal: S.xl, gap: S.s }}>
            {dates.map((d) => {
              const on = date === d;
              return (
                <Pressable key={d} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={fmtDate(d)}
                           onPress={() => { tap(); loadSlots(doctor, d); }} style={[st.day, on && st.dayOn]}>
                  <Text style={[st.dayW, on && { color: 'rgba(255,255,255,0.85)' }]} maxFontSizeMultiplier={1.2}>{weekday(d)}</Text>
                  <Text style={[st.dayN, num, on && { color: '#FFFFFF' }]} maxFontSizeMultiplier={1.2}>{Number(d.slice(8, 10))}</Text>
                  <Text style={[st.dayM, on && { color: 'rgba(255,255,255,0.85)' }]} maxFontSizeMultiplier={1.2}>{fmtShort(d).split(' ')[1] || ''}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <Section>Свободное время</Section>
          {slots && slots.length === 0 ? <T sub>На эту дату свободного времени нет</T> : null}
          {/* сетка из 4 колонок одинаковой ширины: ширину считаем от контейнера, чтобы ячейки не прыгали */}
          <View style={st.grid} onLayout={(e) => setGridW(e.nativeEvent.layout.width)}>
            {gridW > 0 && slots?.map((t) => {
              const on = time === t;
              return (
                <Pressable key={t} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`Время ${t}`}
                           onPress={() => { tap(); setTime(t); }}
                           style={[st.slot, { width: (gridW - S.s * 3) / 4 }, on && st.slotOn]}>
                  <Text style={[st.slotT, num, on && { color: '#FFFFFF' }]} maxFontSizeMultiplier={1.2}>{t}</Text>
                </Pressable>
              );
            })}
          </View>
          <Row style={{ gap: 8, marginTop: S.s }}>
            <T sub small>Время местное. Приём длится {service?.duration_min || 30} минут.</T>
          </Row>
        </>
      ) : doctor && !busy ? <T sub style={{ marginTop: S.m }}>У врача нет свободных окон в ближайшие 3 недели</T> : null}

      {time && date ? (
        <>{anchor(`chk-${date}-${time}`, true)}
        <Card style={{ marginTop: S.l }}>
          <Text style={{ fontSize: F.h3, fontWeight: '800', marginBottom: S.xs, color: C.text }}>Проверьте запись</Text>
          <KV k="Клиника" v={`${currentClinic?.name}, ${branch?.name}`} />
          <KV k="Услуга" v={service?.name} />
          <KV k="Врач" v={doctor?.name} />
          <KV k="Когда" v={`${fmtDate(date)}, ${time}`} />
        </Card></>
      ) : null}
      {busy && !time ? <Loader /> : null}
    </Screen>
    {time && date ? (
      <SafeAreaView edges={['bottom']} style={st.bar}>
        <View style={{ flexShrink: 0 }}>
          <Text style={st.barLabel}>Стоимость</Text>
          <Text style={[st.barPrice, num]} maxFontSizeMultiplier={1.2}>{money(service?.cost)}</Text>
        </View>
        <Button title={`Записаться на ${time}`} loading={busy} onPress={confirm} style={{ flex: 1 }} />
      </SafeAreaView>
    ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  progress: { flexDirection: 'row', gap: 6, marginTop: S.xs },
  seg: { flex: 1, height: 5, borderRadius: 3, backgroundColor: C.border },
  stepText: { fontSize: F.small, color: C.sub, marginTop: S.s, marginBottom: S.s, fontWeight: '600' },
  // выбранная карточка: меняется только цвет рамки и фон — размеры те же, ничего не сдвигается
  selected: { borderColor: C.primary, backgroundColor: C.primarySoft },
  day: { width: 62, height: 80, borderRadius: R.m + 2, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  dayOn: { backgroundColor: C.primary, borderColor: C.primary },
  dayW: { fontSize: F.tiny, fontWeight: '600', color: C.sub },
  dayN: { fontSize: F.h2, fontWeight: '800', color: C.text, marginVertical: 1 },
  dayM: { fontSize: 12, fontWeight: '600', color: C.sub },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: S.s },
  slot: { height: 52, borderRadius: 14, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  slotOn: { backgroundColor: C.primary, borderColor: C.primary },
  slotT: { fontSize: F.body + 1, fontWeight: '700', color: C.text },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: C.card, borderTopWidth: 1, borderTopColor: C.border, flexDirection: 'row', alignItems: 'center', gap: S.l, paddingHorizontal: S.xl, paddingTop: S.m + 2, paddingBottom: S.m + 2 },
  barLabel: { fontSize: F.small, color: C.sub, fontWeight: '600' },
  barPrice: { fontSize: F.h2, fontWeight: '800', color: C.text },
});
