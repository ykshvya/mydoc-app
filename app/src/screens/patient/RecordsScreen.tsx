import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MedFile, RecordItem } from '../../api/types';
import { ClinicSwitcher, FileTile } from '../../components/common';
import { useNoScreenshots } from '../../security/AppLock';
import { Badge, Card, Empty, ErrorBox, IconBox, Loader, Row, Screen, Segmented, T, Title } from '../../ui/components';
import { C, F, num, R, S } from '../../ui/theme';
import { fmtDate } from '../../utils/format';
import { useApi } from '../../utils/useApi';

type Tab = 'records' | 'labs' | 'files';

export default function RecordsScreen({ navigation }: any) {
  useNoScreenshots();
  const [tab, setTab] = useState<Tab>('records');
  const rec = useApi<{ items: RecordItem[] }>(tab === 'records' ? '/v1/patient/records' : null, [tab]);
  const files = useApi<{ items: MedFile[] }>(tab !== 'records' ? '/v1/patient/documents' : null, [tab]);
  const cur = tab === 'records' ? rec : files;
  const labs = (files.data?.items || []).filter((f) => f.kind === 'lab' && f.content?.length);
  const other = (files.data?.items || []).filter((f) => !(f.kind === 'lab' && f.content?.length));

  return (
    <Screen edges={['top']} refreshing={cur.loading} onRefresh={cur.reload}>
      <Title>Медкарта</Title>
      <View style={{ marginTop: -S.s, marginBottom: S.l }}><ClinicSwitcher /></View>
      <Segmented<Tab> value={tab} onChange={setTab}
                      options={[{ value: 'records', label: 'Заключения' }, { value: 'labs', label: 'Анализы' }, { value: 'files', label: 'Снимки' }]} />
      {cur.error ? <ErrorBox text={cur.error} onRetry={cur.reload} /> : null}
      {!cur.data && cur.loading ? <Loader /> : null}

      {tab === 'records' && rec.data ? (
        rec.data.items.length === 0 ? <Empty icon="document-text-outline" title="Заключений пока нет" text="Они появятся здесь после приёма, когда врач подпишет протокол" /> :
        rec.data.items.map((r) => (
          <Card key={`${r.kind}-${r.id}`} onPress={() => r.kind === 'protocol'
            ? navigation.navigate('Protocol', { id: r.id })
            : navigation.navigate('Visit', { record: r })}>
            <Row style={{ gap: S.m }}>
              <IconBox name="document-text-outline" size={44} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <T bold numberOfLines={2}>{r.title}</T>
                <T sub small numberOfLines={1}>{fmtDate(r.date)} · {r.doctor}</T>
              </View>
            </Row>
          </Card>
        ))
      ) : null}

      {tab === 'labs' && files.data ? (
        labs.length === 0 ? <Empty icon="flask-outline" title="Анализов пока нет" text="Результаты лаборатории появятся здесь, как только будут готовы" /> :
        labs.map((f) => <LabCard key={f.id} f={f} />)
      ) : null}

      {tab === 'files' && files.data ? (
        other.length === 0 ? <Empty icon="images-outline" title="Снимков и документов нет" /> : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.m }}>
            {other.map((f) => <FileTile key={f.id} f={f} onPress={() => navigation.navigate('FileView', { file: f })} />)}
          </View>
        )
      ) : null}
    </Screen>
  );
}

// Результат анализа без медицинского языка: значение, норма и полоска, где точка — ваш результат.
// Отклонение отмечено и цветом, и словами — цвет никогда не единственный сигнал.
function LabCard({ f }: { f: MedFile }) {
  const rows = f.content || [];
  const out = rows.filter((r) => r.flag).length;
  return (
    <Card>
      <Row style={{ gap: S.m, marginBottom: S.m }}>
        <IconBox name="flask-outline" size={44} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <T bold numberOfLines={2}>{f.title}</T>
          <T sub small>{fmtDate(f.created)}</T>
        </View>
      </Row>
      {out ? (
        <View style={st.note}>
          <Text style={st.noteText}>{`${out} ${out === 1 ? 'показатель' : out < 5 ? 'показателя' : 'показателей'} вне нормы. Обсудите результат с врачом на приёме.`}</Text>
        </View>
      ) : null}
      {rows.map((r, i) => <LabRow key={`${r.name}-${i}`} r={r} />)}
    </Card>
  );
}

function parseNum(x: string) {
  const v = parseFloat(String(x).replace(',', '.').replace(/[^\d.\-]/g, ''));
  return Number.isFinite(v) ? v : null;
}

function LabRow({ r }: { r: { name: string; value: string; unit: string; ref: string; flag: string } }) {
  const v = parseNum(r.value);
  const [loS, hiS] = String(r.ref || '').split(/[–\-—]/);
  const lo = parseNum(loS || ''); const hi = parseNum(hiS || '');
  const bar = v !== null && lo !== null && hi !== null && hi > lo;
  const span = bar ? (hi! - lo!) : 1;
  const min = bar ? lo! - span * 0.6 : 0; const max = bar ? hi! + span * 0.6 : 1;
  const pos = bar ? Math.min(1, Math.max(0, (v! - min) / (max - min))) : 0;
  const high = r.flag === 'H' || r.flag === 'high' || (bar && v! > hi!);
  const low = r.flag === 'L' || r.flag === 'low' || (bar && v! < lo!);
  const bad = high || low;
  return (
    <View style={st.row} accessibilityLabel={`${r.name}: ${r.value} ${r.unit}, норма ${r.ref}${bad ? (high ? ', выше нормы' : ', ниже нормы') : ''}`}>
      <Row style={{ justifyContent: 'space-between', gap: S.s }}>
        <Text style={st.name} numberOfLines={2}>{r.name}</Text>
        <Badge label={high ? 'Выше нормы' : low ? 'Ниже нормы' : 'Норма'} tone={bad ? 'danger' : 'neutral'} />
      </Row>
      <Row style={{ gap: 6, marginTop: 4, alignItems: 'baseline' }}>
        <Text style={[st.value, num, bad && { color: C.brand }]} maxFontSizeMultiplier={1.2}>{r.value}</Text>
        <Text style={st.unit} numberOfLines={1}>{r.unit}{r.ref ? ` · норма ${r.ref}` : ''}</Text>
      </Row>
      {bar ? (
        <View style={st.track}>
          <View style={[st.normZone, { left: `${((lo! - min) / (max - min)) * 100}%`, width: `${(span / (max - min)) * 100}%` }]} />
          <View style={[st.mark, { left: `${pos * 100}%`, backgroundColor: bad ? C.brand : C.primary }]} />
        </View>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  note: { backgroundColor: C.brandSoft, borderRadius: R.s + 2, padding: S.m, marginBottom: S.xs },
  noteText: { fontSize: F.small + 1, color: C.brandText, fontWeight: '600', lineHeight: 21 },
  row: { paddingVertical: S.m + 2, borderTopWidth: 1, borderTopColor: C.line },
  name: { fontSize: F.body, fontWeight: '700', color: C.text, flex: 1 },
  value: { fontSize: 24, fontWeight: '800', color: C.text },
  unit: { fontSize: F.small, color: C.sub, fontWeight: '600', flexShrink: 1 },
  track: { height: 8, borderRadius: 4, backgroundColor: C.bg, marginTop: S.m - 2, marginHorizontal: 8 },
  normZone: { position: 'absolute', top: 0, bottom: 0, borderRadius: 4, backgroundColor: C.primarySoft },
  mark: { position: 'absolute', top: -4, width: 16, height: 16, marginLeft: -8, borderRadius: 8, borderWidth: 3, borderColor: C.card },
});
