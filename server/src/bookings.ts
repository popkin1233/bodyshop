import { z } from 'zod';
import { bookingServices } from '../../brand/services.ts';
import { partById } from '../../brand/parts.ts';
import { isValidPhone, phoneDigits } from '../../src/lib/phone.ts';
import { toBase64 } from './bytes.ts';
import { dbErrorCode, type Db } from './db.ts';
import { bookingRange, holdUntil, loadCalendar, slotsFor } from './schedule.ts';

/** Ограничения на фото повреждений */
export const PHOTO_LIMITS = { maxCount: 5, maxBytes: 4 * 1024 * 1024, types: ['image/jpeg', 'image/png', 'image/webp'] };

const serviceIds = bookingServices.map((s) => s.id) as [string, ...string[]];

const clean = (max: number) => z.string().transform((s) => s.replace(/\s+/g, ' ').trim()).pipe(z.string().max(max));

export const bookingSchema = z.object({
  serviceId: z.enum(serviceIds),
  partId: z.string().optional().nullable().refine((v) => !v || v in partById, 'unknown part'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  name: clean(60).pipe(z.string().min(2)),
  phone: z.string().refine(isValidPhone, 'phone'),
  car: clean(80).pipe(z.string().min(2)),
  comment: clean(1000).optional().default(''),
  consent: z.literal(true),
  /** Поле-ловушка: люди его не видят, боты заполняют */
  website: z.string().max(0).optional().default(''),
});

export type BookingInput = z.infer<typeof bookingSchema>;

export type CreateResult =
  | { ok: true; id: number; linkToken: string }
  | { ok: false; reason: 'slot_taken' | 'slot_unavailable' };

type Extra = {
  source: 'site' | 'telegram';
  ip?: string | null;
  tgId?: number | null;
  tgUsername?: string | null;
  carMake?: string | null;
  carModel?: string | null;
  carYear?: number | null;
};

const randomToken = () => crypto.randomUUID().replace(/-/g, '').slice(0, 20);

/**
 * Создать заявку и забронировать окно.
 * Окно проверяется по расписанию здесь, а занятость — атомарно в базе (функция create_booking).
 */
export async function createBooking(db: Db, input: BookingInput, extra: Extra, now = new Date()): Promise<CreateResult> {
  const probe = await loadCalendar(db, input.date, input.date);
  const range = bookingRange(probe.settings, now);
  if (input.date < range.from || input.date > range.to) return { ok: false, reason: 'slot_unavailable' };

  const slot = slotsFor(probe, input.date, now).find((s) => s.time === input.time);
  if (!slot || slot.status === 'past') return { ok: false, reason: 'slot_unavailable' };
  if (slot.status === 'busy') return { ok: false, reason: 'slot_taken' };

  // Для расчёта рабочих часов брони нужны особые дни на весь срок записи
  const cal = await loadCalendar(db, range.from, range.to);
  const hold = holdUntil(cal, input.date, input.time, now);
  const token = randomToken();

  try {
    const rows = await db.query<{ id: string }>(
      `select create_booking($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::date, $14::time, $15::timestamptz, $16, $17, $18)::text as id`,
      [
        extra.source, input.name, phoneDigits(input.phone), extra.tgId ?? null, extra.tgUsername ?? null,
        input.serviceId, input.partId || null, input.car, extra.carMake ?? null, extra.carModel ?? null, extra.carYear ?? null,
        input.comment || null, input.date, input.time, hold.toISOString(), token, extra.ip ?? null,
        cal.settings.slotMinutes,
      ],
    );
    return { ok: true, id: Number(rows[0].id), linkToken: token };
  } catch (e) {
    if (dbErrorCode(e) === 'slot_taken') return { ok: false, reason: 'slot_taken' };
    throw e;
  }
}

/** Сохранить фото к заявке (до отправки владельцу хранятся в базе) */
export async function savePhotos(db: Db, requestId: number, source: 'site' | 'telegram', photos: { bytes: Uint8Array; mime: string }[]) {
  for (const p of photos) {
    await db.query(
      `insert into request_photos (request_id, source, mime, bytes) values ($1, $2, $3, decode($4, 'base64'))`,
      [requestId, source, p.mime, toBase64(p.bytes)],
    );
  }
}

/** Простейшая проверка, что файл — действительно картинка указанного типа */
export function sniffImage(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

/**
 * Антиспам: не больше limit обращений с ключом за окно windowMin минут.
 * Счётчик в базе — работает одинаково на любом хостинге.
 */
export async function rateLimit(db: Db, key: string, limit: number, windowMin: number) {
  const rows = await db.query<{ hits: number }>(
    `insert into rate_limits (key, window_start, hits)
     values ($1, to_timestamp(floor(extract(epoch from now()) / ($2 * 60)) * ($2 * 60)), 1)
     on conflict (key, window_start) do update set hits = rate_limits.hits + 1
     returning hits`,
    [key, windowMin],
  );
  return rows[0].hits <= limit;
}
