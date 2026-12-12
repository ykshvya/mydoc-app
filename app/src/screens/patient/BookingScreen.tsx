import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { api, errorText } from '../../api/client';
import { Branch, Clinic } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { Button, Card, Chip, ErrorBox, KV, Loader, Row, Screen, Section, T, Title } from '../../ui/components';
import { C, F, S } from '../../ui/theme';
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
  const idem = useRef<string>(uuid());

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
    <Screen>
      <Title>Запись к врачу</Title>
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
          <Section>Дата</Section>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: S.s }}>
            {dates.map((d) => (
              <Chip key={d} label={`${fmtShort(d)}, ${weekday(d)}`} active={date === d} onPress={() => loadSlots(doctor, d)} />
            ))}
          </ScrollView>
          <Section>Время</Section>
          {slots && slots.length === 0 ? <T sub>На эту дату свободного времени нет</T> : null}
          <View style={st.slots}>
            {slots?.map((t) => <Chip key={t} label={t} active={time === t} tone="accent" onPress={() => setTime(t)} />)}
          </View>
        </>
      ) : doctor && !busy ? <T sub style={{ marginTop: S.m }}>У врача нет свободных окон в ближайшие 3 недели</T> : null}

      {time && date ? (
        <Card style={{ marginTop: S.l, borderColor: C.primary, borderWidth: 1 }}>
          <Text style={{ fontSize: F.h3, fontWeight: '700', marginBottom: S.s, color: C.text }}>Проверьте запись</Text>
          <KV k="Клиника" v={`${currentClinic?.name}, ${branch?.name}`} />
          <KV k="Услуга" v={service?.name} />
          <KV k="Врач" v={doctor?.name} />
          <KV k="Когда" v={`${fmtDate(date)}, ${time}`} />
          <KV k="Стоимость" v={money(service?.cost)} />
          <Button title="Записаться" loading={busy} onPress={confirm} style={{ marginTop: S.l }} />
        </Card>
      ) : null}
      {busy && !time ? <Loader /> : null}
    </Screen>
  );
}

const st = StyleSheet.create({
  progress: { flexDirection: 'row', gap: 6, marginTop: -S.m },
  seg: { flex: 1, height: 5, borderRadius: 3, backgroundColor: C.border },
  stepText: { fontSize: F.small, color: C.sub, marginTop: S.s, marginBottom: S.s },
  selected: { borderColor: C.primary, borderWidth: 2 },
  slots: { flexDirection: 'row', flexWrap: 'wrap' },
});
