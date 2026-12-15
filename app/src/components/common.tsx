import React, { ReactNode, useEffect, useState } from 'react';
import { Image, ImageStyle, Modal, Platform, Pressable, StyleProp, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, Ellipse, Path, RadialGradient, Stop } from 'react-native-svg';
import { absUrl, api, errorText, session } from '../api/client';
import { Appointment, MedFile } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Badge, Button, Icon, IconBox, Row, tap } from '../ui/components';
import { C, F, num, R, S } from '../ui/theme';
import { fmtDate, fmtShort, fmtTime, money, weekday } from '../utils/format';
import { showAlert } from '../platform/dialog';
import { openUrl } from '../platform/openUrl';

export function AuthImage({ path, style }: { path: string; style?: StyleProp<ImageStyle> }) {
  // Браузерный <img> не умеет передавать токен в заголовке, а класть токен в URL нельзя (попадёт в логи и историю).
  // Поэтому в веб-версии картинка скачивается fetch-ем с заголовком и показывается из памяти (blob:).
  const [webUri, setWebUri] = useState<string | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'web') return undefined;
    let url: string | null = null;
    let alive = true;
    fetch(absUrl(path), { headers: session.authHeaders() })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => {
        if (b && alive) {
          url = URL.createObjectURL(b);
          setWebUri(url);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);
  if (Platform.OS === 'web') {
    return webUri ? <Image source={{ uri: webUri }} style={style} resizeMode="contain" /> : <View style={style as any} />;
  }
  return <Image source={{ uri: absUrl(path), headers: session.authHeaders() }} style={style} resizeMode="contain" />;
}

export function ClinicSwitcher({ onDark }: { onDark?: boolean }) {
  const { clinics, clinicId, clinicName, setClinic } = useAuth();
  const [open, setOpen] = useState(false);
  if (!clinics.length) return null;
  const many = clinics.length > 1;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Клиника: ${clinicName}${many ? ', сменить' : ''}`}
        onPress={() => { if (many) { tap(); setOpen(true); } }}
        hitSlop={8}
        style={({ pressed }) => [s.switcher, pressed && many && { opacity: 0.6 }]}
      >
        <Icon name="location-outline" size={16} color={C.primary} />
        <Text style={[s.switcherName, { color: onDark ? '#fff' : C.sub }]} numberOfLines={1}>{clinicName}</Text>
        {many ? <Icon name="chevron-down" size={16} color={C.sub} /> : null}
      </Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={s.backdrop} onPress={() => setOpen(false)}>
          <Pressable style={s.sheet} onPress={() => undefined}>
            <View style={s.grabber} />
            <Text style={s.sheetTitle}>Клиника</Text>
            <Text style={s.sheetSub}>Записи, документы и платежи показываются отдельно для каждой клиники</Text>
            {clinics.map((c) => {
              const active = c.clinic_id === clinicId;
              return (
                <Pressable
                  key={c.clinic_id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[s.sheetItem, active && { borderColor: C.primary, backgroundColor: C.primarySoft }]}
                  onPress={() => { tap(); setClinic(c.clinic_id); setOpen(false); }}
                >
                  <IconBox name="medical-outline" size={44} iconSize={20} />
                  <Text style={{ fontSize: F.body, fontWeight: '700', color: C.text, flex: 1 }}>{c.clinic_name}</Text>
                  {active ? <Icon name="checkmark-circle" size={22} color={C.primary} /> : null}
                </Pressable>
              );
            })}
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

export function statusTone(a: Appointment): 'ok' | 'warn' | 'danger' | 'accent' | 'neutral' {
  if (a.cancelled) return 'danger';
  if (a.status_code === 3) return 'danger';
  if (a.status_code === 4 || a.status_code === 5 || a.status_code === 2) return 'ok';
  return 'neutral';
}

// Линия пульса из логотипа — разделитель талона. Фирменный малиновый, единственный крупный розовый элемент.
export function PulseLine({ color = C.brand }: { color?: string }) {
  return (
    <Svg width="100%" height={22} viewBox="0 0 350 22" preserveAspectRatio="none" accessibilityElementsHidden importantForAccessibility="no">
      <Path d="M0 11 H155 L163 11 L169 3 L177 19 L183 6 L188 11 H350" fill="none" stroke={color} strokeWidth={1.8}
            strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// Белая карточка с мягкой голубой подсветкой изнутри (радиальные градиенты, без размытия — не тормозит)
export function GlowCard({ children, style }: { children: ReactNode; style?: any }) {
  return (
    <View style={[s.glow, style]}>
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 100" pointerEvents="none">
        <Defs>
          <RadialGradient id="g1" cx="88" cy="4" r="60" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={C.primary} stopOpacity="0.20" />
            <Stop offset="1" stopColor={C.primary} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="g2" cx="6" cy="104" r="55" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={C.primary} stopOpacity="0.13" />
            <Stop offset="1" stopColor={C.primary} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Ellipse cx="50" cy="50" rx="100" ry="100" fill="url(#g1)" />
        <Ellipse cx="50" cy="50" rx="100" ry="100" fill="url(#g2)" />
      </Svg>
      {children}
    </View>
  );
}

export function TicketCard({ a, onPress, onQuestionnaire, more }: {
  a: Appointment; onPress: () => void; onQuestionnaire?: () => void; more?: boolean;
}) {
  const paid = !!a.paid && a.paid >= a.total_cost;
  return (
    <View style={{ marginBottom: more ? S.xl : S.l }}>
      {more ? <View style={s.stack} /> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Ближайший приём ${fmtDate(a.start)} в ${fmtTime(a.start)}, ${a.doctor.name}`}
        onPress={() => { tap(); onPress(); }}
        style={({ pressed }) => [pressed && { transform: [{ scale: 0.99 }] }]}
      >
        <GlowCard>
          <View style={s.tTop}>
            <View style={{ flex: 1 }}>
              <Text style={s.tLabel}>Ближайший приём</Text>
              <Text style={[s.tTime, num]} maxFontSizeMultiplier={1.2}>{fmtTime(a.start)}</Text>
              <Text style={s.tDate} numberOfLines={1}>{fmtDate(a.start)}</Text>
            </View>
            <Badge label={paid ? 'Оплачено' : a.status} tone={paid || a.status_code === 4 ? 'ok' : 'neutral'} icon={paid ? 'checkmark' : undefined} />
          </View>
          <PulseLine />
          <View style={s.tMid}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.tDoctor} numberOfLines={2}>{a.doctor.name}</Text>
              <Text style={s.tMeta} numberOfLines={2}>{a.services.map((x) => x.name).join(', ')}</Text>
            </View>
            <View style={s.stub}>
              <Text style={s.stubLabel}>Талон</Text>
              <Text style={[s.stubNum, num]}>{`№${a.id}`}</Text>
            </View>
          </View>
          {onQuestionnaire && !a.questionnaire_filled ? (
            <View style={s.tActions}>
              <Button title="Заполнить анкету" small onPress={onQuestionnaire} style={{ flex: 1 }} />
            </View>
          ) : (
            <View style={s.tFoot}>
              <Icon name="location-outline" size={16} color={C.sub} />
              <Text style={s.tMeta} numberOfLines={1}>{a.branch.address || a.branch.name}</Text>
            </View>
          )}
        </GlowCard>
      </Pressable>
    </View>
  );
}

