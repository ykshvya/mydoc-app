import React, { useEffect } from 'react';
import { api } from '../../api/client';
import { NotificationItem } from '../../api/types';
import { Card, Empty, ErrorBox, Loader, Row, Screen, T } from '../../ui/components';
import { C, S } from '../../ui/theme';
import { fmtDateTime } from '../../utils/format';
import { useApi } from '../../utils/useApi';

export default function NotificationsScreen({ route }: any) {
  const role = route.params?.role || 'patient';
  const n = useApi<{ items: NotificationItem[] }>(`/v1/notifications?role=${role}`);

  useEffect(() => {
    if (n.data?.items.some((x) => !x.read)) api('POST', '/v1/notifications/read', { clinic: null }).catch(() => undefined);
  }, [n.data]);

  return (
    <Screen refreshing={n.loading} onRefresh={n.reload}>
      {n.error ? <ErrorBox text={n.error} onRetry={n.reload} /> : null}
      {!n.data && n.loading ? <Loader /> : null}
      {n.data?.items.length === 0 ? <Empty title="Уведомлений нет" /> : null}
      {n.data?.items.map((x) => (
        <Card key={x.id} style={!x.read ? { borderLeftWidth: 3, borderLeftColor: C.primary } : undefined}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T bold>{x.title}</T>
            <T small sub>{fmtDateTime(x.created)}</T>
          </Row>
          <T style={{ marginTop: 4 }}>{x.body}</T>
          {x.clinic_name ? <T small sub style={{ marginTop: S.xs }}>{x.clinic_name}</T> : null}
        </Card>
      ))}
    </Screen>
  );
}
