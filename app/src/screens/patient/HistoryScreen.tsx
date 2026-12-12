import React from 'react';
import { Appointment } from '../../api/types';
import { AppointmentCard } from '../../components/common';
import { Empty, ErrorBox, Loader, Screen } from '../../ui/components';
import { useApi } from '../../utils/useApi';

export default function HistoryScreen({ navigation }: any) {
  const past = useApi<{ items: Appointment[] }>('/v1/patient/appointments?scope=past');
  return (
    <Screen refreshing={past.loading} onRefresh={past.reload}>
      {past.error ? <ErrorBox text={past.error} onRetry={past.reload} /> : null}
      {!past.data && past.loading ? <Loader /> : null}
      {past.data?.items.length === 0 ? <Empty title="Посещений пока нет" /> : null}
      {past.data?.items.map((a) => (
        <AppointmentCard key={a.id} a={a} onPress={() => navigation.navigate('Appointment', { id: a.id })} />
      ))}
    </Screen>
  );
}
