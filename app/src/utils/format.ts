import * as Crypto from 'expo-crypto';

// Даты приходят из шлюза в ISO с часовым поясом клиники (+05:00).
// Разбираем строку сами, чтобы отображение не зависело от часового пояса телефона.

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

function parts(iso: string) {
  const [d, t = ''] = iso.replace(' ', 'T').split('T');
  const [y, m, day] = d.split('-').map(Number);
  return { y, m, day, time: t.slice(0, 5) };
}

export function weekday(isoDate: string) {
  const { y, m, day } = parts(isoDate);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, day)).getUTCDay()];
}

export function fmtDate(iso: string) {
  if (!iso) return '';
  const { y, m, day } = parts(iso);
  const nowY = new Date().getFullYear();
  return `${day} ${MONTHS[m - 1]}${y !== nowY ? ' ' + y : ''}, ${weekday(iso)}`;
}

// «1 год», «3 года», «61 год», «25 лет»
export function yearsWord(n: number) {
  const m10 = n % 10, m100 = n % 100;
  const w = m10 === 1 && m100 !== 11 ? 'год' : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 'года' : 'лет';
  return `${n} ${w}`;
}

export function fmtShort(iso: string) {
  const { m, day } = parts(iso);
  return `${day} ${MONTHS_SHORT[m - 1]}`;
}

export const fmtTime = (iso: string) => parts(iso).time;

export const fmtDateTime = (iso: string) => `${fmtDate(iso)}, ${fmtTime(iso)}`;

export const money = (n: number | null | undefined) =>
  n == null ? '' : `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ₸`;

export function todayKz(offsetDays = 0) {
  const d = new Date(Date.now() + 5 * 3600_000 + offsetDays * 86400_000);
  return d.toISOString().slice(0, 10);
}

export function normPhone(input: string) {
  let d = input.replace(/\D/g, '');
  if (d.length === 11 && d[0] === '8') d = '7' + d.slice(1);
  if (d.length === 10) d = '7' + d;
  return d;
}

export function shortName(fio: string) {
  const p = fio.trim().split(/\s+/);
  return p[0] + (p.length > 1 ? ' ' + p.slice(1, 3).map((x) => x[0] + '.').join(' ') : '');
}

export const uuid = () => Crypto.randomUUID();
