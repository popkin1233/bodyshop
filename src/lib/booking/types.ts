/** Дата в формате YYYY-MM-DD (локальное время мастерской) */
export type ISODate = string;
/** Время в формате HH:mm */
export type HM = string;

export type SlotStatus = 'free' | 'busy' | 'past';
export type Slot = { time: HM; status: SlotStatus };

export type DayInfo = { date: ISODate; open: boolean; free: number };

export type BookingRequest = {
  serviceId: string;
  partId?: string;
  date: ISODate;
  time: HM;
  name: string;
  phone: string;
  car: string;
  comment: string;
};

export type BookingResult =
  | { ok: true; id: string; mode: 'demo' | 'live' }
  | { ok: false; reason: 'slot_taken' | 'validation' | 'network' | 'not_configured'; message: string };

/**
 * Источник расписания и приёмник заявок.
 * demo — тестовое расписание в браузере; api — сервер (Vercel Functions + БД).
 * Защита от двойной записи — на сервере: уникальный индекс на (date, time) и
 * транзакционная вставка; клиент обязан обработать ответ slot_taken.
 */
export interface BookingAdapter {
  readonly mode: 'demo' | 'live';
  getDays(from: Date, count: number): Promise<DayInfo[]>;
  getSlots(date: ISODate): Promise<Slot[]>;
  submit(req: BookingRequest): Promise<BookingResult>;
}
