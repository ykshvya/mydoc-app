import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { api, errorText } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { ClinicSwitcher } from '../../components/common';
import { Button, Empty, ErrorBox, Icon, Loader, Screen, tap } from '../../ui/components';
import { C, F, H, R, S } from '../../ui/theme';
import { fmtShort, money } from '../../utils/format';

interface Doc {
  id: number; name: string; position: string;
  branches: { id: number; name: string }[];
  services: { id: number; name: string; cost: number | null; branch_id: number; first_date?: string }[];
}

// Все специалисты клиники прямо из онлайн-записи МИС: поиск по ФИО, услуге и специальности
export default function DoctorsScreen({ navigation }: any) {
  const { clinicId, clinicName } = useAuth();
  const [items, setItems] = useState<Doc[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [spec, setSpec] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let timer: any;
    setItems(null);
    const load = () => api<{ ready: boolean; items: Doc[] }>('GET', '/v1/patient/doctors')
      .then((r) => {
        if (!alive) return;
        if (r.ready) setItems(r.items);
        else timer = setTimeout(load, 3000); // каталог ещё собирается из МИС
      })
      .catch((e) => alive && setErr(errorText(e)));
    load();
    return () => { alive = false; clearTimeout(timer); };
  }, [clinicId]);

  const specs = useMemo(() => {
    const m = new Map<string, number>();
    (items || []).forEach((d) => m.set(d.position, (m.get(d.position) || 0) + 1));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  }, [items]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (items || []).filter((d) => (!spec || d.position === spec)
      && (!s || d.name.toLowerCase().includes(s) || d.position.toLowerCase().includes(s)
        || d.services.some((x) => x.name.toLowerCase().includes(s))));
  }, [items, q, spec]);

  return (
    <Screen>
      <View style={{ marginBottom: S.m }}><ClinicSwitcher /></View>
      <View style={st.search}>
        <Icon name="search-outline" size={20} color={C.sub} />
        <TextInput value={q} onChangeText={setQ} placeholder="Врач, специальность или услуга" placeholderTextColor={C.faint}
                   style={st.input} autoCorrect={false} returnKeyType="search" accessibilityLabel="Поиск врача" />
        {q ? <Pressable hitSlop={10} onPress={() => setQ('')} accessibilityLabel="Очистить"><Icon name="close-circle" size={20} color={C.faint} /></Pressable> : null}
      </View>

      {specs.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -S.xl, marginBottom: S.m }}
                    contentContainerStyle={{ paddingHorizontal: S.xl, gap: S.s }}>
          {[null, ...specs].map((x) => {
            const on = spec === x;
            return (
              <Pressable key={x || 'all'} accessibilityRole="button" accessibilityState={{ selected: on }}
                         onPress={() => { tap(); setSpec(x); }} style={[st.chip, on && st.chipOn]}>
                <Text style={[st.chipText, on && { color: '#FFFFFF' }]} numberOfLines={1}>{x || 'Все'}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {err ? <ErrorBox text={err} /> : null}
      {!items && !err ? <Loader text="Собираем специалистов из МИС клиники" /> : null}
      {items && items.length === 0 ? <Empty icon="people-outline" title="Нет врачей с онлайн-записью" text={`В клинике «${clinicName}» онлайн-запись пока не открыта`} /> : null}
      {items && items.length > 0 && shown.length === 0 ? <Empty icon="search-outline" title="Никого не нашли" text="Попробуйте другую специальность или услугу" /> : null}

      {shown.map((d) => {
        const prices = d.services.map((x) => x.cost || 0).filter(Boolean);
        const soonest = d.services.map((x) => x.first_date).filter(Boolean).sort()[0];
        const first = d.services[0];
        return (
          <View key={d.id} style={st.card}>
            <View style={st.top}>
              <View style={st.avatar}><Text style={st.avatarText}>{initials(d.name)}</Text></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={st.name} numberOfLines={2}>{d.name}</Text>
                <Text style={st.pos} numberOfLines={1}>{d.position}</Text>
              </View>
            </View>
            <Text style={st.meta} numberOfLines={2}>{d.branches.map((b) => b.name).join(' · ')}</Text>
            <Text style={st.meta} numberOfLines={2}>{d.services.slice(0, 3).map((x) => x.name).join(', ')}{d.services.length > 3 ? ` и ещё ${d.services.length - 3}` : ''}</Text>
            <View style={st.bottom}>
              <View style={{ flex: 1, minWidth: 0 }}>
                {prices.length ? <Text style={st.price}>от {money(Math.min(...prices))}</Text> : null}
                {soonest ? <Text style={st.soon}>ближайшая запись {fmtShort(soonest)}</Text> : null}
              </View>
              <Button title="Записаться" small style={{ minWidth: 140 }}
                      onPress={() => navigation.navigate('Booking', { clinicId, repeat: { branchId: first.branch_id, serviceId: first.id, doctorId: d.id } })} />
            </View>
          </View>
        );
      })}
    </Screen>
  );
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

const st = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: S.s, height: H.input, borderRadius: R.m, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, paddingHorizontal: S.m, marginBottom: S.m },
  input: { flex: 1, fontSize: F.body, color: C.text, height: '100%' },
  chip: { height: 40, paddingHorizontal: S.l, borderRadius: 20, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, justifyContent: 'center', maxWidth: 240 },
  chipOn: { backgroundColor: C.primary, borderColor: C.primary },
  chipText: { fontSize: F.small, fontWeight: '700', color: C.text },
  card: { backgroundColor: C.card, borderRadius: R.l, borderWidth: 1, borderColor: C.border, padding: S.l, marginBottom: S.m },
  top: { flexDirection: 'row', alignItems: 'center', gap: S.m, marginBottom: S.m },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: C.primarySoft, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: F.h3 - 1, fontWeight: '800', color: C.primaryDark },
  name: { fontSize: F.body + 1, fontWeight: '800', color: C.text },
  pos: { fontSize: F.small, fontWeight: '700', color: C.primaryDark, marginTop: 2 },
  meta: { fontSize: F.small, color: C.sub, marginTop: 4, lineHeight: 19 },
  bottom: { flexDirection: 'row', alignItems: 'center', gap: S.m, marginTop: S.m, paddingTop: S.m, borderTopWidth: 1, borderTopColor: C.line },
  price: { fontSize: F.body, fontWeight: '800', color: C.text },
  soon: { fontSize: F.tiny, color: C.sub, marginTop: 2, fontWeight: '600' },
});
