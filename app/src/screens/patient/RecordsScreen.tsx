import React, { useState } from 'react';
import { View } from 'react-native';
import { MedFile, RecordItem } from '../../api/types';
import { ClinicSwitcher, FileTile } from '../../components/common';
import { useNoScreenshots } from '../../security/AppLock';
import { Badge, Card, Chip, Empty, ErrorBox, Loader, Row, Screen, T, Title } from '../../ui/components';
import { S } from '../../ui/theme';
import { fmtDate } from '../../utils/format';
import { useApi } from '../../utils/useApi';

export default function RecordsScreen({ navigation }: any) {
  useNoScreenshots();
  const [tab, setTab] = useState<'records' | 'files'>('records');
  const rec = useApi<{ items: RecordItem[] }>(tab === 'records' ? '/v1/patient/records' : null, [tab]);
  const files = useApi<{ items: MedFile[] }>(tab === 'files' ? '/v1/patient/documents' : null, [tab]);
  const cur = tab === 'records' ? rec : files;

  return (
    <Screen edges={['top']} refreshing={cur.loading} onRefresh={cur.reload}>
      <Title>Медкарта</Title>
      <ClinicSwitcher />
      <Row style={{ marginBottom: S.m }}>
        <Chip label="Заключения" active={tab === 'records'} onPress={() => setTab('records')} />
        <Chip label="Анализы и документы" active={tab === 'files'} onPress={() => setTab('files')} />
      </Row>
      {cur.error ? <ErrorBox text={cur.error} onRetry={cur.reload} /> : null}
      {!cur.data && cur.loading ? <Loader /> : null}

      {tab === 'records' && rec.data ? (
        rec.data.items.length === 0 ? <Empty title="Пока пусто" text="Заключения появятся после приёмов" /> :
        rec.data.items.map((r) => (
          <Card key={`${r.kind}-${r.id}`} onPress={() => r.kind === 'protocol'
            ? navigation.navigate('Protocol', { id: r.id })
            : navigation.navigate('Visit', { record: r })}>
            <Row style={{ justifyContent: 'space-between', marginBottom: 4 }}>
              <T sub small>{fmtDate(r.date)}</T>
              <Badge label={r.kind === 'protocol' ? 'протокол' : 'приём'} tone={r.kind === 'protocol' ? 'ok' : 'neutral'} />
            </Row>
            <T bold>{r.title}</T>
            <T sub small>{r.doctor}</T>
          </Card>
        ))
      ) : null}

      {tab === 'files' && files.data ? (
        files.data.items.length === 0 ? <Empty title="Документов нет" /> : (
          <>
            {files.data.items.filter((f) => f.journal_id == null).length ? (
              <T sub small style={{ marginBottom: S.s }}>Материалы, которые врач прислал отдельно (почта, сервер), тоже здесь</T>
            ) : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.s }}>
              {files.data.items.map((f) => <FileTile key={f.id} f={f} onPress={() => navigation.navigate('FileView', { file: f })} />)}
            </View>
          </>
        )
      ) : null}
    </Screen>
  );
}
