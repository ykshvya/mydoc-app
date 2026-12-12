import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { ReactNode, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
  ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { C, F, R, S } from './theme';

export const tap = (kind: 'light' | 'medium' | 'success' = 'light') => {
  if (Platform.OS === 'web') return;
  const p = kind === 'success'
    ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    : Haptics.impactAsync(kind === 'medium' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
  p.catch(() => undefined);
};

export function Icon({ name, size = 20, color = C.text, style }: { name: string; size?: number; color?: string; style?: any }) {
  return <Ionicons name={name as any} size={size} color={color} style={style} />;
}

export function Screen({
  children, scroll = true, refreshing, onRefresh, padded = true, edges = ['bottom'], bg = C.bg,
}: {
  children: ReactNode; scroll?: boolean; refreshing?: boolean; onRefresh?: () => void; padded?: boolean;
  edges?: ('top' | 'bottom')[]; bg?: string;
}) {
  const inner = padded ? { paddingHorizontal: S.l + 4, paddingTop: S.m, paddingBottom: S.xxl * 2 } : undefined;
  return (
    <SafeAreaView style={[st.screen, { backgroundColor: bg }]} edges={edges}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={inner}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={C.primary} /> : undefined}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1 }, inner]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function Card({ children, style, onPress, accessibilityLabel }: {
  children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; accessibilityLabel?: string;
}) {
  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={() => { tap(); onPress(); }}
        style={({ pressed }) => [st.card, style, pressed && { transform: [{ scale: 0.985 }], opacity: 0.92 }]}
      >
        {children}
      </Pressable>
    );
  }
  return <View style={[st.card, style]}>{children}</View>;
}

export function Title({ children, sub, right }: { children: ReactNode; sub?: string; right?: ReactNode }) {
  return (
    <View style={st.titleRow}>
      <View style={{ flex: 1 }}>
        <Text style={st.h1} accessibilityRole="header">{children}</Text>
        {sub ? <Text style={st.titleSub}>{sub}</Text> : null}
      </View>
      {right}
    </View>
  );
}

export function Section({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <View style={st.sectionRow}>
      <Text style={st.section} accessibilityRole="header">{children}</Text>
      {action}
    </View>
  );
}

export function T({ children, style, sub, small, bold, numberOfLines }: {
  children: ReactNode; style?: any; sub?: boolean; small?: boolean; bold?: boolean; numberOfLines?: number;
}) {
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[{
        color: sub ? C.sub : C.text, fontSize: small ? F.small : F.body,
        fontWeight: bold ? '600' : '400', lineHeight: small ? 20 : 23,
      }, style]}
    >
      {children}
    </Text>
  );
}

type BtnKind = 'primary' | 'secondary' | 'ghost' | 'danger' | 'light' | 'clear';

export function Button({ title, onPress, kind = 'primary', loading, disabled, style, icon }: {
  title: string; onPress: () => void; kind?: BtnKind; loading?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>; icon?: string;
}) {
  const bg = { primary: C.primary, secondary: C.primarySoft, ghost: 'transparent', danger: C.dangerSoft, light: '#FFFFFF', clear: 'transparent' }[kind];
  const fg = { primary: '#FFFFFF', secondary: C.primaryDark, ghost: C.primary, danger: C.danger, light: C.primaryDark, clear: '#FFFFFF' }[kind];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!(disabled || loading), busy: !!loading }}
      disabled={disabled || loading}
      onPress={() => { tap(kind === 'primary' ? 'medium' : 'light'); onPress(); }}
      style={({ pressed }) => [
        st.btn, { backgroundColor: bg },
        disabled && { opacity: 0.4 },
        pressed && { transform: [{ scale: 0.98 }], opacity: 0.88 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {icon ? <Icon name={icon} size={19} color={fg} /> : null}
          <Text style={{ color: fg, fontSize: F.body, fontWeight: '600', letterSpacing: -0.1 }}>{title}</Text>
        </View>
      )}
    </Pressable>
  );
}

export function IconButton({ icon, onPress, badge, label, tone = 'default' }: {
  icon: string; onPress: () => void; badge?: number; label: string; tone?: 'default' | 'onDark';
}) {
  const dark = tone === 'onDark';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={() => { tap(); onPress(); }}
      style={({ pressed }) => [st.iconBtn, dark && { backgroundColor: 'rgba(255,255,255,0.12)' }, pressed && { opacity: 0.7 }]}
    >
      <Icon name={icon} size={22} color={dark ? '#FFFFFF' : C.text} />
      {badge ? (
        <View style={st.dotBadge}><Text style={st.dotBadgeText}>{badge > 9 ? '9+' : badge}</Text></View>
      ) : null}
    </Pressable>
  );
}

