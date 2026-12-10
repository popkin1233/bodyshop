import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getSlots, postBooking } from '../src/api.ts';
import type { Env } from '../src/env.ts';
import { tick } from '../src/index.ts';
import { holdUntil, loadCalendar } from '../src/schedule.ts';
import { toInstant, zoned } from '../src/time.ts';
import { fakeCtx, fakeTelegram, nextWeekday, testDb, tinyJpeg } from './helpers.ts';

const env: Env = {
  DATABASE_URL: 'test',
  OWNER_BOT_TOKEN: 'OWNER',
  CLIENT_BOT_TOKEN: 'CLIENT',
  OWNER_IDS: '111,222',
  ALLOWED_ORIGINS: 'https://site.test',
  CLIENT_BOT_USERNAME: 'demo_client_bot',
};

const date = nextWeekday(3); // среда, рабочий день 9–20
const form = (over: Record<string, unknown> = {}, photos: Uint8Array[] = []) => {
  const f = new FormData();
  f.set('data', JSON.stringify({
    serviceId: 'body', partId: 'fender-fl', date, time: '10:00', name: 'Иван Петров',
    phone: '+7 (916) 123-45-67', car: 'Kia Rio 2019', comment: 'Вмятина после парковки', consent: true, website: '',
    ...over,
  }));
  photos.forEach((p, i) => f.append('photos', new Blob([p], { type: 'image/jpeg' }), `p${i}.jpg`));
  return f;
};
const post = (f: FormData, ip = '1.1.1.1') =>
  new Request('https://api.test/api/bookings', { method: 'POST', body: f, headers: { 'CF-Connecting-IP': ip } });

let db: Awaited<ReturnType<typeof testDb>>;
let tg: ReturnType<typeof fakeTelegram>;

beforeEach(async () => {
  db = await testDb();
  tg = fakeTelegram();
});
afterEach(() => tg.restore());

describe('расписание', () => {
  it('отдаёт окна дня с учётом рабочих часов', async () => {
    const res = await getSlots(new Request(`https://api.test/api/slots?date=${date}`), db);
    const { slots } = (await res.json()) as { slots: { time: string; status: string }[] };
    expect(slots[0]).toEqual({ time: '09:00', status: 'free' });
    expect(slots.at(-1)!.time).toBe('19:00');
    expect(slots).toHaveLength(11);
  });

  it('воскресенье — выходной, окон нет', async () => {
    const res = await getSlots(new Request(`https://api.test/api/slots?date=${nextWeekday(0)}`), db);
    expect(((await res.json()) as { slots: unknown[] }).slots).toEqual([]);
  });

  it('бронь держится 8 рабочих часов, ночь не считается', async () => {
    const cal = await loadCalendar(db, date, date);
    // Заявка во вторник в 18:00 (до закрытия 2 часа) на окно в среду в 19:00
    const tue = nextWeekday(2);
    const now = toInstant(tue, 18 * 60, 'Europe/Moscow');
    const until = holdUntil({ ...cal, overrides: new Map() }, nextWeekday(3, 3), '19:00', now);
    // 2 часа во вторник + 6 часов в среду с 9:00 = среда 15:00
    expect(zoned(until, 'Europe/Moscow').minutes).toBe(15 * 60);
  });
});

