import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { api, errorText } from '../../api/client';
import { Protocol, RecordItem } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { AuthImage, Gallery } from '../../components/common';
import { ProtocolValues } from '../../components/DynamicForm';
import { useNoScreenshots } from '../../security/AppLock';
import { Card, ErrorBox, KV, Loader, Row, Screen, Section, T, Title } from '../../ui/components';
import { C, S } from '../../ui/theme';
import { fmtDate } from '../../utils/format';

export default function ProtocolScreen({ route, navigation }: any) {
  useNoScreenshots();
  const { clinicId } = useAuth();
  const clinic = route.params?.clinicId || clinicId;
  const [p, setP] = useState<Protocol | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api<Protocol>('GET', `/v1/patient/protocols/${route.params.id}`, { clinic }).then(setP).catch((e) => setErr(errorText(e)));
  }, [route.params.id, clinic]);

  if (err) return <Screen><ErrorBox text={err} /></Screen>;
  if (!p || !p.template) return <Screen><Loader /></Screen>;

  return (
    <Screen>
      <Title sub={`${p.doctor_name} · ${p.signed_at ? fmtDate(p.signed_at) : ''}`}>{p.template_name}</Title>
      <ProtocolValues template={p.template} values={p.values} />
      {p.files && p.files.length ? (
        <>
          <Section>Снимки</Section>
          <Gallery files={p.files} onOpen={(f) => navigation.navigate('FileView', { file: f })} />
        </>
      ) : null}
      <Card style={{ marginTop: S.l }}>
        <T sub small>Подписано электронной подписью врача</T>
        <Row style={{ marginTop: S.s, gap: S.l }}>
          {p.signature_url ? <AuthImage path={p.signature_url} style={{ width: 150, height: 56, backgroundColor: '#fff' }} /> : null}
          {p.stamp_url ? <AuthImage path={p.stamp_url} style={{ width: 70, height: 70, backgroundColor: '#fff' }} /> : null}
        </Row>
      </Card>
    </Screen>
  );
}

export function VisitScreen({ route }: any) {
  useNoScreenshots();
  const r: RecordItem = route.params.record;
  return (
    <Screen>
      <Title sub={`${r.doctor} · ${fmtDate(r.date)}`}>{r.title}</Title>
      <Card>
        {(r.details || []).map((d, i) => <KV key={i} k={d.name} v={d.text} />)}
      </Card>
      <View style={{ marginTop: S.s }}>
        <Text style={{ fontSize: 11, color: C.faint }}>Запись из системы клиники (MyDoc)</Text>
      </View>
    </Screen>
  );
}
