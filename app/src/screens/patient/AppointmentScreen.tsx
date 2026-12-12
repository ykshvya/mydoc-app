import React, { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { api, errorText } from '../../api/client';
import { Appointment, MedFile } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { Gallery, statusTone } from '../../components/common';
import { useNoScreenshots } from '../../security/AppLock';
import { Badge, Button, Card, ErrorBox, Icon, KV, Loader, Row, Screen, Section, T } from '../../ui/components';
import { C, F, S } from '../../ui/theme';
import { fmtDate, fmtTime, money } from '../../utils/format';
import { showAlert } from '../../platform/dialog';
import { openUrl } from '../../platform/openUrl';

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
        <Card style={{ backgroundColor: C.okSoft, borderColor: C.ok }}>
          <Row style={{ gap: 8 }}><Icon name="checkmark-circle" size={22} color={C.ok} /><T bold style={{ color: C.ok }}>Вы записаны</T></Row>
          <T small sub>Запись сохранена в системе клиники. Напоминание придёт заранее.</T>
        </Card>
      ) : null}
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={{ fontSize: F.h1, fontWeight: '700', color: C.text }}>{fmtTime(a.start)}</Text>
          <Badge label={a.cancelled ? 'Отменена' : a.status} tone={statusTone(a)} />
        </Row>
        <T sub>{fmtDate(a.start)}</T>
        <View style={{ height: S.m }} />
        <KV k="Врач" v={a.doctor.name} />
        <KV k="Услуга" v={a.services.map((s) => s.name).join(', ')} />
        <KV k="Клиника" v={`${a.clinic_name}, ${a.branch.name}`} />
        <KV k="Адрес" v={a.branch.address} />
        <KV k="Стоимость" v={money(a.total_cost)} />
        {a.paid ? <KV k="Оплачено" v={money(a.paid)} /> : null}
      </Card>

      {upcoming ? (
        <>
          <Card onPress={() => navigation.navigate('Questionnaire', { id, clinicId: clinic })} style={{ borderColor: C.accent, borderWidth: a.questionnaire_filled ? 0 : 1 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Row style={{ gap: 8 }}><Icon name="clipboard-outline" size={20} color={C.accent} /><T bold>Анкета перед приёмом</T></Row>
              <Badge label={a.questionnaire_filled ? 'заполнена' : '2 минуты'} tone={a.questionnaire_filled ? 'ok' : 'accent'} />
            </Row>
            <T sub small>Врач заранее увидит жалобы и лекарства — на приёме останется больше времени на вас</T>
          </Card>
          {due > 0 ? <Button title={`Оплатить ${money(due)}`} onPress={pay} loading={busy} style={{ marginBottom: S.s }} /> : null}
          <Row style={{ gap: S.s }}>
            <Button title="Перенести" kind="secondary" style={{ flex: 1 }} disabled={!a.can_cancel || busy}
                    onPress={() => navigation.navigate('Reschedule', { appointment: a, clinicId: clinic })} />
            <Button title="Отменить" kind="danger" style={{ flex: 1 }} disabled={!a.can_cancel || busy} onPress={cancel} />
          </Row>
          {!a.can_cancel ? <T small sub style={{ marginTop: S.s }}>Перенос и отмена недоступны: до приёма осталось меньше, чем разрешает клиника</T> : null}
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