describe('заявка с сайта', () => {
  it('сохраняется, бронирует окно и приходит обоим владельцам с фото и кнопками', async () => {
    const { ctx, settle } = fakeCtx();
    const res = await postBooking(post(form({}, [tinyJpeg, tinyJpeg])), db, env, ctx);
    expect(res.status).toBe(201);
    const body = (await res.json()) as { id: number; telegramLink: string };
    expect(body.id).toBe(1001);
    expect(body.telegramLink).toMatch(/^https:\/\/t\.me\/demo_client_bot\?start=r_[a-f0-9]{20}$/);
    await settle();

    const albums = tg.calls.filter((c) => c.method === 'sendMediaGroup');
    const cards = tg.calls.filter((c) => c.method === 'sendMessage');
    expect(albums.map((a) => a.body.chat_id).sort()).toEqual(['111', '222']);
    expect(albums[0].files).toBe(2); // первому владельцу — сами файлы
    expect(albums[1].files).toBe(0); // второму — уже загруженные file_id
    expect(cards).toHaveLength(2);
    const text = String(cards[0].body.text);
    expect(text).toContain('Заявка №1001');
    expect(text).toContain('с сайта');
    expect(text).toContain('Иван Петров');
    expect(text).toContain('+7 (916) 123-45-67');
    expect(text).toContain('FL-03 Переднее левое крыло');
    expect(text).toContain('Кузовной ремонт');
    expect(text).toContain('Окно держим до');
    expect(JSON.stringify(cards[0].body.reply_markup)).toContain('rq:ok:1001');

    const [photos] = await db.query<{ n: number; left: number }>(
      `select count(*)::int as n, count(bytes)::int as left from request_photos where request_id = 1001`,
    );
    expect(photos).toEqual({ n: 2, left: 0 }); // байты удалены после доставки
    expect(await db.query('select chat_id::text from owner_cards order by chat_id')).toHaveLength(2);

    const slots = (await (await getSlots(new Request(`https://api.test/api/slots?date=${date}`), db)).json()) as { slots: { time: string; status: string }[] };
    expect(slots.slots.find((s) => s.time === '10:00')!.status).toBe('busy');
  });

  it('одно окно нельзя занять дважды, даже одновременно', async () => {
    const { ctx } = fakeCtx();
    const results = await Promise.all([
      postBooking(post(form(), '1.1.1.1'), db, env, ctx),
      postBooking(post(form({ phone: '+79161112233', name: 'Пётр' }), '2.2.2.2'), db, env, ctx),
      postBooking(post(form({ phone: '+79164445566', name: 'Анна' }), '3.3.3.3'), db, env, ctx),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    const [{ n }] = await db.query<{ n: number }>('select count(*)::int as n from requests');
    expect(n).toBe(1);
  });

  it('база сама не даёт записать две активные записи на одно время', async () => {
    await db.query(`insert into appointments (kind, slot_date, slot_time, status) values ('manual', $1, '12:00', 'CONFIRMED')`, [date]);
    await expect(
      db.query(`insert into appointments (kind, slot_date, slot_time, status, hold_until) values ('booking', $1, '12:00', 'HOLD', now() + interval '1 hour')`, [date]),
    ).rejects.toThrow(/appointments_active_slot/);
  });

  it('отклоняет кривые данные, прошедшее время, спам-ботов и чужие файлы', async () => {
    const { ctx } = fakeCtx();
    const bad = await postBooking(post(form({ phone: '123', name: '' })), db, env, ctx);
    expect(bad.status).toBe(422);
    expect(((await bad.json()) as { fields: string[] }).fields.sort()).toEqual(['name', 'phone']);

    expect((await postBooking(post(form({ date: '2020-01-01' })), db, env, ctx)).status).toBe(409);
    expect((await postBooking(post(form({ time: '23:00' })), db, env, ctx)).status).toBe(409);
    expect((await postBooking(post(form({ website: 'http://spam' })), db, env, ctx)).status).toBe(422);
    expect((await postBooking(post(form({}, [new TextEncoder().encode('not an image')])), db, env, ctx)).status).toBe(422);
    expect((await postBooking(post(form({}, Array(6).fill(tinyJpeg))), db, env, ctx)).status).toBe(422);
  });

  it('ограничивает число заявок с одного адреса', async () => {
    const { ctx } = fakeCtx();
    const statuses = [];
    for (let i = 0; i < 7; i++) {
      const r = await postBooking(post(form({ time: `${String(9 + i).padStart(2, '0')}:00`, phone: `+7916000000${i}` })), db, env, ctx);
      statuses.push(r.status);
    }
    expect(statuses).toEqual([201, 201, 201, 201, 201, 201, 429]);
  });
});

describe('надёжность уведомлений', () => {
  it('если Telegram недоступен — заявка сохранена, уведомление дошлётся позже', async () => {
    const { ctx, settle } = fakeCtx();
    tg.fail(502, 'Bad Gateway');
    const res = await postBooking(post(form()), db, env, ctx);
    expect(res.status).toBe(201);
    await settle();
    const [job] = await db.query<{ sent: boolean; err: string }>(
      `select sent_at is not null as sent, last_error as err from outbox where kind = 'owner_card' order by id limit 1`,
    );
    expect(job.sent).toBe(false);
    expect(job.err).toContain('502');

    tg.ok();
    await db.query(`update outbox set next_at = now() where sent_at is null`);
    await tick(db, env);
    const [{ n }] = await db.query<{ n: number }>(`select count(*)::int as n from outbox where kind = 'owner_card' and sent_at is not null`);
    expect(n).toBe(2);
    const [{ errs }] = await db.query<{ errs: number }>(`select count(*)::int as errs from event_log where source = 'outbox'`);
    expect(errs).toBeGreaterThan(0); // сбой записан в журнал
  });

  it('просроченная бронь освобождает окно и сообщает владельцу', async () => {
    const { ctx, settle } = fakeCtx();
    await postBooking(post(form()), db, env, ctx);
    await settle();
    await db.query(`update appointments set hold_until = now() - interval '1 minute'`);
    tg.calls.length = 0;
    await tick(db, env);
    await tick(db, env);
    const [r] = await db.query<{ status: string; cancel_reason: string }>('select status, cancel_reason from requests where id = 1001');
    expect(r).toEqual({ status: 'CANCELLED', cancel_reason: 'expired' });
    const texts = tg.calls.filter((c) => c.method === 'sendMessage').map((c) => String(c.body.text));
    expect(texts.some((t) => t.includes('Бронь по заявке №1001 истекла'))).toBe(true);
    const slots = (await (await getSlots(new Request(`https://api.test/api/slots?date=${date}`), db)).json()) as { slots: { time: string; status: string }[] };
    expect(slots.slots.find((s) => s.time === '10:00')!.status).toBe('free');
  });
});
