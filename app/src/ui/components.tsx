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
  useWindowDimensions,
  View,
  ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { C, F, H, R, S } from './theme';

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
  children, scroll = true, refreshing, onRefresh, padded = true, edges = ['bottom'], bg = C.bg, scrollRef,
}: {
  children: ReactNode; scroll?: boolean; scrollRef?: any; refreshing?: boolean; onRefresh?: () => void; padded?: boolean;
  edges?: ('top' | 'bottom')[]; bg?: string;
}) {
  // снизу запас под плавающее меню, чтобы последний элемент не прятался под ним
  const inner = padded ? { paddingHorizontal: S.xl, paddingTop: S.m, paddingBottom: 120 } : undefined;
  return (
    <SafeAreaView style={[st.screen, { backgroundColor: bg }]} edges={edges}>
      {scroll ? (
        <ScrollView
          ref={scrollRef}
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
        fontWeight: bold ? '700' : '500', lineHeight: small ? 20 : 23,
      }, style]}
    >
      {children}
    </Text>
  );
}

type BtnKind = 'primary' | 'secondary' | 'ghost' | 'danger' | 'light' | 'clear';

const BTN: Record<BtnKind, { bg: string; fg: string; border?: string }> = {
  primary: { bg: C.primary, fg: '#FFFFFF' },
  secondary: { bg: C.primarySoft, fg: C.primaryDark },
  ghost: { bg: 'transparent', fg: C.primaryDark },
  danger: { bg: C.card, fg: C.danger, border: C.border },
  light: { bg: C.card, fg: C.text, border: C.border },
  clear: { bg: 'rgba(255,255,255,0.16)', fg: '#FFFFFF' },
};

// Кнопка всегда одной высоты, подпись в одну строку и по центру: на узком экране шрифт чуть уменьшается, а не переносится
export function Button({ title, onPress, kind = 'primary', loading, disabled, style, icon, small }: {
  title: string; onPress: () => void; kind?: BtnKind; loading?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>; icon?: string; small?: boolean;
}) {
  const k = BTN[kind];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!(disabled || loading), busy: !!loading }}
      disabled={disabled || loading}
      onPress={() => { tap(kind === 'primary' ? 'medium' : 'light'); onPress(); }}
      style={({ pressed }) => [
        st.btn,
        { backgroundColor: k.bg, height: small ? H.buttonSm : H.button },
        k.border ? { borderWidth: 1.5, borderColor: k.border } : null,
        kind === 'ghost' && { height: small ? 40 : 48 },
        disabled && { opacity: 0.45 },
        pressed && { transform: [{ scale: 0.98 }], opacity: 0.9 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={k.fg} />
      ) : (
        <View style={st.btnInner}>
          {icon ? <Icon name={icon} size={20} color={k.fg} /> : null}
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
            maxFontSizeMultiplier={1.3}
            style={[st.btnText, { color: k.fg, fontSize: small ? F.body : 17 }]}
          >
            {title}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

// Иконка в белом квадрате с тонкой рамкой — единый вид для списков, плиток и карточек
export function IconBox({ name, color = C.primary, size = H.icon, iconSize = 22 }: { name: string; color?: string; size?: number; iconSize?: number }) {
  return (
    <View style={[st.iconBox, { width: size, height: size, borderRadius: Math.round(size / 3) }]}>
      <Icon name={name} size={iconSize} color={color} />
    </View>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  // на узких экранах (и в вебе, где нет adjustsFontSizeToFit) шрифт меньше, чтобы подписи не обрезались
  const narrow = useWindowDimensions().width < 360;
  return (
    <View style={st.seg} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} accessibilityRole="tab" accessibilityState={{ selected: on }}
                     onPress={() => { tap(); onChange(o.value); }} style={[st.segBtn, on && st.segOn]}>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} maxFontSizeMultiplier={1.3}
                  style={[st.segText, narrow && { fontSize: F.small }, on && { color: C.text }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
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
      style={({ pressed }) => [st.iconBtn, dark && { backgroundColor: 'rgba(255,255,255,0.12)', borderColor: 'transparent' }, pressed && { opacity: 0.7 }]}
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
        focus && { borderColor: C.primary, backgroundColor: C.card },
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
  const on = C.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      onPress={onPress ? () => { tap(); onPress(); } : undefined}
      style={({ pressed }) => [st.chip, active ? { backgroundColor: on, borderColor: on } : null, pressed && { opacity: 0.8 }]}
    >
      {sub ? <Text style={{ color: active ? 'rgba(255,255,255,0.85)' : C.sub, fontSize: F.tiny, fontWeight: '600', marginBottom: 1 }}>{sub}</Text> : null}
      <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ color: active ? '#fff' : C.text, fontSize: F.body, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}

type Tone = 'neutral' | 'ok' | 'warn' | 'danger' | 'accent' | 'primary';
const TONES: Record<Tone, [string, string]> = {
  neutral: [C.bg, C.sub], ok: [C.okSoft, C.ok], warn: [C.warnSoft, C.warn], danger: [C.dangerSoft, C.danger],
  accent: [C.accentSoft, C.accent], primary: [C.primarySoft, C.primaryDark],
};

export function Badge({ label, tone = 'neutral', dot, icon }: { label: string; tone?: Tone; dot?: boolean; icon?: string }) {
  const [bg, fg] = TONES[tone];
  return (
    <View style={[st.badge, { backgroundColor: bg }]}>
      {dot ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: fg, marginRight: 6 }} /> : null}
      {icon ? <Icon name={icon} size={15} color={fg} style={{ marginRight: 4 }} /> : null}
      <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ color: fg, fontSize: F.tiny, fontWeight: '700' }}>{label}</Text>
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
      {icon ? <IconBox name={icon} size={36} iconSize={18} /> : null}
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
      <IconBox name={icon} size={40} iconSize={20} color={danger ? C.danger : C.primary} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: F.body, fontWeight: '700', color: danger ? C.danger : C.text }}>{title}</Text>
        {sub ? <Text numberOfLines={2} style={{ fontSize: F.small, color: C.sub, marginTop: 2, lineHeight: 19 }}>{sub}</Text> : null}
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
        <Pressable accessibilityRole="button" onPress={onRetry} hitSlop={10}><Text style={{ color: C.danger, fontWeight: '800', fontSize: F.small }}>Повторить</Text></Pressable>
      ) : null}
    </View>
  );
}

