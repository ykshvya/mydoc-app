import React, { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { api, errorText } from '../../api/client';
import { Appointment } from '../../api/types';
import { statusTone } from '../../components/common';
import { useNoScreenshots } from '../../security/AppLock';
import { Badge, Button, Card, Icon, KV, Row, Screen, Section, T } from '../../ui/components';
import { C, F, S } from '../../ui/theme';
import { fmtDate, fmtTime, yearsWord } from '../../utils/format';
import { showAlert } from '../../platform/dialog';

interface Patient { id: number; fio: string; dob: string; age: number | null; sex: number; phone: string; iin: string }

export default function DoctorVisitScreen({ route, navigation }: any) {
  useNoScreenshots();
  const a: Appointment = route.params.appointment;
  const [p, setP] = useState<Patient | null>(null);
  const [state, setState] = useState(a.visit_state);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api<Patient>('GET', `/v1/doctor/patients/${a.patient!.id}`).then(setP).catch((e) => setErr(errorText(e)));
  }, [a]);

  const mark = async (s: 'in_progress' | 'no_show') => {
    try {
      await api('POST', `/v1/doctor/appointments/${a.id}/state`, { body: { state: s } });
      setState(s);
      if (s === 'in_progress') navigation.navigate('ProtocolEditor', { appointment: a });
    } catch (e) {
      showAlert('Ошибка', errorText(e));
    }
  };

  return (
    <Screen>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={{ fontSize: F.h1, fontWeight: '700', color: C.text }}>{fmtTime(a.start)}</Text>
          <Badge label={a.status} tone={statusTone(a)} />
        </Row>
        <T sub>{fmtDate(a.start)} · {a.branch.name}</T>
        <T style={{ marginTop: S.s }}>{a.services.map((s) => s.name).join(', ')}</T>
      </Card>

      <Section>Пациент</Section>
      <Card onPress={() => navigation.navigate('Patient', { id: a.patient!.id })}>
        <T bold>{p?.fio || a.patient?.fio}</T>
        {p ? <T sub small>{p.age != null ? `${yearsWord(p.age)} · ` : ''}{p.sex === 2 ? 'жен.' : 'муж.'} · ИИН {p.iin}</T> : null}
        {err ? <T small style={{ color: C.danger }}>{err}</T> : null}
        <T small style={{ color: C.primary, marginTop: S.s, fontWeight: '600' }}>Карточка и история обращений →</T>
      </Card>

      {a.questionnaire_filled ? (
        <Card style={{ backgroundColor: C.accentSoft, borderColor: C.accentSoft }}>
          <Row style={{ gap: 8 }}><Icon name="clipboard-outline" size={20} color={C.accent} /><T bold>Пациент заполнил анкету</T></Row>
          <T small sub>Жалобы, анамнез, лекарства и аллергии уже подставлены в протокол</T>
        </Card>
      ) : null}

      <AiBrief id={a.id} />

      <Section>Приём</Section>
      {a.protocol_status === 'signed' || state === 'done' ? (
        <Button title="Открыть подписанный протокол" kind="secondary" onPress={() => navigation.navigate('ProtocolEditor', { appointment: a })} />
      ) : (
        <>
          <Button title={state === 'in_progress' || a.protocol_status === 'draft' ? 'Продолжить протокол' : 'Начать приём'}
                  onPress={() => (state === 'in_progress' ? navigation.navigate('ProtocolEditor', { appointment: a }) : mark('in_progress'))} />
          {state !== 'no_show' ? (
            <Button title="Пациент не пришёл" kind="ghost" onPress={() => mark('no_show')} style={{ marginTop: S.s }} />
          ) : <T sub small style={{ marginTop: S.s }}>Отмечено: пациент не пришёл</T>}
        </>
      )}
      <KV k="Источник записи" v={a.from_app ? 'мобильное приложение' : 'регистратура / сайт'} />
    </Screen>
  );
}

interface Brief { summary: string; ask: string[]; flags: string[]; source: 'ai' | 'rules'; has_questionnaire: boolean }

// ИИ-подготовка к приёму: суть жалоб, что уточнить, на что обратить внимание — по анкете пациента
function AiBrief({ id }: { id: number }) {
  const [b, setB] = useState<Brief | null>(null);
  const [busy, setBusy] = useState(false);
  const [e, setE] = useState<string | null>(null);
  const load = async () => {
    setBusy(true); setE(null);
    try { setB(await api<Brief>('GET', `/v1/doctor/appointments/${id}/ai-brief`)); } catch (x) { setE(errorText(x)); } finally { setBusy(false); }
  };
  return (
    <Card style={{ borderColor: C.primary, borderWidth: 1.5 }}>
      <Row style={{ gap: 8 }}>
        <Icon name="sparkles" size={20} color={C.primary} />
        <T bold>ИИ-подготовка к приёму</T>
      </Row>
      {!b ? (
        <>
          <T small sub style={{ marginTop: 4 }}>Коротко о жалобах, что уточнить и на что обратить внимание — по анкете пациента</T>
          {e ? <T small style={{ color: C.danger, marginTop: S.s }}>{e}</T> : null}
          <Button title="Подготовить" icon="sparkles" small kind="secondary" loading={busy} onPress={load} style={{ marginTop: S.m }} />
        </>
      ) : (
        <>
          <T style={{ marginTop: S.s }}>{b.summary}</T>
          {b.flags.length ? (
            <>
              <Text style={{ fontSize: F.small, fontWeight: '800', color: C.brandText, marginTop: S.m }}>Обратить внимание</Text>
              {b.flags.map((x, i) => <T key={i} small style={{ marginTop: 4, color: C.brandText }}>• {x}</T>)}
            </>
          ) : null}
          {b.ask.length ? (
            <>
              <Text style={{ fontSize: F.small, fontWeight: '800', color: C.text, marginTop: S.m }}>Уточнить у пациента</Text>
              {b.ask.map((x, i) => <T key={i} small style={{ marginTop: 4 }}>• {x}</T>)}
            </>
          ) : null}
          <T small sub style={{ marginTop: S.m }}>{b.source === 'ai' ? 'Сформировано ИИ, решение принимает врач' : 'Собрано из анкеты'}</T>
        </>
      )}
    </Card>
  );
}
