import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, errorText } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Button, ErrorBox, Icon, IconBox, Input, T, tap } from '../../ui/components';
import { C, F, R, S } from '../../ui/theme';
import { normPhone } from '../../utils/format';
import { showAlert } from '../../platform/dialog';

type Mode = 'patient' | 'doctor';

export default function LoginScreen({ navigation }: any) {
  const { login, loginOtp, loginDemo } = useAuth();
  const narrow = useWindowDimensions().width < 360;
  const [demo, setDemo] = useState(false);
  const [demoErr, setDemoErr] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('patient');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [code, setCode] = useState('');
  const [useOtp, setUseOtp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    api<{ demo: boolean }>('GET', '/v1/public/config', { auth: false, clinic: null })
      .then((c) => setDemo(!!c.demo))
      .catch(() => undefined);
  }, []);

  const p = normPhone(phone);
  const phoneOk = /^7\d{10}$/.test(p);

  const run = async (fn: () => Promise<void>) => {
    setErr(null);
    setInfo(null);
    setBusy(true);
    try { await fn(); } catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  };

  const switchMode = (m: Mode) => {
    tap();
    setMode(m);
    setUseOtp(false);
    setOtpSent(false);
    setErr(null);
    setInfo(null);
  };

  // Демо-стенд для жюри: у каждого проверяющего своя карта пациента, пароль не нужен
  const enterDemo = async (r: Mode) => {
    setDemoErr(null);
    setBusy(true);
    try {
      const d = await loginDemo(r);
      if (r === 'patient') {
        showAlert('Ваша демо-карта', `${d.name}\nНомер: +${d.phone}\nПароль: ${d.password}\n\n`
          + 'Пароль и все сообщения из WhatsApp — в Профиле, раздел «Входящие WhatsApp».');
      }
    } catch (e) {
      setDemoErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const requestPassword = () => run(async () => {
    const r = await api('POST', '/v1/auth/request-password', { body: { phone: p }, auth: false, clinic: null });
    setInfo(r.message);
  });

  const requestOtp = () => run(async () => {
    const r = await api('POST', '/v1/auth/otp/request', { body: { phone: p }, auth: false, clinic: null });
    setOtpSent(true);
    setInfo(r.message);
  });

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, paddingBottom: S.xxl }} keyboardShouldPersistTaps="handled">
            <View style={st.hero}>
              <View style={st.brandRow}>
                <IconBox name="heart-outline" color={C.brand} size={56} iconSize={30} />
                <View>
                  <Text style={st.wordmark}>MyDoc</Text>
                  <Text style={st.brandSub}>MEDICAL SYSTEM</Text>
                </View>
              </View>
              <Text style={st.tagline} accessibilityRole="header">
                {mode === 'doctor' ? 'Расписание, пациенты и протоколы в телефоне' : 'Записи, заключения и анализы в одном месте'}
              </Text>
            </View>

            {demo ? (
              <View style={st.demo}>
                <T bold>Демо-вход для проверки</T>
                <T sub small style={{ marginTop: 4 }}>Своя карта пациента и запись к врачу — без регистрации</T>
                <View style={{ flexDirection: 'row', gap: S.s + 2, marginTop: S.m }}>
                  <Button title="Пациент" kind="light" small loading={busy} onPress={() => enterDemo('patient')} style={{ flex: 1 }} />
                  <Button title="Врач" kind="light" small disabled={busy} onPress={() => enterDemo('doctor')} style={{ flex: 1 }} />
                </View>
                {demoErr ? <View style={{ marginTop: S.m }}><ErrorBox text={demoErr} /></View> : null}
              </View>
            ) : null}
            <View style={st.sheet}>
              <View style={st.segment} accessibilityRole="tablist">
                {(['patient', 'doctor'] as Mode[]).map((m) => (
                  <Pressable
                    key={m}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: mode === m }}
                    onPress={() => switchMode(m)}
                    style={[st.segBtn, mode === m && st.segOn]}
                  >
                    <Icon name={m === 'patient' ? 'person-outline' : 'medkit-outline'} size={19} color={mode === m ? C.primary : C.sub} />
                    <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={[st.segText, narrow && { fontSize: F.small }, mode === m && { color: C.text }]}>{m === 'patient' ? 'Я пациент' : 'Я врач'}</Text>
                  </Pressable>
                ))}
              </View>

              <Input
                label="Номер WhatsApp"
                icon="logo-whatsapp"
                placeholder="+7 701 000 00 00"
                keyboardType="phone-pad"
                autoComplete="tel"
                textContentType="telephoneNumber"
                value={phone}
                onChangeText={setPhone}
              />

              {mode === 'doctor' && useOtp ? (
                <>
                  {otpSent ? (
                    <Input label="Код из WhatsApp" icon="keypad-outline" keyboardType="number-pad" maxLength={6}
                           value={code} onChangeText={setCode} textContentType="oneTimeCode" autoComplete="one-time-code"
                           hint="6 цифр, действует 5 минут" />
                  ) : null}
                  {err ? <ErrorBox text={err} /> : null}
                  {info ? <InfoLine text={info} /> : null}
                  {otpSent ? (
                    <Button title="Войти" loading={busy} disabled={code.length !== 6} onPress={() => run(() => loginOtp(p, code))} />
                  ) : (
                    <Button title="Получить код" icon="logo-whatsapp" loading={busy} disabled={!phoneOk} onPress={requestOtp} />
                  )}
                  <Button title="Войти по паролю" kind="ghost" onPress={() => { setUseOtp(false); setOtpSent(false); }} style={{ marginTop: S.s }} />
                </>
              ) : (
                <>
                  <View>
                    <Input label="Пароль" icon="lock-closed-outline" secureTextEntry={!showPw} value={password}
                           onChangeText={setPassword} textContentType="password" autoComplete="password" />
                    <Pressable accessibilityLabel={showPw ? 'Скрыть пароль' : 'Показать пароль'} onPress={() => setShowPw(!showPw)}
                               hitSlop={10} style={st.eye}>
                      <Icon name={showPw ? 'eye-off-outline' : 'eye-outline'} size={20} color={C.faint} />
                    </Pressable>
                  </View>
                  {err ? <ErrorBox text={err} /> : null}
                  {info ? <InfoLine text={info} /> : null}
                  <Button title="Войти" loading={busy} disabled={!phoneOk || !password} onPress={() => run(() => login(p, password))} />
                  {mode === 'patient' ? (
                    <>
                      <Button title="Получить пароль в WhatsApp" kind="ghost" disabled={!phoneOk || busy} onPress={requestPassword} style={{ marginTop: S.xs }} />
                      <View style={st.newBox}>
                        <View style={{ flex: 1 }}>
                          <T bold>Впервые в клинике?</T>
                          <T sub small>Создадим карту и пришлём пароль</T>
                        </View>
                        <Button title="Записаться" kind="secondary" small onPress={() => navigation.navigate('Register')} />
                      </View>
                    </>
                  ) : (
                    <>
                      <Button title="Войти по коду из WhatsApp" kind="ghost" icon="logo-whatsapp" onPress={() => setUseOtp(true)} style={{ marginTop: S.xs }} />
                      <T sub small style={{ textAlign: 'center', marginTop: S.m }}>Пароль врача выдаёт главный управляющий клиники</T>
                    </>
                  )}
                </>
              )}
            </View>
            <View style={st.secure}>
              <Icon name="shield-checkmark-outline" size={16} color={C.sub} />
              <Text style={st.secureText}>Данные защищены и хранятся в Казахстане</Text>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

