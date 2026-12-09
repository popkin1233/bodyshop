import { schedule } from '../../content/schedule';
import { addDays, dayTimes, isPast, toISODate } from './time';
import type { BookingAdapter, BookingRequest, BookingResult, DayInfo, ISODate, Slot } from './types';

const STORE = 'demo-bookings-v1';

/** Стабильный псевдослучайный хеш: одинаковая «занятость» при каждом открытии */
function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function readLocal(): Record<string, true> {
  try {
    return JSON.parse(localStorage.getItem(STORE) || '{}');
  } catch {
    return {};
  }
}
function writeLocal(v: Record<string, true>) {
  try {
    localStorage.setItem(STORE, JSON.stringify(v));
  } catch {
    /* приватный режим — просто не запоминаем */
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Демо-адаптер: тестовое расписание без сервера.
 * Заявка НИКУДА не отправляется — только помечает окно занятым в этом браузере.
 */
export const demoAdapter: BookingAdapter = {
  mode: 'demo',

  async getDays(from: Date, count: number): Promise<DayInfo[]> {
    const out: DayInfo[] = [];
    for (let i = 0; i < count; i++) {
      const date = toISODate(addDays(from, i));
      const slots = await this.getSlots(date);
      out.push({ date, open: slots.length > 0, free: slots.filter((s) => s.status === 'free').length });
    }
    return out;
  },

  async getSlots(date: ISODate): Promise<Slot[]> {
    const local = readLocal();
    return dayTimes(date).map((time) => {
      if (isPast(date, time)) return { time, status: 'past' as const };
      const busy = local[`${date}T${time}`] || hash(`${date}T${time}`) < schedule.demoBusyShare;
      return { time, status: busy ? ('busy' as const) : ('free' as const) };
    });
  },

  async submit(req: BookingRequest): Promise<BookingResult> {
    await wait(700);
    // Повторная проверка окна перед записью — так же поступает сервер
    const slot = (await this.getSlots(req.date)).find((s) => s.time === req.time);
    if (!slot || slot.status !== 'free') {
      return { ok: false, reason: 'slot_taken', message: 'Это время только что заняли. Выберите другое окно.' };
    }
    const local = readLocal();
    local[`${req.date}T${req.time}`] = true;
    writeLocal(local);
    return { ok: true, id: `DEMO-${Date.now().toString(36).toUpperCase()}`, mode: 'demo' };
  },
};
