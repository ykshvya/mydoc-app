import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native';
import { api, errorText } from '../../api/client';
import { Button, Card, Chip, ErrorBox, Icon, Input, Row, Screen, T, Title } from '../../ui/components';
import { C, S } from '../../ui/theme';
import { normPhone } from '../../utils/format';

export default function RegisterScreen({ navigation }: any) {
  const [clinics, setClinics] = useState<{ id: string; name: string }[]>([]);
  const [clinicId, setClinicId] = useState('');
  const [fio, setFio] = useState('');
  const [iin, setIin] = useState('');
  const [dob, setDob] = useState('');
  const [sex, setSex] = useState<1 | 2>(1);
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    api<{ items: { id: string; name: string }[] }>('GET', '/v1/public/clinics', { auth: false, clinic: null })
      .then((r) => {
        setClinics(r.items);
        if (r.items[0]) setClinicId(r.items[0].id);
      })
      .catch((e) => setErr(errorText(e)));
  }, []);

  const iinOk = /^\d{12}$/.test(iin);
  const dobOk = /^\d{4}-\d{2}-\d{2}$/.test(dob);
  const phoneOk = /^7\d{10}$/.test(normPhone(phone));
  const ready = !!clinicId && fio.trim().split(/\s+/).length >= 2 && iinOk && dobOk && phoneOk && consent;

  const submit = async () => {
    setErr(null);
    setBusy(true);
    try {
      const r = await api('POST', '/v1/auth/register', {
        auth: false, clinic: null,
        body: { clinic_id: clinicId, fio: fio.trim(), iin, dob, sex, phone: normPhone(phone), consent },
      });
      setDone(`${r.message}: ${r.phone_hint}`);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Screen>
        <Title sub={done}>Готово</Title>
        <Button title="Ко входу" onPress={() => navigation.goBack()} />
      </Screen>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen>
        <Title sub="Создадим карту в клинике и пришлём пароль в WhatsApp">Первая запись</Title>
        <T sub small style={{ marginBottom: S.s }}>Клиника</T>
        <Row style={{ flexWrap: 'wrap', marginBottom: S.m }}>
          {clinics.map((c) => <Chip key={c.id} label={c.name} active={clinicId === c.id} onPress={() => setClinicId(c.id)} />)}
        </Row>
        <Input label="ФИО" value={fio} onChangeText={setFio} placeholder="Фамилия Имя Отчество" autoCapitalize="words" />
        <Input label="ИИН" value={iin} onChangeText={(v) => setIin(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={12}
               error={iin && !iinOk ? '12 цифр' : null} hint="Основной идентификатор в медицинской базе" />
        <Input label="Дата рождения" value={dob} onChangeText={setDob} placeholder="ГГГГ-ММ-ДД" maxLength={10}
               keyboardType="numbers-and-punctuation" error={dob && !dobOk ? 'Формат ГГГГ-ММ-ДД' : null} />
        <T sub small style={{ marginBottom: S.s }}>Пол</T>
        <Row style={{ marginBottom: S.m }}>
          <Chip label="Мужской" active={sex === 1} onPress={() => setSex(1)} />
          <Chip label="Женский" active={sex === 2} onPress={() => setSex(2)} />
        </Row>
        <Input label="Номер WhatsApp" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+7 701 000 00 00" />
        <Card>
          <Pressable style={st.consent} onPress={() => setConsent(!consent)}>
            <View style={[st.box, consent && { backgroundColor: C.primary, borderColor: C.primary }]}>
              {consent ? <Icon name="checkmark" size={16} color="#fff" /> : null}
            </View>
            <T small style={{ flex: 1 }}>
              Даю согласие на сбор и обработку персональных данных в соответствии с Законом РК «О персональных данных и их защите»
            </T>
          </Pressable>
        </Card>
        {err ? <ErrorBox text={err} /> : null}
        <Button title="Получить пароль" disabled={!ready} loading={busy} onPress={submit} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  consent: { flexDirection: 'row', gap: S.m, alignItems: 'flex-start' },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
});