export function AppointmentCard({ a, onPress, showPatient }: { a: Appointment; onPress?: () => void; showPatient?: boolean }) {
  const title = showPatient && a.patient ? a.patient.fio : a.doctor.name;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress ? () => { tap(); onPress(); } : undefined}
      style={({ pressed }) => [s.appt, a.cancelled && { opacity: 0.6 }, pressed && { transform: [{ scale: 0.99 }] }]}
    >
      <View style={s.apptTime}>
        <Text style={[s.apptHour, num]}>{fmtTime(a.start)}</Text>
        {!showPatient ? <Text style={s.apptDay}>{fmtShort(a.start)}, {weekday(a.start)}</Text> : null}
      </View>
      <View style={s.apptBody}>
        <Text style={s.apptTitle} numberOfLines={1}>{title}</Text>
        <Text style={s.apptSub} numberOfLines={2}>{a.services.map((x) => x.name).join(', ')}</Text>
        <Row style={{ marginTop: 8, flexWrap: 'wrap', gap: 6 }}>
          <Badge label={a.cancelled ? 'Отменена' : a.status} tone={statusTone(a)} dot />
          {a.questionnaire_filled ? <Badge label="Анкета" tone="ok" /> : null}
          {a.protocol_status === 'signed' ? <Badge label="Заключение" tone="ok" /> : null}
          {a.protocol_status === 'draft' ? <Badge label="Черновик" tone="neutral" /> : null}
          {a.visit_state === 'no_show' ? <Badge label="Не пришёл" tone="danger" /> : null}
        </Row>
      </View>
      <Icon name="chevron-forward" size={18} color={C.faint} />
    </Pressable>
  );
}

export async function openFile(f: MedFile) {
  try {
    const { url } = await api<{ url: string }>('POST', `/v1/files/${f.id}/link`, { clinic: null });
    await openUrl(url);
  } catch (e) {
    showAlert('Не удалось открыть', errorText(e));
  }
}

const KIND_ICON: Record<string, string> = { lab: 'flask-outline', video: 'film-outline', document: 'document-text-outline' };

