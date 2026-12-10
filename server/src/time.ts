/**
 * Время мастерской. Сервер работает в UTC, а расписание — в часовом поясе мастерской,
 * поэтому все расчёты окон идут через эти функции.
 * Дата — строка YYYY-MM-DD, время — HH:MM, минуты — от полуночи по местному времени.
 */
export type ISODate = string;
export type HM = string;

const pad = (n: number) => String(n).padStart(2, '0');

export const hmToMin = (t: HM) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};
export const minToHm = (m: number): HM => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

export const isoDate = (y: number, m: number, d: number): ISODate => `${y}-${pad(m)}-${pad(d)}`;

export function addDays(date: ISODate, n: number): ISODate {
  const [y, m, d] = date.split('-').map(Number);
  const x = new Date(Date.UTC(y, m - 1, d + n));
  return isoDate(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate());
}

export const weekday = (date: ISODate) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function parts(at: Date, tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    });
    fmtCache.set(tz, f);
  }
  const o: Record<string, number> = {};
  for (const p of f.formatToParts(at)) if (p.type !== 'literal') o[p.type] = Number(p.value);
  return o as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

/** Местные дата и минуты для момента времени */
export function zoned(at: Date, tz: string) {
  const p = parts(at, tz);
  return { date: isoDate(p.year, p.month, p.day), minutes: p.hour * 60 + p.minute };
}

/** Момент времени (UTC) для местных даты и минут */
export function toInstant(date: ISODate, minutes: number, tz: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, Math.floor(minutes / 60), minutes % 60);
  let t = guess;
  for (let i = 0; i < 2; i++) {
    const p = parts(new Date(t), tz);
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    t += guess - shown;
  }
  return new Date(t);
}

const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const MON = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

/** «пт, 12 декабря» */
export function humanDate(date: ISODate) {
  const [, m, d] = date.split('-').map(Number);
  return `${WD[weekday(date)]}, ${d} ${MON[m - 1]}`;
}

/** «пт, 12 декабря, 10:00» для момента времени в поясе мастерской */
export function humanInstant(at: Date, tz: string) {
  const z = zoned(at, tz);
  return `${humanDate(z.date)}, ${minToHm(z.minutes)}`;
}
