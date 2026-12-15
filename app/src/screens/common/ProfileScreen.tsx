import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../../auth/AuthContext';
import { ClinicSwitcher } from '../../components/common';
import { Badge, Card, Icon, KV, ListRow, Row, Screen, Section, T, Title } from '../../ui/components';
import { C, F, S } from '../../ui/theme';
import { useApi } from '../../utils/useApi';
import { showAlert } from '../../platform/dialog';

function initials(fio?: string) {
  if (!fio) return '';
  return fio.split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
}

export default function ProfileScreen({ navigation }: any) {
  const { me, role, setRole, hasBothRoles, logout } = useAuth();
  const doctor = role === 'doctor';
  const profile = useApi<{ fio: string; dob: string; phone: string; iin: string; address?: string }>(
    role === 'patient' ? '/v1/patient/profile' : null,
  );
  const docRole: any = me?.roles.doctor?.[0];
  const fio = doctor ? docRole?.name : profile.data?.fio;
  const cfg = useApi<{ demo: boolean }>('/v1/public/config');

  return (
    <Screen edges={['top']}>
      <Title>Профиль</Title>
      <Card style={st.hero}>
        <Row style={{ gap: S.l }}>
          <View style={st.avatar}>
            {fio ? <Text style={st.avatarText}>{initials(fio)}</Text> : <Icon name={doctor ? 'medkit-outline' : 'person-outline'} size={26} color={C.primary} />}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={st.name} numberOfLines={2}>{fio || (doctor ? 'Кабинет врача' : 'Пациент')}</Text>
            <Text style={st.phone}>+{me?.phone}</Text>
          </View>
        </Row>
        <View style={{ marginTop: S.l }}>
          <Badge label={doctor ? 'Кабинет врача' : 'Кабинет пациента'} tone={doctor ? 'neutral' : 'primary'} dot />
        </View>
      </Card>
      <ClinicSwitcher />

      {role === 'patient' && profile.data ? (
        <Card>
          <KV icon="calendar-outline" k="Дата рождения" v={profile.data.dob} />
          <KV icon="finger-print-outline" k="ИИН" v={profile.data.iin} />
          <KV icon="call-outline" k="Телефон" v={profile.data.phone} />
          <T small sub style={{ marginTop: S.s }}>Чтобы изменить данные, обратитесь в регистратуру клиники</T>
        </Card>
      ) : null}

      <Section>Настройки</Section>
      <View style={st.group}>
        <ListRow icon="notifications-outline" title="Уведомления" onPress={() => navigation.navigate('Notifications', { role })} />
        {cfg.data?.demo ? (
          <ListRow icon="logo-whatsapp" title="Входящие WhatsApp" sub="Демо: пароль, коды и напоминания" onPress={() => navigation.navigate('Inbox')} />
        ) : null}
        {hasBothRoles ? (
          <ListRow
            icon={doctor ? 'person-outline' : 'medkit-outline'}
            title={doctor ? 'Перейти в кабинет пациента' : 'Перейти в кабинет врача'}
            onPress={() => setRole(doctor ? 'patient' : 'doctor')}
          />
        ) : null}
        <ListRow icon="log-out-outline" title="Выйти" danger onPress={() => showAlert('Выйти из аккаунта?', 'Для входа снова понадобится пароль или код', [
          { text: 'Отмена', style: 'cancel' }, { text: 'Выйти', style: 'destructive', onPress: logout }])} />
      </View>

      <Section>Как защищены данные</Section>
      <View style={st.group}>
        {Platform.OS === 'web' ? (
          <ListRow icon="key-outline" title="Сессия только в этой вкладке" sub="Закрыли вкладку — нужно войти снова" />
        ) : (
          <>
            <ListRow icon="key-outline" title="Сессия в защищённом хранилище" sub="Keychain на iPhone, Keystore на Android" />
            <ListRow icon="finger-print-outline" title="Блокировка через минуту в фоне" sub="Face ID, отпечаток или код телефона" />
            <ListRow icon="eye-off-outline" title="Скриншоты медицинских экранов запрещены" />
          </>
        )}
        <ListRow icon="document-lock-outline" title="Журнал доступа" sub="Каждый просмотр медданных записывается" />
      </View>
      <Text style={st.version}>MyDoc Mobile 1.0 · прототип хакатона</Text>
    </Screen>
  );
}

const st = StyleSheet.create({
  hero: { padding: S.xl, borderRadius: 24 },
  avatar: { width: 60, height: 60, borderRadius: 30, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: C.text, fontSize: F.h2, fontWeight: '800' },
  name: { fontSize: F.h3 + 2, fontWeight: '700', color: C.text, letterSpacing: -0.3 },
  phone: { fontSize: F.small, color: C.sub, marginTop: 3 },
  group: { backgroundColor: C.card, borderRadius: 18, overflow: 'hidden', paddingVertical: 4 },
  version: { fontSize: F.tiny, color: C.faint, textAlign: 'center', marginTop: S.xl },
});