export function Empty({ title, text, action, icon = 'calendar-clear-outline' }: { title: string; text?: string; action?: ReactNode; icon?: string }) {
  return (
    <View style={[st.card, { alignItems: 'center', paddingVertical: S.xxl }]}>
      <IconBox name={icon} size={60} iconSize={26} />
      <Text style={{ fontSize: F.h3, fontWeight: '800', color: C.text, marginTop: S.l, textAlign: 'center' }}>{title}</Text>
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
  card: { backgroundColor: C.card, borderRadius: R.l, borderWidth: 1, borderColor: C.border, padding: S.l + 2, marginBottom: S.m },
  titleRow: { flexDirection: 'row', alignItems: 'center', marginBottom: S.l, marginTop: S.s, gap: S.m },
  h1: { fontSize: F.h1, fontWeight: '800', color: C.text, letterSpacing: -0.6 },
  titleSub: { fontSize: F.small, color: C.sub, marginTop: 4, lineHeight: 20, fontWeight: '600' },
  sectionRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: S.xl, marginBottom: S.m, paddingHorizontal: 2 },
  section: { fontSize: F.h3 + 1, fontWeight: '800', color: C.text, letterSpacing: -0.3, flexShrink: 1 },
  btn: { borderRadius: R.m, alignItems: 'center', justifyContent: 'center', paddingHorizontal: S.l + 2 },
  btnInner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, maxWidth: '100%' },
  btnText: { fontWeight: '700', letterSpacing: -0.1, flexShrink: 1, textAlign: 'center' },
  iconBox: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  seg: { flexDirection: 'row', backgroundColor: '#E6EBF0', borderRadius: R.m, padding: 4, marginBottom: S.l },
  segBtn: { flex: 1, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  segOn: { backgroundColor: C.card, shadowColor: '#202833', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segText: { fontSize: F.body, fontWeight: '700', color: C.sub },
  iconBtn: { width: H.icon, height: H.icon, borderRadius: R.m, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  dotBadge: { position: 'absolute', top: 6, right: 6, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.brand, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderWidth: 2, borderColor: C.card },
  dotBadgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  label: { fontSize: F.small + 1, color: C.text, marginBottom: 8, fontWeight: '700' },
  inputWrap: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.field, borderWidth: 1.5, borderColor: C.border, borderRadius: R.m, paddingHorizontal: 16, minHeight: H.input },
  input: { flex: 1, fontSize: 17, color: C.text, paddingVertical: 14, fontWeight: '600' },
  err: { color: C.danger, fontSize: F.small, marginTop: 6, fontWeight: '600' },
  hint: { color: C.sub, fontSize: F.small, marginTop: 6 },
  chip: { minHeight: 44, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 14, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, marginRight: S.s, marginBottom: S.s, alignItems: 'center', justifyContent: 'center' },
  badge: { flexDirection: 'row', alignItems: 'center', height: 28, paddingHorizontal: 10, borderRadius: 9, alignSelf: 'flex-start' },
  kv: { flexDirection: 'row', alignItems: 'center', gap: S.m, paddingVertical: 10 },
  kvK: { fontSize: F.small, color: C.sub, marginBottom: 2, fontWeight: '600' },
  kvV: { fontSize: F.body, color: C.text, lineHeight: 22, fontWeight: '700' },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: S.m, paddingVertical: 12, paddingHorizontal: S.l, minHeight: 64, backgroundColor: C.card },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: S.xl, minHeight: 200 },
  errBox: { flexDirection: 'row', alignItems: 'center', gap: S.s + 2, backgroundColor: C.dangerSoft, borderRadius: 14, padding: S.m + 2, marginBottom: S.m },
});