export function FileTile({ f, onPress }: { f: MedFile; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={f.title} onPress={() => { tap(); onPress(); }} style={({ pressed }) => [s.tile, pressed && { opacity: 0.8 }]}>
      {f.kind === 'image' ? (
        <AuthImage path={f.url} style={s.tileImg} />
      ) : (
        <View style={[s.tileImg, s.tileDoc]}>
          <Icon name={KIND_ICON[f.kind] || 'document-outline'} size={28} color={C.primary} />
        </View>
      )}
      <Text numberOfLines={2} style={s.tileTitle}>{f.title}</Text>
    </Pressable>
  );
}

export function Gallery({ files, onOpen }: { files: MedFile[]; onOpen: (f: MedFile) => void }) {
  if (!files.length) return null;
  return <View style={s.gallery}>{files.map((f) => <FileTile key={f.id} f={f} onPress={() => onOpen(f)} />)}</View>;
}

const s = StyleSheet.create({
  switcher: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', minHeight: 28, maxWidth: '100%' },
  switcherName: { fontSize: F.small + 1, fontWeight: '700', flexShrink: 1 },
  backdrop: { flex: 1, backgroundColor: 'rgba(32,40,51,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.card, borderTopLeftRadius: R.xl, borderTopRightRadius: R.xl, padding: S.xl, paddingBottom: S.xxl * 1.5 },
  grabber: { width: 40, height: 5, borderRadius: 3, backgroundColor: C.border, alignSelf: 'center', marginBottom: S.l },
  sheetTitle: { fontSize: F.h2, fontWeight: '800', color: C.text, letterSpacing: -0.4 },
  sheetSub: { fontSize: F.small, color: C.sub, marginTop: 4, marginBottom: S.l, lineHeight: 20 },
  sheetItem: { flexDirection: 'row', alignItems: 'center', gap: S.m, padding: S.m, borderRadius: R.m, borderWidth: 1.5, borderColor: C.border, marginBottom: S.s, minHeight: 64 },

  glow: { backgroundColor: C.card, borderRadius: R.l + 2, borderWidth: 1, borderColor: C.border, overflow: 'hidden' },
  stack: { position: 'absolute', left: 16, right: 16, bottom: -8, height: 40, borderRadius: R.l, backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  tTop: { flexDirection: 'row', alignItems: 'flex-start', gap: S.m, paddingHorizontal: S.xl, paddingTop: S.xl, paddingBottom: S.s + 2 },
  tLabel: { fontSize: F.small + 1, fontWeight: '700', color: C.sub },
  tTime: { fontSize: F.display, fontWeight: '800', color: C.primary, letterSpacing: -2, lineHeight: 58, marginTop: 4 },
  tDate: { fontSize: F.body, fontWeight: '600', color: C.text },
  tMid: { flexDirection: 'row', alignItems: 'center', gap: S.m + 2, paddingHorizontal: S.xl, paddingTop: S.m, paddingBottom: S.l },
  tDoctor: { fontSize: F.h3 - 1, fontWeight: '700', color: C.text },
  tMeta: { fontSize: F.small + 1, color: C.sub, marginTop: 2, flexShrink: 1, fontWeight: '500' },
  stub: { borderLeftWidth: 1.5, borderStyle: 'dashed', borderLeftColor: '#CBD3DC', paddingLeft: S.m + 2, alignItems: 'flex-end' },
  stubLabel: { fontSize: F.tiny, color: C.sub, fontWeight: '600' },
  stubNum: { fontSize: F.h3 + 1, fontWeight: '800', color: C.primary },
  tActions: { flexDirection: 'row', gap: S.s + 2, paddingHorizontal: S.xl, paddingBottom: S.xl },
  tFoot: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: S.xl, paddingBottom: S.xl, marginTop: -4 },

  appt: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderRadius: R.l, borderWidth: 1, borderColor: C.border, padding: S.l, marginBottom: S.s + 2, gap: S.m },
  apptTime: { width: 70, borderRightWidth: 1, borderRightColor: C.line, paddingRight: S.m },
  apptHour: { fontSize: F.h2, fontWeight: '800', color: C.text, letterSpacing: -0.6 },
  apptDay: { fontSize: F.tiny, color: C.sub, marginTop: 2, fontWeight: '600' },
  apptBody: { flex: 1, minWidth: 0 },
  apptTitle: { fontSize: F.body, fontWeight: '700', color: C.text },
  apptSub: { fontSize: F.small, color: C.sub, marginTop: 2 },

  gallery: { flexDirection: 'row', flexWrap: 'wrap', gap: S.m },
  tile: { width: 100 },
  tileImg: { width: 100, height: 100, borderRadius: R.m, backgroundColor: '#0a0a0a' },
  tileDoc: { alignItems: 'center', justifyContent: 'center', backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  tileTitle: { fontSize: F.tiny, color: C.sub, marginTop: 6, lineHeight: 17, fontWeight: '600' },
});
