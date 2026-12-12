export const C = {
  bg: '#F2F4F8',
  card: '#FFFFFF',
  field: '#F5F6FA',
  ink: '#0E1A2B',
  text: '#0E1A2B',
  sub: '#5B6577',
  faint: '#98A1B0',
  border: '#E3E7EE',
  line: '#ECEFF4',

  primary: '#2340D9',
  primaryDark: '#1A2FA8',
  primarySoft: '#EAEDFF',

  accent: '#6E56CF', // «из анкеты пациента»
  accentSoft: '#F0EDFC',

  ok: '#0B8F6F',
  okSoft: '#DFF5EE',
  warn: '#9A5B00',
  warnSoft: '#FFF2D9',
  danger: '#D2353B',
  dangerSoft: '#FDECEC',

  // кабинет врача — тёмная шапка, чтобы режимы не путались
  doctor: '#132036',
  mint: '#3DDBB0',
};

export const G = {
  ticket: ['#3352F2', '#1C31B0'] as const,
  doctor: ['#1B2A44', '#0E1A2B'] as const,
};

export const R = { s: 12, m: 18, l: 28, pill: 999 };
export const S = { xs: 4, s: 8, m: 12, l: 16, xl: 24, xxl: 32 };
export const F = { display: 44, h1: 30, h2: 22, h3: 17, body: 16, small: 14, tiny: 12 };

export const num = { fontVariant: ['tabular-nums'] as ('tabular-nums')[] };
