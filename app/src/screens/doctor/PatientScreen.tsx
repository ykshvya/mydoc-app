import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { api, errorText } from '../../api/client';
import { Appointment, MedFile, Protocol } from '../../api/types';
import { Gallery } from '../../components/common';
import { useNoScreenshots } from '../../security/AppLock';
import { Badge, Button, Card, Empty, ErrorBox, KV, Loader, Row, Screen, Section, Segmented, T, Title } from '../../ui/components';
import { C, F, num, R, S } from '../../ui/theme';
import { fmtDate, fmtShort, fmtTime, yearsWord } from '../../utils/format';
import { openExternal } from '../../platform/openUrl';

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
      <Title sub={`${p.age != null ? yearsWord(p.age) + ' · ' : ''}${p.sex === 2 ? 'женский' : 'мужской'}`}>{p.fio}</Title>
      <Card>
        <KV k="ИИН" v={p.iin} />
        <KV k="Дата рождения" v={p.dob} />
        <KV k="Телефон" v={p.phone ? '+' + p.phone : ''} />
        <KV k="Адрес" v={p.address} />
        {p.phone ? (
          <Row style={{ gap: S.s, marginTop: S.m }}>
            <Button title="Звонок" kind="light" small icon="call-outline" style={{ flex: 1 }} onPress={() => openExternal(`tel:+${p.phone}`)} />
            <Button title="WhatsApp" kind="light" small icon="logo-whatsapp" style={{ flex: 1 }} onPress={() => openExternal(`https://wa.me/${p.phone}`)} />
          </Row>
        ) : null}
      </Card>
      <Summary h={h} />
      <View style={{ marginTop: S.s }}>
        <Segmented value={tab} onChange={setTab} options={[
          { value: 'records', label: h.protocols.length + h.mis_records.length ? `Заключения ${h.protocols.length + h.mis_records.length}` : 'Заключения' },
          { value: 'visits', label: `Визиты ${h.visits.length}` },
          { value: 'files', label: `Файлы ${h.files.length}` },
        ]} />
      </View>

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
            <Badge label={a.cancelled ? 'Отменена' : a.status} tone={a.cancelled ? 'danger' : 'neutral'} />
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

// «Пациент за 5 секунд»: сводка по реальной истории из МИС перед началом приёма
function Summary({ h }: { h: History }) {
  const done = h.visits.filter((v) => !v.cancelled && v.past);
  if (!done.length) return null;
  const sorted = [...done].sort((a, b) => (a.start < b.start ? -1 : 1));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const freq = new Map<string, number>();
  for (const v of done) for (const sv of v.services) freq.set(sv.name, (freq.get(sv.name) || 0) + 1);
  const top = [...freq.entries()].sort((a, b) => b[1] - a[1])[0];
  const noShow = h.visits.filter((v) => v.visit_state === 'no_show').length;
  return (
    <Card>
      <Text style={st.title}>Пациент в цифрах</Text>
      <View style={st.row}>
        <Cell n={String(done.length)} label="визитов" />
        <Cell n={first.start.slice(0, 4)} label="с нами с" />
        <Cell n={fmtShort(last.start)} label="последний" />
      </View>
      {top ? <T small sub style={{ marginTop: S.m }}>Чаще всего: <T small bold>{top[0]}</T>{top[1] > 1 ? ` · ${top[1]} раза` : ''}</T> : null}
      {noShow ? <T small style={{ marginTop: 4, color: C.brandText }}>Не пришёл на приём: {noShow}</T> : null}
    </Card>
  );
}

function Cell({ n, label }: { n: string; label: string }) {
  return (
    <View style={st.cell}>
      <Text style={[st.n, num]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{n}</Text>
      <Text style={st.l} numberOfLines={1}>{label}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  title: { fontSize: F.h3, fontWeight: '800', color: C.text, marginBottom: S.m },
  row: { flexDirection: 'row', gap: S.s },
  cell: { flex: 1, minWidth: 0, backgroundColor: C.bg, borderRadius: R.m, padding: S.m },
  n: { fontSize: F.h3, fontWeight: '800', color: C.primary },
  l: { fontSize: F.tiny, color: C.sub, fontWeight: '600', marginTop: 2 },
});
