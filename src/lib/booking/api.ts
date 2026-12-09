import type { BookingAdapter, BookingRequest, BookingResult, DayInfo, ISODate, Slot } from './types';
import { toISODate } from './time';

/**
 * Рабочий адаптер: расписание и заявки через сервер.
 *   GET  /api/slots?from=YYYY-MM-DD&days=N   → { days: DayInfo[] }
 *   GET  /api/slots?date=YYYY-MM-DD          → { slots: Slot[] }
 *   POST /api/bookings                       → 201 { id } | 409 slot_taken | 422 validation
 * Сервер проверяет окно в транзакции и держит уникальный индекс (date, time),
 * поэтому два клиента не могут занять одно окно.
 */
export const apiAdapter: BookingAdapter = {
  mode: 'live',

  async getDays(from: Date, count: number): Promise<DayInfo[]> {
    const r = await fetch(`/api/slots?from=${toISODate(from)}&days=${count}`);
    if (!r.ok) throw new Error('slots');
    return (await r.json()).days;
  },

  async getSlots(date: ISODate): Promise<Slot[]> {
    const r = await fetch(`/api/slots?date=${date}`);
    if (!r.ok) throw new Error('slots');
    return (await r.json()).slots;
  },

  async submit(req: BookingRequest): Promise<BookingResult> {
    try {
      const r = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req),
      });
      if (r.status === 201) return { ok: true, id: (await r.json()).id, mode: 'live' };
      if (r.status === 409) return { ok: false, reason: 'slot_taken', message: 'Это время только что заняли. Выберите другое окно.' };
      if (r.status === 422) return { ok: false, reason: 'validation', message: 'Проверьте поля формы.' };
      if (r.status === 503) return { ok: false, reason: 'not_configured', message: 'Онлайн-запись временно недоступна. Позвоните нам.' };
      return { ok: false, reason: 'network', message: 'Не удалось отправить заявку. Попробуйте ещё раз или позвоните.' };
    } catch {
      return { ok: false, reason: 'network', message: 'Нет соединения. Попробуйте ещё раз или позвоните.' };
    }
  },
};