export function Input({ label, error, hint, icon, ...props }: TextInputProps & { label?: string; error?: string | null; hint?: string; icon?: string }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ marginBottom: S.l }}>
      {label ? <Text style={st.label}>{label}</Text> : null}
      <View style={[
        st.inputWrap,
        props.multiline && { alignItems: 'flex-start', minHeight: 96, paddingTop: 12 },
        focus && { borderColor: C.primary, backgroundColor: '#FFFFFF' },
        error ? { borderColor: C.danger, backgroundColor: '#FFFFFF' } : null,
        props.editable === false && { opacity: 0.7 },
      ]}>
        {icon ? <Icon name={icon} size={18} color={focus ? C.primary : C.faint} style={{ marginRight: 10, marginTop: props.multiline ? 2 : 0 }} /> : null}
        <TextInput
          placeholderTextColor={C.faint}
          {...props}
          onFocus={(e: any) => { setFocus(true); props.onFocus?.(e); }}
          onBlur={(e: any) => { setFocus(false); props.onBlur?.(e); }}
          style={[st.input, props.multiline && { textAlignVertical: 'top', minHeight: 72 }, props.style]}
        />
      </View>
      {error ? <Text style={st.err}>{error}</Text> : hint ? <Text style={st.hint}>{hint}</Text> : null}
    </View>
  );
}

export function Chip({ label, active, onPress, tone, sub }: { label: string; active?: boolean; onPress?: () => void; tone?: 'accent'; sub?: string }) {
  const on = tone === 'accent' ? C.ink : C.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      onPress={onPress ? () => { tap(); onPress(); } : undefined}
      style={({ pressed }) => [st.chip, active ? { backgroundColor: on, borderColor: on } : null, pressed && { opacity: 0.8 }]}
    >
      {sub ? <Text style={{ color: active ? 'rgba(255,255,255,0.75)' : C.faint, fontSize: F.tiny, fontWeight: '500', marginBottom: 1 }}>{sub}</Text> : null}
      <Text style={{ color: active ? '#fff' : C.text, fontSize: F.small, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

type Tone = 'neutral' | 'ok' | 'warn' | 'danger' | 'accent' | 'primary';
const TONES: Record<Tone, [string, string]> = {
  neutral: [C.line, C.sub], ok: [C.okSoft, C.ok], warn: [C.warnSoft, C.warn], danger: [C.dangerSoft, C.danger],
  accent: [C.accentSoft, C.accent], primary: [C.primarySoft, C.primaryDark],
};

export function Badge({ label, tone = 'neutral', dot }: { label: string; tone?: Tone; dot?: boolean }) {
  const [bg, fg] = TONES[tone];
  return (
    <View style={[st.badge, { backgroundColor: bg }]}>
      {dot ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: fg, marginRight: 6 }} /> : null}
      <Text style={{ color: fg, fontSize: F.tiny, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center' }, style]}>{children}</View>;
}

export function KV({ k, v, icon }: { k: string; v?: ReactNode; icon?: string }) {
  if (v === undefined || v === null || v === '') return null;
  return (
    <View style={st.kv}>
      {icon ? <View style={st.kvIcon}><Icon name={icon} size={17} color={C.primary} /></View> : null}
      <View style={{ flex: 1 }}>
        <Text style={st.kvK}>{k}</Text>
        {typeof v === 'string' || typeof v === 'number' ? <Text style={st.kvV}>{v}</Text> : v}
      </View>
    </View>
  );
}

export function ListRow({ icon, title, sub, onPress, danger, right }: {
  icon: string; title: string; sub?: string; onPress?: () => void; danger?: boolean; right?: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress ? () => { tap(); onPress(); } : undefined}
      style={({ pressed }) => [st.listRow, pressed && { backgroundColor: C.field }]}
    >
      <View style={[st.listIcon, danger && { backgroundColor: C.dangerSoft }]}>
        <Icon name={icon} size={19} color={danger ? C.danger : C.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: F.body, fontWeight: '500', color: danger ? C.danger : C.text }}>{title}</Text>
        {sub ? <Text style={{ fontSize: F.tiny + 1, color: C.sub, marginTop: 2 }}>{sub}</Text> : null}
      </View>
      {right ?? (onPress ? <Icon name="chevron-forward" size={18} color={C.faint} /> : null)}
    </Pressable>
  );
}

export function Loader({ text }: { text?: string }) {
  return (
    <View style={st.center}>
      <ActivityIndicator color={C.primary} />
      {text ? <Text style={[st.titleSub, { marginTop: S.m }]}>{text}</Text> : null}
    </View>
  );
}

export function ErrorBox({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <View style={st.errBox} accessibilityRole="alert">
      <Icon name="alert-circle" size={20} color={C.danger} />
      <Text style={{ color: C.danger, fontSize: F.small, flex: 1, lineHeight: 20 }}>{text}</Text>
      {onRetry ? (
        <Pressable onPress={onRetry} hitSlop={8}><Text style={{ color: C.danger, fontWeight: '700' }}>Повторить</Text></Pressable>
      ) : null}
    </View>
  );
}

export function Empty({ title, text, action, icon = 'calendar-clear-outline' }: { title: string; text?: string; action?: ReactNode; icon?: string }) {
  return (
    <View style={[st.card, { alignItems: 'center', paddingVertical: S.xxl }]}>
      <View style={st.emptyIcon}><Icon name={icon} size={26} color={C.primary} /></View>
      <Text style={{ fontSize: F.h3, fontWeight: '700', color: C.text, marginTop: S.l }}>{title}</Text>
      {text ? <Text style={[st.titleSub, { textAlign: 'center', marginTop: S.s, maxWidth: 280 }]}>{text}</Text> : null}
      {action ? <View style={{ marginTop: S.xl, alignSelf: 'stretch' }}>{action}</View> : null}
    </View>
  );
}

export function Divider() {
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: C.border, marginVertical: S.m }} />;
}

