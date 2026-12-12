import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { api, errorText } from '../../api/client';
import { Appointment } from '../../api/types';
import { Button, Chip, ErrorBox, Loader, Screen, Section, T, Title } from '../../ui/components';
import { S } from '../../ui/theme';
import { fmtDate, fmtShort, fmtTime, weekday } from '../../utils/format';

export default function RescheduleScreen({ route, navigation }: any) {
  const a: Appointment = route.params.appointment;
  const clinic: string = route.params.clinicId;
  const [dates, setDates] = useState<string[]>([]);
  const [date, setDate] = useState<string | null>(null);
  const [slots, setSlots] = useState<string[] | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async (day?: string) => {
    setErr(null);
    setSlots(null);
    try {
      const q = `/v1/patient/booking/slots?branch_id=${a.branch.id}&service_id=${a.services[0].id}&staff_id=${a.doctor.id}${day ? `&date=${day}` : ''}`;
      const r = await api<{ date: string; available_dates: string[]; slots: { time: string }[] }>('GET', q, { clinic });
      setDates(r.available_dates);
      setDate(r.date);
      setSlots(r.slots.map((x) => x.time));
      setTime(null);
    } catch (e) {
      setErr(errorText(e));
    }
  }, [a, clinic]);

  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api('PATCH', `/v1/patient/appointments/${a.id}`, { clinic, body: { date, time } });
      navigation.goBack();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Title sub={`Сейчас: ${fmtDate(a.start)}, ${fmtTime(a.start)} · ${a.doctor.name}`}>Перенос записи</Title>
      {err ? <ErrorBox text={err} /> : null}
      <Section>Дата</Section>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        {dates.map((d) => <Chip key={d} label={`${fmtShort(d)}, ${weekday(d)}`} active={date === d} onPress={() => load(d)} />)}
      </ScrollView>
      <Section>Время</Section>
      {!slots ? <Loader /> : slots.length === 0 ? <T sub>Нет свободного времени</T> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {slots?.map((t) => <Chip key={t} label={t} tone="accent" active={time === t} onPress={() => setTime(t)} />)}
      </View>
      <Button title="Перенести" disabled={!time} loading={busy} onPress={save} style={{ marginTop: S.xl }} />
    </Screen>
  );
}
