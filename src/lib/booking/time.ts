import { schedule } from '../../content/schedule';
import type { HM, ISODate } from './types';

export const pad = (n: number) => String(n).padStart(2, '0');

export const toISODate = (d: Date): ISODate => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const fromISODate = (s: ISODate) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const addDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};

/** Все окна рабочего дня по расписанию */
export function dayTimes(date: ISODate): HM[] {
  const h = schedule.hours[fromISODate(date).getDay()];
  if (!h) return [];
  const out: HM[] = [];
  for (let m = h.from * 60; m + schedule.slotMinutes <= h.to * 60; m += schedule.slotMinutes) {
    out.push(`${pad(Math.floor(m / 60))}:${pad(m % 60)}`);
  }
  return out;
}

/** Окно уже нельзя выбрать: прошло или начинается раньше, чем через leadMinutes */
export function isPast(date: ISODate, time: HM, now = new Date()) {
  const [hh, mm] = time.split(':').map(Number);
  const start = fromISODate(date);
  start.setHours(hh, mm, 0, 0);
  return start.getTime() - now.getTime() < schedule.leadMinutes * 60_000;
}

const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const WD_FULL = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
const MON = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MON_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

export const weekdayShort = (s: ISODate) => WD[fromISODate(s).getDay()];
export const monthShort = (s: ISODate) => MON_SHORT[fromISODate(s).getMonth()];
export const humanDate = (s: ISODate) => {
  const d = fromISODate(s);
  return `${WD_FULL[d.getDay()]}, ${d.getDate()} ${MON[d.getMonth()]}`;
};
