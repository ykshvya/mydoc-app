import React, { useEffect, useState } from 'react';
import { api, errorText } from '../../api/client';
import { Appointment, MedFile, Protocol } from '../../api/types';
import { Gallery } from '../../components/common';
import { useNoScreenshots } from '../../security/AppLock';
import { Badge, Card, Chip, Empty, ErrorBox, KV, Loader, Row, Screen, Section, T, Title } from '../../ui/components';
import { S } from '../../ui/theme';
import { fmtDate, fmtTime } from '../../utils/format';

interface History {
  visits: Appointment[];
  protocols: Protocol[];
  mis_records: { id: number; date: string; doctor: string; details: { name: string; text: string }[] }[];
  files: MedFile[];
}

export default function PatientScreen({ route, navigation }: any) {
  useNoScreenshots();
  const id: number = route.params.id;
  const [p, setP] = useState<any>(null);
  const [h, setH] = useState<History | null>(null);
  const [tab, setTab] = useState<'visits' | 'records' | 'files'>('records');
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api('GET', `/v1/doctor/patients/${id}`), api<History>('GET', `/v1/doctor/patients/${id}/history`)])
      .then(([pp, hh]) => { setP(pp); setH(hh); })
      .catch((e) => setErr(errorText(e)));
  }, [id]);

  if (err) return <Screen><ErrorBox text={err} /></Screen>;
  if (!p || !h) return <Screen><Loader /></Screen>;

  return (
    <Screen>
      <Title sub={`${p.age != null ? p.age + ' лет · ' : ''}${p.sex === 2 ? 'женский' : 'мужской'}`}>{p.fio}</Title>
      <Card>
        <KV k="ИИН" v={p.iin} />
        <KV k="Дата рождения" v={p.dob} />
        <KV k="Телефон" v={p.phone ? '+' + p.phone : ''} />
        <KV k="Адрес" v={p.address} />
      </Card>
      <Row style={{ marginVertical: S.s, flexWrap: 'wrap' }}>
        <Chip label={`Заключения (${h.protocols.length + h.mis_records.length})`} active={tab === 'records'} onPress={() => setTab('records')} />
        <Chip label={`Визиты (${h.visits.length})`} active={tab === 'visits'} onPress={() => setTab('visits')} />
        <Chip label={`Файлы (${h.files.length})`} active={tab === 'files'} onPress={() => setTab('files')} />
      </Row>

      {tab === 'records' ? (
        <>
          {h.protocols.length + h.mis_records.length === 0 ? <Empty title="Заключений нет" /> : null}
          {h.protocols.map((x) => (
            <Card key={'p' + x.id}>
              <Row style={{ justifyContent: 'space-between' }}>
                <T bold style={{ flex: 1 }}>{x.template_name}</T>
                <Badge label="протокол" tone="ok" />
              </Row>
              <T sub small>{x.doctor_name} · {x.signed_at ? fmtDate(x.signed_at) : ''}</T>
              {x.values?.diagnosis ? <T style={{ marginTop: S.s }}>{String(x.values.diagnosis)}</T> : null}
              {x.values?.conclusion ? <T style={{ marginTop: S.s }}>{String(x.values.conclusion)}</T> : null}
            </Card>
          ))}
          {h.mis_records.map((r) => (
            <Card key={'m' + r.id}>
              <T sub small>{fmtDate(r.date)} · {r.doctor}</T>
              {r.details.map((d, i) => <KV key={i} k={d.name} v={d.text} />)}
            </Card>
          ))}
        </>
      ) : null}

      {tab === 'visits' ? h.visits.map((a) => (
        <Card key={a.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T bold>{fmtDate(a.start)}, {fmtTime(a.start)}</T>
            <Badge label={a.cancelled ? 'отменена' : a.status} tone={a.cancelled ? 'danger' : 'neutral'} />
          </Row>
          <T sub small>{a.doctor.name} · {a.services.map((s) => s.name).join(', ')}</T>
        </Card>
      )) : null}

      {tab === 'files' ? (
        h.files.length ? <Gallery files={h.files} onOpen={(f) => navigation.navigate('FileView', { file: f })} /> : <Empty title="Файлов нет" />
      ) : null}
      <Section>{' '}</Section>
    </Screen>
  );
}