export const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  card: { backgroundColor: C.card, borderRadius: R.m, padding: S.l + 2, marginBottom: S.m },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: S.xl, marginTop: S.s },
  h1: { fontSize: F.h1, fontWeight: '800', color: C.text, letterSpacing: -0.8 },
  titleSub: { fontSize: F.small, color: C.sub, marginTop: 4, lineHeight: 20 },
  sectionRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: S.xl, marginBottom: S.m },
  section: { fontSize: F.h3 + 1, fontWeight: '700', color: C.text, letterSpacing: -0.3 },
  btn: { height: 54, borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: S.xl },
  iconBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  dotBadge: { position: 'absolute', top: 6, right: 5, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderWidth: 2, borderColor: C.card },
  dotBadgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  label: { fontSize: F.small, color: C.sub, marginBottom: 8, fontWeight: '500' },
  inputWrap: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.field, borderWidth: 1.5, borderColor: 'transparent', borderRadius: 14, paddingHorizontal: 14, minHeight: 52 },
  input: { flex: 1, fontSize: F.body, color: C.text, paddingVertical: 12 },
  err: { color: C.danger, fontSize: F.small, marginTop: 6 },
  hint: { color: C.faint, fontSize: F.small, marginTop: 6 },
  chip: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: R.pill, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, marginRight: S.s, marginBottom: S.s, alignItems: 'center' },
  badge: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8, alignSelf: 'flex-start' },
  kv: { flexDirection: 'row', alignItems: 'flex-start', gap: S.m, paddingVertical: 11 },
  kvIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: C.primarySoft, alignItems: 'center', justifyContent: 'center' },
  kvK: { fontSize: F.tiny + 1, color: C.sub, marginBottom: 2 },
  kvV: { fontSize: F.body, color: C.text, lineHeight: 22, fontWeight: '500' },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: S.m, paddingVertical: 12, paddingHorizontal: S.l, minHeight: 60 },
  listIcon: { width: 36, height: 36, borderRadius: 11, backgroundColor: C.primarySoft, alignItems: 'center', justifyContent: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: S.xl, minHeight: 200 },
  errBox: { flexDirection: 'row', alignItems: 'center', gap: S.s + 2, backgroundColor: C.dangerSoft, borderRadius: 14, padding: S.m + 2, marginBottom: S.m },
  emptyIcon: { width: 60, height: 60, borderRadius: 20, backgroundColor: C.primarySoft, alignItems: 'center', justifyContent: 'center' },
});
