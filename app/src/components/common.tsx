import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useState } from 'react';
import { Image, ImageStyle, Modal, Platform, Pressable, StyleProp, StyleSheet, Text, View } from 'react-native';
import { absUrl, api, errorText, session } from '../api/client';
import { Appointment, MedFile } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Badge, Icon, Row, tap } from '../ui/components';
import { C, F, G, num, R, S } from '../ui/theme';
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
  const fg = onDark ? '#FFFFFF' : C.text;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Клиника: ${clinicName}${many ? ', сменить' : ''}`}
        onPress={() => { if (many) { tap(); setOpen(true); } }}
        style={({ pressed }) => [s.switcher, onDark && { backgroundColor: 'rgba(255,255,255,0.12)' }, pressed && many && { opacity: 0.75 }]}
      >
        <Icon name="business" size={16} color={onDark ? C.mint : C.primary} />
        <Text style={[s.switcherName, { color: fg }]} numberOfLines={1}>{clinicName}</Text>
        {many ? <Icon name="chevron-down" size={16} color={onDark ? 'rgba(255,255,255,0.7)' : C.sub} /> : null}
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
                  <View style={[s.sheetIcon, active && { backgroundColor: C.primary }]}>
                    <Icon name="medical" size={18} color={active ? '#fff' : C.primary} />
                  </View>
                  <Text style={{ fontSize: F.body, fontWeight: '600', color: C.text, flex: 1 }}>{c.clinic_name}</Text>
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
  if (a.status_code === 4 || a.status_code === 5) return 'ok';
  if (a.status_code === 3) return 'danger';
  if (a.status_code === 2) return 'accent';
  return 'warn';
}

export function TicketCard({ a, onPress }: { a: Appointment; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Ближайший приём ${fmtDate(a.start)} в ${fmtTime(a.start)}, ${a.doctor.name}`}
      onPress={() => { tap(); onPress(); }}
      style={({ pressed }) => [s.ticketWrap, pressed && { transform: [{ scale: 0.985 }] }]}
    >
      <LinearGradient colors={G.ticket} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.ticket}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={s.ticketLabel}>Талон на приём</Text>
          <View style={s.ticketStatus}>
            <View style={[s.ticketDot, { backgroundColor: a.status_code === 4 || a.status_code === 5 ? C.mint : '#FFD166' }]} />
            <Text style={s.ticketStatusText}>{a.status}</Text>
          </View>
        </Row>
        <Text style={[s.ticketTime, num]}>{fmtTime(a.start)}</Text>
        <Text style={s.ticketDate}>{fmtDate(a.start)}</Text>

        <View style={s.perforation}>
          <View style={[s.notch, { left: -(S.xl + 15) }]} />
          <View style={s.dash} />
          <View style={[s.notch, { right: -(S.xl + 15) }]} />
        </View>

        <Text style={s.ticketDoctor} numberOfLines={1}>{a.doctor.name}</Text>
        <Text style={s.ticketMeta} numberOfLines={1}>{a.services.map((x) => x.name).join(', ')}</Text>
        <Row style={{ marginTop: S.m, justifyContent: 'space-between' }}>
          <Row style={{ gap: 6, flex: 1 }}>
            <Icon name="location-outline" size={15} color="rgba(255,255,255,0.75)" />
            <Text style={s.ticketMeta} numberOfLines={1}>{a.branch.address || a.branch.name}</Text>
          </Row>
          {a.total_cost ? <Text style={[s.ticketPrice, num]}>{money(a.total_cost)}</Text> : null}
        </Row>
      </LinearGradient>
    </Pressable>
  );
}

