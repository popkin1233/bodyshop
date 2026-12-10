import { schedule as brandSchedule } from '../../brand/schedule.ts';
import type { Db } from './db.ts';
import { addDays, hmToMin, minToHm, toInstant, weekday, zoned, type HM, type ISODate } from './time.ts';

/** Настройки расписания: значения из базы поверх значений бренда */
export type Settings = {
  timezone: string;
  slotMinutes: number;
  leadMinutes: number;
  daysAhead: number;
  holdWorkingHours: number;
  reminderTime: HM;
  /** Утренняя сводка записей владельцу за час до открытия */
  digestEnabled: boolean;
  /** Напоминание клиенту накануне визита */
  remindersEnabled: boolean;
  /** Уведомления владельцу без звука с 21:00 до 8:00 */
  quietNight: boolean;
};

export const defaultSettings = (): Settings => ({
  timezone: brandSchedule.timezone,
  slotMinutes: brandSchedule.slotMinutes,
  leadMinutes: brandSchedule.leadMinutes,
  daysAhead: brandSchedule.daysAhead,
  holdWorkingHours: brandSchedule.holdWorkingHours,
  reminderTime: brandSchedule.reminderTime,
  digestEnabled: true,
  remindersEnabled: true,
  quietNight: true,
});

export async function saveSetting(db: Db, key: keyof Settings | string, value: unknown) {
  await db.query(
    `insert into settings (key, value, updated_at) values ($1, $2, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [key, JSON.stringify(value)],
  );
}

/** Сейчас ночь — уведомления владельцу без звука */
export function isQuiet(s: Settings, now: Date) {
  if (!s.quietNight) return false;
  const m = zoned(now, s.timezone).minutes;
  return m >= 21 * 60 || m < 8 * 60;
}

export async function loadSettings(db: Db): Promise<Settings> {
  const rows = await db.query<{ key: string; value: unknown }>('select key, value from settings');
  const s = defaultSettings() as Record<string, unknown>;
  for (const r of rows) if (r.key in s) s[r.key] = r.value;
  return s as Settings;
}

/** Часы работы: { open, close } в минутах или null — выходной */
export type Hours = { open: number; close: number } | null;
export type WeekHours = Record<number, Hours>;

const brandWeek = (): WeekHours => {
  const w: WeekHours = {};
  for (let d = 0; d < 7; d++) {
    const h = brandSchedule.hours[d];
    w[d] = h ? { open: h.from * 60, close: h.to * 60 } : null;
  }
  return w;
};

export async function loadWeek(db: Db): Promise<WeekHours> {
  const rows = await db.query<{ weekday: number; is_open: boolean; open_min: number | null; close_min: number | null }>(
    'select weekday, is_open, open_min, close_min from working_hours',
  );
  const w = brandWeek();
  for (const r of rows) w[r.weekday] = r.is_open && r.open_min != null && r.close_min != null ? { open: r.open_min, close: r.close_min } : null;
  return w;
}

type Override = { day: ISODate; is_open: boolean; open_min: number | null; close_min: number | null };

export async function loadOverrides(db: Db, from: ISODate, to: ISODate) {
  const rows = await db.query<Override>(
    'select day::text as day, is_open, open_min, close_min from day_overrides where day between $1 and $2',
    [from, to],
  );
  return new Map(rows.map((r) => [r.day, r]));
}

export function hoursFor(date: ISODate, week: WeekHours, overrides: Map<ISODate, Override>): Hours {
  const o = overrides.get(date);
  if (o) return o.is_open && o.open_min != null && o.close_min != null ? { open: o.open_min, close: o.close_min } : null;
  return week[weekday(date)];
}

export function dayTimes(h: Hours, slotMinutes: number): HM[] {
  if (!h) return [];
  const out: HM[] = [];
  for (let m = h.open; m + slotMinutes <= h.close; m += slotMinutes) out.push(minToHm(m));
  return out;
}

/** Активные занятые интервалы (неистёкшая бронь, подтверждённая запись, ручная блокировка), в минутах */
async function busyMap(db: Db, from: ISODate, to: ISODate) {
  const rows = await db.query<{ d: ISODate; t: HM; dur: number }>(
    `select slot_date::text as d, to_char(slot_time, 'HH24:MI') as t, duration_min as dur
       from appointments
      where slot_date between $1 and $2
        and (status = 'CONFIRMED' or (status = 'HOLD' and hold_until > now()))`,
    [from, to],
  );
  const m = new Map<ISODate, { start: number; end: number }[]>();
  for (const r of rows) {
    if (!m.has(r.d)) m.set(r.d, []);
    const start = hmToMin(r.t);
    m.get(r.d)!.push({ start, end: start + Number(r.dur) });
  }
  return m;
}

export type SlotStatus = 'free' | 'busy' | 'past';
export type Slot = { time: HM; status: SlotStatus };
export type DayInfo = { date: ISODate; open: boolean; free: number };

export type Calendar = Awaited<ReturnType<typeof loadCalendar>>;

/** Всё, что нужно для расчёта окон на диапазон дат, одним набором запросов */
export async function loadCalendar(db: Db, from: ISODate, to: ISODate) {
  const [settings, week, overrides, busy] = await Promise.all([
    loadSettings(db), loadWeek(db), loadOverrides(db, from, to), busyMap(db, from, to),
  ]);
  return { settings, week, overrides, busy };
}

export function slotsFor(cal: Calendar, date: ISODate, now: Date): Slot[] {
  const { settings: s } = cal;
  const times = dayTimes(hoursFor(date, cal.week, cal.overrides), s.slotMinutes);
  const busy = cal.busy.get(date);
  return times.map((time) => {
    const start = toInstant(date, hmToMin(time), s.timezone).getTime();
    if (start - now.getTime() < s.leadMinutes * 60_000) return { time, status: 'past' as const };
    const a = hmToMin(time);
    const taken = busy?.some((b) => b.start < a + s.slotMinutes && a < b.end);
    return { time, status: taken ? ('busy' as const) : ('free' as const) };
  });
}

export const today = (s: Settings, now: Date) => zoned(now, s.timezone).date;

/** Первый день записи — сегодня по времени мастерской; последний — через daysAhead */
export function bookingRange(s: Settings, now: Date) {
  const from = today(s, now);
  return { from, to: addDays(from, s.daysAhead - 1) };
}

/**
 * До какого момента держать окно за заявкой: holdWorkingHours рабочих часов
 * от текущего момента (ночь и выходные не считаются), но не позже начала самого окна.
 */
export function holdUntil(cal: Calendar, slotDate: ISODate, slotTime: HM, now: Date): Date {
  const s = cal.settings;
  const slotStart = toInstant(slotDate, hmToMin(slotTime), s.timezone);
  let need = s.holdWorkingHours * 60;
  const z = zoned(now, s.timezone);
  let date = z.date;
  let cursor = z.minutes;
  for (let i = 0; i < 60 && need > 0; i++) {
    const h = hoursFor(date, cal.week, cal.overrides);
    if (h) {
      const start = Math.max(h.open, cursor);
      if (start < h.close) {
        const take = Math.min(need, h.close - start);
        need -= take;
        if (need === 0) {
          const end = toInstant(date, start + take, s.timezone);
          return end < slotStart ? end : slotStart;
        }
      }
    }
    date = addDays(date, 1);
    cursor = 0;
  }
  return slotStart;
}
