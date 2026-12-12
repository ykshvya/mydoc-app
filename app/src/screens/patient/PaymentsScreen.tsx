import React from 'react';
import { api, errorText } from '../../api/client';
import { Appointment } from '../../api/types';
import { ClinicSwitcher } from '../../components/common';
import { Badge, Button, Card, Empty, ErrorBox, Loader, Row, Screen, Section, T, Title } from '../../ui/components';
import { C, S } from '../../ui/theme';
import { fmtDate, fmtTime, money } from '../../utils/format';
import { useApi } from '../../utils/useApi';
import { showAlert } from '../../platform/dialog';
import { openUrl } from '../../platform/openUrl';

interface Payments {
  due: { appointment: Appointment; amount: number }[];
  history: { id: number; amount: number; date: string; status: string }[];
}

export default function PaymentsScreen() {
  const pays = useApi<Payments>('/v1/patient/payments');
  const bonus = useApi<{ available: boolean; reason?: string; balance?: number }>('/v1/patient/bonuses');

  const pay = async (id: number) => {
    try {
      const r = await api<{ pay_url: string }>('POST', `/v1/patient/appointments/${id}/pay`);
      await openUrl(r.pay_url);
      pays.reload();
    } catch (e) {
      showAlert('Оплата недоступна', errorText(e));
    }
  };

  return (
    <Screen edges={['top']} refreshing={pays.loading} onRefresh={() => { pays.reload(); bonus.reload(); }}>
      <Title>Оплата и бонусы</Title>
      <ClinicSwitcher />
      {pays.error ? <ErrorBox text={pays.error} onRetry={pays.reload} /> : null}
      {!pays.data && pays.loading ? <Loader /> : null}

      <Section>К оплате</Section>
      {pays.data && pays.data.due.length === 0 ? <T sub>Нет неоплаченных записей</T> : null}
      {pays.data?.due.map((d) => (
        <Card key={d.appointment.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T bold style={{ flex: 1 }}>{d.appointment.services.map((s) => s.name).join(', ')}</T>
            <T bold style={{ color: C.primaryDark }}>{money(d.amount)}</T>
          </Row>
          <T sub small>{fmtDate(d.appointment.start)}, {fmtTime(d.appointment.start)} · {d.appointment.doctor.name}</T>
          <Button title="Оплатить через Kaspi" onPress={() => pay(d.appointment.id)} style={{ marginTop: S.m }} />
        </Card>
      ))}

      <Section>Бонусы</Section>
      {bonus.data && !bonus.data.available ? (
        <Card><T sub small>{bonus.data.reason}</T></Card>
      ) : bonus.data ? <Card><T bold>{bonus.data.balance} бонусов</T></Card> : null}

      <Section>История платежей</Section>
      {pays.data && pays.data.history.length === 0 ? <Empty title="Платежей пока нет" /> : null}
      {pays.data?.history.map((h) => (
        <Card key={h.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T bold>{money(h.amount)}</T>
            <Badge label={h.status} tone={h.status === 'оплачено' ? 'ok' : 'neutral'} />
          </Row>
          <T sub small>{fmtDate(h.date)}</T>
        </Card>
      ))}
    </Screen>
  );
}