export function AppointmentCard({ a, onPress, showPatient }: { a: Appointment; onPress?: () => void; showPatient?: boolean }) {
  const title = showPatient && a.patient ? a.patient.fio : a.doctor.name;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress ? () => { tap(); onPress(); } : undefined}
      style={({ pressed }) => [s.appt, a.cancelled && { opacity: 0.6 }, pressed && { transform: [{ scale: 0.985 }] }]}
    >
      <View style={s.apptTime}>
        <Text style={[s.apptHour, num]}>{fmtTime(a.start)}</Text>
        {!showPatient ? <Text style={s.apptDay}>{fmtShort(a.start)}, {weekday(a.start)}</Text> : null}
      </View>
      <View style={s.apptBody}>
        <Text style={s.apptTitle} numberOfLines={1}>{title}</Text>
        <Text style={s.apptSub} numberOfLines={1}>{a.services.map((x) => x.name).join(', ')}</Text>
        <Row style={{ marginTop: 8, flexWrap: 'wrap', gap: 6 }}>
          <Badge label={a.cancelled ? 'Отменена' : a.status} tone={statusTone(a)} dot />
          {a.questionnaire_filled ? <Badge label="Анкета" tone="accent" /> : null}
          {a.protocol_status === 'signed' ? <Badge label="Заключение" tone="ok" /> : null}
          {a.protocol_status === 'draft' ? <Badge label="Черновик" tone="warn" /> : null}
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
          <Icon name={KIND_ICON[f.kind] || 'document-outline'} size={26} color={C.primary} />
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
  switcher: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', backgroundColor: C.card, borderRadius: R.pill, paddingVertical: 9, paddingHorizontal: 14, marginBottom: S.l, maxWidth: '100%' },
  switcherName: { fontSize: F.small, fontWeight: '600', flexShrink: 1 },
  backdrop: { flex: 1, backgroundColor: 'rgba(14,26,43,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.card, borderTopLeftRadius: R.l, borderTopRightRadius: R.l, padding: S.xl, paddingBottom: S.xxl * 1.5 },
  grabber: { width: 40, height: 5, borderRadius: 3, backgroundColor: C.border, alignSelf: 'center', marginBottom: S.l },
  sheetTitle: { fontSize: F.h2, fontWeight: '800', color: C.text, letterSpacing: -0.4 },
  sheetSub: { fontSize: F.small, color: C.sub, marginTop: 4, marginBottom: S.l, lineHeight: 20 },
  sheetItem: { flexDirection: 'row', alignItems: 'center', gap: S.m, padding: S.m + 2, borderRadius: 16, borderWidth: 1.5, borderColor: C.line, marginBottom: S.s },
  sheetIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: C.primarySoft, alignItems: 'center', justifyContent: 'center' },

  ticketWrap: { marginBottom: S.l, borderRadius: R.l, shadowColor: '#1C31B0', shadowOpacity: 0.28, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 6 },
  ticket: { borderRadius: R.l, padding: S.xl, overflow: 'hidden' },
  ticketLabel: { color: 'rgba(255,255,255,0.75)', fontSize: F.small, fontWeight: '500' },
  ticketStatus: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.14)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: R.pill },
  ticketDot: { width: 7, height: 7, borderRadius: 4, marginRight: 6 },
  ticketStatusText: { color: '#fff', fontSize: F.tiny, fontWeight: '600' },
  ticketTime: { color: '#fff', fontSize: 64, fontWeight: '800', letterSpacing: -3, marginTop: S.m, lineHeight: 70 },
  ticketDate: { color: 'rgba(255,255,255,0.88)', fontSize: F.h3, fontWeight: '500', marginTop: 2 },
  perforation: { height: 30, justifyContent: 'center', marginVertical: S.m },
  notch: { position: 'absolute', width: 30, height: 30, borderRadius: 15, backgroundColor: C.bg },
  dash: { borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.35)' },
  ticketDoctor: { color: '#fff', fontSize: F.h3 + 1, fontWeight: '700' },
  ticketMeta: { color: 'rgba(255,255,255,0.78)', fontSize: F.small, marginTop: 3, flexShrink: 1 },
  ticketPrice: { color: '#fff', fontSize: F.body, fontWeight: '700', marginLeft: S.m },

  appt: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderRadius: R.m, padding: S.l, marginBottom: S.s + 2, gap: S.m },
  apptTime: { width: 66, borderRightWidth: 1, borderRightColor: C.line, paddingRight: S.m },
  apptHour: { fontSize: F.h2, fontWeight: '800', color: C.text, letterSpacing: -0.8 },
  apptDay: { fontSize: F.tiny, color: C.sub, marginTop: 2 },
  apptBody: { flex: 1 },
  apptTitle: { fontSize: F.body, fontWeight: '600', color: C.text },
  apptSub: { fontSize: F.small - 1, color: C.sub, marginTop: 2 },

  gallery: { flexDirection: 'row', flexWrap: 'wrap', gap: S.m },
  tile: { width: 100 },
  tileImg: { width: 100, height: 100, borderRadius: 16, backgroundColor: '#0a0a0a' },
  tileDoc: { alignItems: 'center', justifyContent: 'center', backgroundColor: C.primarySoft },
  tileTitle: { fontSize: F.tiny, color: C.sub, marginTop: 6, lineHeight: 16 },
});
