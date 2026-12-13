import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../../auth/AuthContext';
import { Button, Card, IconBox, Screen, T, Title } from '../../ui/components';
import { C, F, S } from '../../ui/theme';

export default function RoleSelectScreen() {
  const { setRole, me, logout } = useAuth();
  return (
    <Screen edges={['top', 'bottom']}>
      <Title sub="У вас есть доступ и как у врача, и как у пациента">Выберите кабинет</Title>
      <Card onPress={() => setRole('doctor')} accessibilityLabel="Кабинет врача" style={st.card}>
        <View style={{ marginBottom: S.l }}><IconBox name="medkit-outline" /></View>
        <Text style={st.name}>Кабинет врача</Text>
        <Text style={st.sub}>{me?.roles.doctor.map((c) => c.clinic_name).join(', ')}</Text>
      </Card>
      <Card onPress={() => setRole('patient')} accessibilityLabel="Кабинет пациента" style={st.card}>
        <View style={{ marginBottom: S.l }}><IconBox name="person-outline" /></View>
        <Text style={st.name}>Кабинет пациента</Text>
        <Text style={st.sub}>{me?.roles.patient.map((c) => c.clinic_name).join(', ')}</Text>
      </Card>
      <T small sub style={{ marginTop: S.s }}>Сменить кабинет можно в профиле. Права каждой роли проверяются на сервере.</T>
      <Button title="Выйти" kind="ghost" onPress={logout} style={{ marginTop: S.xl }} />
    </Screen>
  );
}

const st = StyleSheet.create({
  card: { padding: S.xl, borderRadius: 24 },
  name: { fontSize: F.h2, fontWeight: '800', color: C.text, letterSpacing: -0.4 },
  sub: { fontSize: F.small, color: C.sub, marginTop: 4 },
});
