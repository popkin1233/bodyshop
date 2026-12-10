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
  /** Фото повреждений, уже сжатые в браузере (до 5) */
  photos?: Blob[];
  /** Поле-ловушка для спам-ботов: у людей всегда пустое */
  website?: string;
};

export type BookingResult =
  | { ok: true; id: string; mode: 'demo' | 'live'; telegramLink?: string | null }
  | { ok: false; reason: 'slot_taken' | 'validation' | 'network' | 'not_configured' | 'rate_limited'; message: string };

/**
 * Источник расписания и приёмник заявок.
 * demo — тестовое расписание в браузере; api — сервер (server/, Cloudflare Workers + PostgreSQL).
 * Защита от двойной записи — на сервере: уникальный индекс на (date, time) и
 * транзакционная вставка; клиент обязан обработать ответ slot_taken.
 */
export interface BookingAdapter {
  readonly mode: 'demo' | 'live';
  getDays(from: Date, count: number): Promise<DayInfo[]>;
  getSlots(date: ISODate): Promise<Slot[]>;
  submit(req: BookingRequest): Promise<BookingResult>;
}
