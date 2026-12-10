import { bookingSchema, createBooking, PHOTO_LIMITS, rateLimit, savePhotos, sniffImage } from './bookings.ts';
import type { Db } from './db.ts';
import type { Env } from './env.ts';
import { log } from './log.ts';
import { flushRequest } from './outbox.ts';
import { bookingRange, loadCalendar, slotsFor } from './schedule.ts';
import { addDays } from './time.ts';

/** REST API для сайта: свободные окна и приём заявок */

const json = (data: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers } });

export function corsHeaders(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!allowed.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** GET /api/slots?from=YYYY-MM-DD&days=N  или  ?date=YYYY-MM-DD */
export async function getSlots(req: Request, db: Db, now = new Date()) {
  const url = new URL(req.url);
  const date = url.searchParams.get('date');
  if (date) {
    if (!ISO.test(date)) return json({ error: 'validation' }, 422);
    const cal = await loadCalendar(db, date, date);
    const r = bookingRange(cal.settings, now);
    const slots = date < r.from || date > r.to ? [] : slotsFor(cal, date, now);
    return json({ slots }, 200, { 'Cache-Control': 'no-store' });
  }
  const from = url.searchParams.get('from') ?? '';
  const days = Math.min(Number(url.searchParams.get('days') ?? 21), 62);
  if (!ISO.test(from) || !Number.isFinite(days) || days < 1) return json({ error: 'validation' }, 422);
  const to = addDays(from, days - 1);
  const cal = await loadCalendar(db, from, to);
  const r = bookingRange(cal.settings, now);
  const out = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i);
    const slots = d < r.from || d > r.to ? [] : slotsFor(cal, d, now);
    out.push({ date: d, open: slots.length > 0, free: slots.filter((s) => s.status === 'free').length });
  }
  return json({ days: out, daysAhead: cal.settings.daysAhead }, 200, { 'Cache-Control': 'no-store' });
}

/**
 * POST /api/bookings — multipart/form-data: поле data (JSON формы) и до 5 файлов photos.
 * Ответы: 201 { id, telegramLink } · 409 slot_taken · 422 validation · 429 rate_limited
 */
export async function postBooking(req: Request, db: Db, env: Env, ctx: ExecutionContext) {
  const ip = req.headers.get('CF-Connecting-IP') ?? 'unknown';
  const len = Number(req.headers.get('Content-Length') ?? 0);
  if (len > PHOTO_LIMITS.maxCount * PHOTO_LIMITS.maxBytes + 64 * 1024) return json({ error: 'too_large' }, 413);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: 'validation', fields: ['data'] }, 422);
  }

  let raw: unknown;
  try {
    raw = JSON.parse(String(form.get('data') ?? ''));
  } catch {
    return json({ error: 'validation', fields: ['data'] }, 422);
  }
  const parsed = bookingSchema.safeParse(raw);
  if (!parsed.success) {
    return json({ error: 'validation', fields: [...new Set(parsed.error.issues.map((i) => String(i.path[0])))] }, 422);
  }

  const files = form.getAll('photos').filter((f): f is File => typeof f === 'object' && f !== null && 'arrayBuffer' in f);
  if (files.length > PHOTO_LIMITS.maxCount) return json({ error: 'validation', fields: ['photos'] }, 422);
  const photos: { bytes: Uint8Array; mime: string }[] = [];
  for (const f of files) {
    if (f.size > PHOTO_LIMITS.maxBytes) return json({ error: 'validation', fields: ['photos'] }, 422);
    const bytes = new Uint8Array(await f.arrayBuffer());
    const mime = sniffImage(bytes);
    if (!mime || !PHOTO_LIMITS.types.includes(mime)) return json({ error: 'validation', fields: ['photos'] }, 422);
    photos.push({ bytes, mime });
  }

  if (!(await rateLimit(db, `book:ip:${ip}`, 6, 60)) || !(await rateLimit(db, `book:phone:${parsed.data.phone.replace(/\D/g, '')}`, 4, 24 * 60))) {
    await log(db, 'warn', 'api', 'превышен лимит заявок', { ip });
    return json({ error: 'rate_limited' }, 429);
  }

  const res = await createBooking(db, parsed.data, { source: 'site', ip });
  if (!res.ok) return json({ error: res.reason }, 409);

  if (photos.length) {
    try {
      await savePhotos(db, res.id, 'site', photos);
    } catch (e) {
      // Заявка уже сохранена — без фото она всё равно дойдёт до мастера
      await log(db, 'error', 'api', `не удалось сохранить фото к заявке ${res.id}`, { error: String(e) });
    }
  }

  ctx.waitUntil(flushRequest(db, env, res.id).catch((e) => log(db, 'error', 'api', `отправка уведомления ${res.id}`, { error: String(e) })));

  const telegramLink = env.CLIENT_BOT_USERNAME ? `https://t.me/${env.CLIENT_BOT_USERNAME}?start=r_${res.linkToken}` : null;
  return json({ id: res.id, telegramLink }, 201);
}
