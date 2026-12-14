import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { api, errorText } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Button, ErrorBox, Icon, Screen, tap } from '../../ui/components';
import { C, F, R, S } from '../../ui/theme';
import { fmtShort, money } from '../../utils/format';
import { openExternal } from '../../platform/openUrl';

interface Doc {
  id: number; name: string; position: string;
  branches: { id: number; name: string }[];
  services: { id: number; name: string; cost: number | null; branch_id: number; first_date?: string }[];
  service?: { id: number; name: string; cost: number | null; branch_id: number; first_date?: string };
}
interface Result { specialty: string | null; reason: string; urgent: boolean; prepare: string[]; source: 'ai' | 'rules'; doctors: Doc[] }

const EXAMPLES = ['Болит горло и температура', 'Болит спина после тренировки', 'Скачет давление', 'Хочу сделать УЗИ', 'Сыпь на коже'];

// ИИ-навигатор: жалоба своими словами → нужная специальность → реальные врачи клиники со свободным временем
export default function AssistantScreen({ navigation }: any) {
  const { clinicId } = useAuth();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<Result | null>(null);

  const ask = async (q = text) => {
    if (q.trim().length < 3) return;
    setText(q);
    setBusy(true); setErr(null); setRes(null);
    try {
      setRes(await api<Result>('POST', '/v1/patient/ai/triage', { body: { text: q.trim() } }));
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <View style={st.hero}>
        <View style={st.spark}><Icon name="sparkles" size={22} color="#FFFFFF" /></View>
        <Text style={st.title}>Расскажите, что беспокоит</Text>
        <Text style={st.sub}>Подберём специалиста среди врачей вашей клиники и покажем ближайшее свободное время</Text>
      </View>

      <View style={st.box}>
        <TextInput value={text} onChangeText={setText} multiline maxLength={600} textAlignVertical="top"
                   placeholder="Например: третий день болит горло, температура 37,5" placeholderTextColor={C.faint}
                   style={st.input} accessibilityLabel="Опишите жалобы" />
        <Button title={busy ? 'Подбираем…' : 'Подобрать врача'} icon="sparkles" loading={busy} disabled={text.trim().length < 3}
                onPress={() => ask()} />
      </View>

      {!res && !busy ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -S.xl, marginTop: S.m }}
                    contentContainerStyle={{ paddingHorizontal: S.xl, gap: S.s }}>
          {EXAMPLES.map((e) => (
            <Pressable key={e} accessibilityRole="button" onPress={() => { tap(); ask(e); }} style={st.chip}>
              <Text style={st.chipText} numberOfLines={1}>{e}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {err ? <View style={{ marginTop: S.m }}><ErrorBox text={err} /></View> : null}

      {res ? (
        <>
          {res.urgent ? (
            <View style={st.urgent}>
              <Text style={st.urgentTitle}>Это может быть неотложное состояние</Text>
              <Text style={st.urgentText}>Не ждите записи. Позвоните в скорую помощь или обратитесь в ближайший приёмный покой.</Text>
              <Button title="Позвонить 103" icon="call" kind="danger" onPress={() => openExternal('tel:103')} style={{ marginTop: S.m }} />
            </View>
          ) : null}

          {res.specialty ? (
            <View style={st.answer}>
              <Text style={st.label}>{res.source === 'ai' ? 'ИИ-помощник советует' : 'Подходит по описанию'}</Text>
              <Text style={st.spec}>{res.specialty}</Text>
              {res.reason ? <Text style={st.reason}>{res.reason}</Text> : null}
              {res.prepare?.length ? (
                <View style={{ marginTop: S.m }}>
                  <Text style={st.prepTitle}>Перед приёмом</Text>
                  {res.prepare.map((p, i) => (
                    <View key={i} style={st.prepRow}>
                      <Icon name="checkmark-circle-outline" size={18} color={C.primary} />
                      <Text style={st.prepText}>{p}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}

          {res.doctors.map((d) => {
            // услуга, которую подобрал помощник: по ней и записываемся
            const first = d.service || d.services[0];
            const prices = [first.cost || 0].filter(Boolean);
            const soonest = first.first_date;
            return (
              <View key={d.id} style={st.doc}>
                <Text style={st.docName} numberOfLines={2}>{d.name}</Text>
                <Text style={st.docMeta} numberOfLines={1}>{d.position} · {d.branches.find((b) => b.id === first.branch_id)?.name || d.branches[0]?.name}</Text>
                <View style={st.docBottom}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    {prices.length ? <Text style={st.price}>{money(prices[0])}</Text> : null}
                    {soonest ? <Text style={st.soon}>ближайшая запись {fmtShort(soonest)}</Text> : null}
                  </View>
                  <Button title="Записаться" small style={{ minWidth: 140 }}
                          onPress={() => navigation.navigate('Booking', { clinicId, repeat: { branchId: first.branch_id, serviceId: first.id, doctorId: d.id } })} />
                </View>
              </View>
            );
          })}
          {res.specialty && !res.doctors.length ? (
            <Text style={st.note}>Сейчас у этой специальности нет онлайн-записи. Позвоните в клинику или запишитесь к терапевту.</Text>
          ) : null}
          <Button title="Описать по-другому" kind="ghost" onPress={() => { setRes(null); setText(''); }} style={{ marginTop: S.s }} />
        </>
      ) : null}

      <Text style={st.disclaimer}>Это помощь в выборе врача, а не диагноз. В помощник уходит только текст жалобы — без ФИО, телефона и ИИН.</Text>
    </Screen>
  );
}

const st = StyleSheet.create({
  hero: { alignItems: 'flex-start', marginBottom: S.l },
  spark: { width: 44, height: 44, borderRadius: 14, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center', marginBottom: S.m },
  title: { fontSize: F.h2, fontWeight: '800', color: C.text, letterSpacing: -0.4 },
  sub: { fontSize: F.small + 1, color: C.sub, marginTop: 6, lineHeight: 21 },
  box: { backgroundColor: C.card, borderRadius: R.l, borderWidth: 1, borderColor: C.border, padding: S.m },
  input: { minHeight: 96, fontSize: F.body, color: C.text, lineHeight: 22, marginBottom: S.m, padding: S.xs },
  chip: { height: 40, paddingHorizontal: S.l, borderRadius: 20, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, justifyContent: 'center' },
  chipText: { fontSize: F.small, fontWeight: '600', color: C.text },
  urgent: { backgroundColor: C.brandSoft, borderRadius: R.l, padding: S.l, marginTop: S.l },
  urgentTitle: { fontSize: F.body + 1, fontWeight: '800', color: C.brandText },
  urgentText: { fontSize: F.small + 1, color: C.brandText, marginTop: 4, lineHeight: 21 },
  answer: { backgroundColor: C.card, borderRadius: R.l, borderWidth: 1.5, borderColor: C.primary, padding: S.l, marginTop: S.l, marginBottom: S.m },
  label: { fontSize: F.tiny, fontWeight: '700', color: C.primaryDark },
  spec: { fontSize: F.h2, fontWeight: '800', color: C.text, marginTop: 4 },
  reason: { fontSize: F.small + 1, color: C.text, marginTop: 6, lineHeight: 21 },
  prepTitle: { fontSize: F.small, fontWeight: '800', color: C.text, marginBottom: 6 },
  prepRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', marginTop: 4 },
  prepText: { flex: 1, fontSize: F.small, color: C.text, lineHeight: 20 },
  doc: { backgroundColor: C.card, borderRadius: R.l, borderWidth: 1, borderColor: C.border, padding: S.l, marginBottom: S.m },
  docName: { fontSize: F.body + 1, fontWeight: '800', color: C.text },
  docMeta: { fontSize: F.small, color: C.sub, marginTop: 4 },
  docBottom: { flexDirection: 'row', alignItems: 'center', gap: S.m, marginTop: S.m },
  price: { fontSize: F.body, fontWeight: '800', color: C.text },
  soon: { fontSize: F.tiny, color: C.sub, marginTop: 2, fontWeight: '600' },
  note: { fontSize: F.small, color: C.sub, marginTop: S.s, lineHeight: 20 },
  disclaimer: { fontSize: F.tiny, color: C.faint, marginTop: S.xl, lineHeight: 18, textAlign: 'center' },
});
