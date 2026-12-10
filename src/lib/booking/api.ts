import type { BookingAdapter, BookingRequest, BookingResult, DayInfo, ISODate, Slot } from './types';
import { toISODate } from './time';

/**
 * Рабочий адаптер: расписание и заявки через сервер (папка server/).
 *   GET  {API}/api/slots?from=YYYY-MM-DD&days=N   → { days: DayInfo[] }
 *   GET  {API}/api/slots?date=YYYY-MM-DD          → { slots: Slot[] }
 *   POST {API}/api/bookings (multipart: data + photos) → 201 { id, telegramLink } | 409 | 422 | 429
 * Окно бронируется на сервере атомарно — два клиента не могут занять одно время.
 */
const API = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

const NETWORK_MSG = 'Не удалось связаться с сервером. Попробуйте ещё раз, запишитесь через Telegram или позвоните.';

async function getJson<T>(path: string): Promise<T> {
  const r = await fetch(`${API}${path}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json() as Promise<T>;
}

export const apiAdapter: BookingAdapter = {
  mode: 'live',

  async getDays(from: Date, count: number): Promise<DayInfo[]> {
    return (await getJson<{ days: DayInfo[] }>(`/api/slots?from=${toISODate(from)}&days=${count}`)).days;
  },

  async getSlots(date: ISODate): Promise<Slot[]> {
    return (await getJson<{ slots: Slot[] }>(`/api/slots?date=${date}`)).slots;
  },

  async submit(req: BookingRequest): Promise<BookingResult> {
    const { photos = [], ...data } = req;
    const body = new FormData();
    body.set('data', JSON.stringify({ ...data, consent: true, website: data.website ?? '' }));
    photos.forEach((p, i) => body.append('photos', p, `photo-${i + 1}.jpg`));
    try {
      const r = await fetch(`${API}/api/bookings`, { method: 'POST', body });
      if (r.status === 201) {
        const j = (await r.json()) as { id: number; telegramLink: string | null };
        return { ok: true, id: String(j.id), mode: 'live', telegramLink: j.telegramLink };
      }
      if (r.status === 409) return { ok: false, reason: 'slot_taken', message: 'Это время только что заняли. Выберите другое окно.' };
      if (r.status === 422) return { ok: false, reason: 'validation', message: 'Проверьте поля формы и фото (JPG или PNG, до 5 штук).' };
      if (r.status === 413) return { ok: false, reason: 'validation', message: 'Фото слишком большие. Попробуйте приложить меньше снимков.' };
      if (r.status === 429) return { ok: false, reason: 'rate_limited', message: 'Слишком много заявок подряд. Попробуйте позже или позвоните нам.' };
      return { ok: false, reason: 'network', message: NETWORK_MSG };
    } catch {
      return { ok: false, reason: 'network', message: NETWORK_MSG };
    }
  },
};
