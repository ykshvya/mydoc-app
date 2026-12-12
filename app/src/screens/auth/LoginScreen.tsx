import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, errorText } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Button, ErrorBox, Icon, Input, T, tap } from '../../ui/components';
import { C, F, G, R, S } from '../../ui/theme';
import { normPhone } from '../../utils/format';
import { showAlert } from '../../platform/dialog';

type Mode = 'patient' | 'doctor';

export default function LoginScreen({ navigation }: any) {
  const { login, loginOtp, loginDemo } = useAuth();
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
    <View style={{ flex: 1, backgroundColor: mode === 'doctor' ? C.doctor : C.primary }}>
      <LinearGradient colors={mode === 'doctor' ? G.doctor : G.ticket} style={StyleSheet.absoluteFill} />
      <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled" bounces={false}>
            <View style={st.hero}>
              <View style={st.mark}>
                <Icon name="add" size={30} color={mode === 'doctor' ? C.doctor : C.primary} />
              </View>
              <Text style={st.wordmark}>MyDoc</Text>
              <Text style={st.tagline}>
                {mode === 'doctor'
                  ? 'Расписание, карточки пациентов и протоколы в телефоне'
                  : 'Записи, заключения и анализы из всех ваших клиник'}
              </Text>
            </View>

            <View style={st.sheet}>
              {demo ? (
                <View style={st.demo}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Icon name="flask-outline" size={18} color={C.accent} />
                    <T bold>Демо-вход для проверки</T>
                  </View>
                  <T sub small style={{ marginTop: 4 }}>Своя карта пациента в двух клиниках и запись к врачу — без регистрации и общего пароля.</T>
                  <View style={{ flexDirection: 'row', gap: S.s, marginTop: S.m }}>
                    <Button title="Войти как пациент" icon="person-outline" loading={busy} onPress={() => enterDemo('patient')} style={{ flex: 1, height: 48, paddingHorizontal: 8 }} />
                    <Button title="Войти как врач" kind="secondary" icon="medkit-outline" disabled={busy} onPress={() => enterDemo('doctor')} style={{ flex: 1, height: 48, paddingHorizontal: 8 }} />
                  </View>
                  {demoErr ? <View style={{ marginTop: S.m }}><ErrorBox text={demoErr} /></View> : null}
                </View>
              ) : null}
              <View style={st.segment} accessibilityRole="tablist">
                {(['patient', 'doctor'] as Mode[]).map((m) => (
                  <Pressable
                    key={m}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: mode === m }}
                    onPress={() => switchMode(m)}
                    style={[st.segBtn, mode === m && st.segOn]}
                  >
                    <Icon name={m === 'patient' ? 'person-outline' : 'medkit-outline'} size={17} color={mode === m ? C.text : C.sub} />
                    <Text style={[st.segText, mode === m && { color: C.text }]}>{m === 'patient' ? 'Пациент' : 'Врач'}</Text>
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
                        <Button title="Записаться" kind="secondary" onPress={() => navigation.navigate('Register')} style={{ height: 44, paddingHorizontal: 16 }} />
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
              <View style={st.secure}>
                <Icon name="shield-checkmark-outline" size={15} color={C.faint} />
                <Text style={st.secureText}>Данные защищены и хранятся в Казахстане</Text>
              </View>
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
  hero: { paddingHorizontal: S.xl + 4, paddingTop: S.xxl, paddingBottom: S.xxl + 8 },
  mark: { width: 52, height: 52, borderRadius: 16, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', marginBottom: S.l },
  wordmark: { fontSize: 46, fontWeight: '800', color: '#FFFFFF', letterSpacing: -2 },
  tagline: { fontSize: F.body, color: 'rgba(255,255,255,0.82)', marginTop: S.s, lineHeight: 23, maxWidth: 300 },
  sheet: { flex: 1, backgroundColor: C.card, borderTopLeftRadius: R.l + 4, borderTopRightRadius: R.l + 4, padding: S.xl, paddingTop: S.xl + 4, paddingBottom: S.xxl * 1.5 },
  segment: { flexDirection: 'row', backgroundColor: C.field, borderRadius: 14, padding: 4, marginBottom: S.xl },
  segBtn: { flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', height: 42, borderRadius: 11 },
  segOn: { backgroundColor: C.card, shadowColor: '#0E1A2B', shadowOpacity: 0.08, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  segText: { fontSize: F.small + 1, fontWeight: '600', color: C.sub },
  eye: { position: "absolute", right: 14, top: 46 },
  demo: { backgroundColor: C.accentSoft, borderRadius: 18, padding: S.l, marginBottom: S.xl },
  newBox: { flexDirection: 'row', alignItems: 'center', gap: S.m, backgroundColor: C.field, borderRadius: 16, padding: S.l, marginTop: S.l },
  info: { flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: C.okSoft, borderRadius: 14, padding: S.m, marginBottom: S.m },
  secure: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: S.xl },
  secureText: { fontSize: F.tiny, color: C.faint },
});
