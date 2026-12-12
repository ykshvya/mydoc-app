import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Empty, ErrorBox, Icon, Loader, Screen, T } from '../../ui/components';
import { C, F, S } from '../../ui/theme';
import { fmtDateTime } from '../../utils/format';
import { useApi } from '../../utils/useApi';

type Msg = { channel: string; text: string; at: string };

// Только на демо-стенде: у проверяющих нет доступа к тестовым номерам WhatsApp,
// поэтому сообщения, которые шлюз отправил бы через Green API, показываем здесь.
export default function InboxScreen() {
  const inbox = useApi<{ items: Msg[] }>('/v1/demo/inbox');
  return (
    <Screen refreshing={inbox.loading} onRefresh={inbox.reload}>
      <View style={st.note}>
        <Icon name="logo-whatsapp" size={18} color={C.ok} />
        <T small style={{ flex: 1, color: C.ok }}>Демо-стенд: так выглядят сообщения, которые пациент получает в WhatsApp</T>
      </View>
      {inbox.error ? <ErrorBox text={inbox.error} onRetry={inbox.reload} /> : null}
      {!inbox.data && inbox.loading ? <Loader /> : null}
      {inbox.data?.items.length === 0 ? <Empty title="Сообщений пока нет" /> : null}
      {inbox.data?.items.map((m, i) => (
        <View key={i} style={st.bubble}>
          <Text style={st.text}>{m.text}</Text>
          <Text style={st.time}>{fmtDateTime(m.at)}</Text>
        </View>
      ))}
    </Screen>
  );
}

const st = StyleSheet.create({
  note: { flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: C.okSoft, borderRadius: 14, padding: S.m, marginBottom: S.l },
  bubble: { backgroundColor: '#E7F7EE', borderRadius: 18, borderBottomLeftRadius: 6, padding: S.m + 2, marginBottom: S.s, maxWidth: '92%' },
  text: { fontSize: F.body, color: C.text, lineHeight: 22 },
  time: { fontSize: F.tiny, color: C.sub, marginTop: 4, alignSelf: 'flex-end' },
});
