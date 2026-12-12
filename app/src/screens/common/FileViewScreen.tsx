import React from 'react';
import { Dimensions, Text, View } from 'react-native';
import { MedFile } from '../../api/types';
import { AuthImage, openFile } from '../../components/common';
import { useNoScreenshots } from '../../security/AppLock';
import { Badge, Button, Card, Row, Screen, T, Title } from '../../ui/components';
import { C, S } from '../../ui/theme';
import { fmtDate } from '../../utils/format';

const SOURCES: Record<string, string> = { server: 'с сервера клиники', email: 'прислан врачом по почте', app: 'загружен врачом в приложении', lab: 'лаборатория' };

export default function FileViewScreen({ route }: any) {
  useNoScreenshots();
  const f: MedFile = route.params.file;
  const w = Dimensions.get('window').width - 32;
  return (
    <Screen>
      <Title sub={`${fmtDate(f.created)}${f.source ? ' · ' + (SOURCES[f.source] || f.source) : ''}`}>{f.title}</Title>
      {f.kind === 'image' ? (
        <View style={{ backgroundColor: '#000', borderRadius: 12, overflow: 'hidden', marginBottom: S.l }}>
          <AuthImage path={f.url} style={{ width: w, height: w * 0.75 }} />
        </View>
      ) : null}
      {f.kind === 'lab' && f.content ? (
        <Card>
          {f.content.map((r, i) => (
            <Row key={i} style={{ paddingVertical: 10, borderBottomWidth: i < f.content!.length - 1 ? 0.5 : 0, borderBottomColor: C.border }}>
              <View style={{ flex: 1 }}>
                <T>{r.name}</T>
                <T sub small>норма {r.ref}</T>
              </View>
              <Text style={{ fontWeight: '700', color: r.flag ? C.danger : C.text, marginRight: 6 }}>{r.value}</Text>
              <T sub small>{r.unit}</T>
              {r.flag === 'high' ? <Badge label="↑" tone="danger" /> : r.flag === 'low' ? <Badge label="↓" tone="warn" /> : null}
            </Row>
          ))}
        </Card>
      ) : null}
      {f.kind === 'video' ? <T sub>Видео откроется в браузере телефона</T> : null}
      <Button title="Открыть / скачать" kind="secondary" onPress={() => openFile(f)} style={{ marginTop: S.m }} />
      <T small sub style={{ marginTop: S.s, color: C.faint }}>Ссылка одноразовая и действует 2 минуты</T>
    </Screen>
  );
}
