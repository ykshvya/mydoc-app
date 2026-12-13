// Палитра MyDoc: белый, Medical Blue, Berry Pink, Soft Gray. Остальное — оттенки серого.
// Ключи старые (primary, ok, accent…), чтобы все экраны перешли на новую палитру разом.
const BLUE = '#159ED5';
const BLUE_TEXT = '#0E7FAF'; // тот же голубой, темнее — для мелкого текста на белом (контраст 4.5:1)
const BLUE_SOFT = '#E7F5FC';
const PINK = '#E91670';
const PINK_TEXT = '#C2105C';
const PINK_SOFT = '#FDE7F1';

export const C = {
  bg: '#F2F5F8',
  card: '#FFFFFF',
  field: '#F2F5F8',
  ink: '#202833',
  text: '#202833',
  sub: '#6B7684', // #788391 из гаммы, чуть темнее: мелкий текст читается и пожилым
  faint: '#9AA4B1',
  border: '#E4E9EF',
  line: '#EDF1F5',

  primary: BLUE,
  primaryDark: BLUE_TEXT,
  primarySoft: BLUE_SOFT,

  brand: PINK,
  brandText: PINK_TEXT,
  brandSoft: PINK_SOFT,

  accent: BLUE_TEXT, // «из анкеты пациента»
  accentSoft: BLUE_SOFT,

  ok: BLUE_TEXT,
  okSoft: BLUE_SOFT,
  warn: '#6B7684',
  warnSoft: '#EDF1F5',
  danger: PINK_TEXT,
  dangerSoft: PINK_SOFT,

  nav: '#202833', // плавающее нижнее меню
};

export const R = { s: 12, m: 16, l: 22, xl: 28, pill: 999 };
export const S = { xs: 4, s: 8, m: 12, l: 16, xl: 20, xxl: 32 };
export const F = { display: 52, h1: 28, h2: 22, h3: 18, body: 16, small: 14, tiny: 13 };

// Высоты элементов: одинаковые везде, чтобы ничего не «плыло»
export const H = { button: 56, buttonSm: 48, input: 56, icon: 48, tabBar: 64 };

export const num = { fontVariant: ['tabular-nums'] as ('tabular-nums')[] };