function InfoLine({ text }: { text: string }) {
  return (
    <View style={st.info}>
      <Icon name="checkmark-circle" size={18} color={C.ok} />
      <Text style={{ flex: 1, color: C.ok, fontSize: F.small, lineHeight: 20 }}>{text}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  hero: { paddingHorizontal: S.xl + 4, paddingTop: S.xl, paddingBottom: S.xl },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: S.m },
  wordmark: { fontSize: 30, fontWeight: '800', color: C.text, letterSpacing: -0.8, lineHeight: 34 },
  brandSub: { fontSize: F.tiny, fontWeight: '700', color: C.primary, letterSpacing: 1.4, marginTop: 2 },
  tagline: { fontSize: 26, fontWeight: '800', color: C.text, marginTop: S.xl, lineHeight: 32, letterSpacing: -0.5 },
  sheet: { marginHorizontal: S.xl, backgroundColor: C.card, borderRadius: R.l + 2, borderWidth: 1, borderColor: C.border, padding: S.l + 2 },
  segment: { flexDirection: 'row', backgroundColor: C.bg, borderRadius: R.m, padding: 4, marginBottom: S.l },
  segBtn: { flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', height: 48, borderRadius: 13, paddingHorizontal: 6 },
  segOn: { backgroundColor: C.card, shadowColor: '#202833', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segText: { fontSize: F.body, fontWeight: '700', color: C.sub, flexShrink: 1 },
  eye: { position: 'absolute', right: 14, top: 40, width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  demo: { backgroundColor: C.primarySoft, borderRadius: R.l, padding: S.l, marginHorizontal: S.xl, marginBottom: S.m },
  newBox: { flexDirection: 'row', alignItems: 'center', gap: S.m, backgroundColor: C.bg, borderRadius: R.m, padding: S.m + 2, marginTop: S.m },
  info: { flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: C.okSoft, borderRadius: 14, padding: S.m, marginBottom: S.m },
  secure: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: S.xl, paddingHorizontal: S.xl },
  secureText: { fontSize: F.small, color: C.sub, fontWeight: '600', flexShrink: 1, textAlign: 'center' },
});
