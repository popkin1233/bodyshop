import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getSlots, postBooking } from '../src/api.ts';
import { handleWebhook } from '../src/bot/webhook.ts';
import type { Env } from '../src/env.ts';
import { dailyJobs } from '../src/outbox.ts';
import { webhookSecret } from '../src/telegram.ts';
import { toInstant } from '../src/time.ts';
import { fakeCtx, fakeTelegram, nextWeekday, testDb } from './helpers.ts';

const OWNER = 111;
const CLIENT_TG = 555;
const env: Env = {
  DATABASE_URL: 'test', OWNER_BOT_TOKEN: 'OWNER', CLIENT_BOT_TOKEN: 'CLIENT', OWNER_IDS: String(OWNER),
  DEMO_CODE: 'secret42', CLIENT_BOT_USERNAME: 'demo_client_bot',
};
const date = nextWeekday(3);
const date2 = nextWeekday(4);

let db: Awaited<ReturnType<typeof testDb>>;
let tg: ReturnType<typeof fakeTelegram>;
let upd = 1;
let ip = 1;

beforeEach(async () => {
  db = await testDb();
  tg = fakeTelegram();
});
afterEach(() => tg.restore());

async function book(time = '10:00', d = date) {
  const f = new FormData();
  f.set('data', JSON.stringify({
    serviceId: 'body', partId: 'fender-fl', date: d, time, name: 'Иван Петров',
    phone: `+7 (916) 123-45-${String(10 + ip).slice(-2)}`, car: 'Kia Rio', comment: '', consent: true, website: '',
  }));
  const { ctx, settle } = fakeCtx();
  const res = await postBooking(new Request('https://api.test/api/bookings', { method: 'POST', body: f, headers: { 'CF-Connecting-IP': `9.9.9.${ip++}` } }), db, env, ctx);
  await settle();
  const body = (await res.json()) as { id: number; telegramLink: string };
  return { id: Number(body.id), link: body.telegramLink };
}

async function hook(bot: 'owner' | 'client', update: Record<string, unknown>, secret?: string) {
  const token = bot === 'owner' ? 'OWNER' : 'CLIENT';
  return handleWebhook(new Request(`https://api.test/tg/${bot}`, {
    method: 'POST',
    headers: { 'X-Telegram-Bot-Api-Secret-Token': secret ?? (await webhookSecret(token)), 'Content-Type': 'application/json' },
    body: JSON.stringify({ update_id: upd++, ...update }),
  }), db, env, bot);
}
const user = (id: number, username?: string) => ({ id, first_name: 'U', username });
const text = (bot: 'owner' | 'client', from: number, t: string, extra: Record<string, unknown> = {}) =>
  hook(bot, { message: { message_id: upd, from: user(from), chat: { id: from, type: 'private' }, date: 0, text: t, ...extra } });
const press = (bot: 'owner' | 'client', from: number, data: string, messageId = 1, msgText = '') =>
  hook(bot, { callback_query: { id: `cb${upd}`, from: user(from), data, message: { message_id: messageId, chat: { id: from, type: 'private' }, date: 0, text: msgText } } });

const sent = (token: string, method = 'sendMessage') => tg.calls.filter((c) => c.token === token && c.method === method);
const lastText = (token: string) => String(sent(token).at(-1)?.body.text ?? '');
const status = async (id: number) => (await db.query<{ status: string }>('select status from requests where id = $1', [id]))[0].status;
const slotStatus = async (d: string, t: string) => {
  const res = await getSlots(new Request(`https://api.test/api/slots?date=${d}`), db);
  return ((await res.json()) as { slots: { time: string; status: string }[] }).slots.find((s) => s.time === t)!.status;
};

describe('вебхук', () => {
  it('без секретного заголовка — 403, повтор события не обрабатывается', async () => {
    expect((await hook('owner', { message: {} }, 'wrong')).status).toBe(403);
    const u = { update_id: 777, message: { message_id: 1, from: user(OWNER), chat: { id: OWNER, type: 'private' }, date: 0, text: '/start' } };
    const req = async () => handleWebhook(new Request('https://api.test/tg/owner', {
      method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': await webhookSecret('OWNER') }, body: JSON.stringify(u),
    }), db, env, 'owner');
    await req();
    expect(await (await req()).text()).toBe('duplicate');
    expect(sent('OWNER')).toHaveLength(1);
  });

  it('посторонний не видит заявок и не может нажимать кнопки', async () => {
    const { id } = await book();
    tg.calls.length = 0;
    await text('owner', 999, '🆕 Новые заявки');
    expect(lastText('OWNER')).toContain('служебный бот');
    await press('owner', 999, `rq:ok:${id}`);
    expect(await status(id)).toBe('NEW');
  });
});

describe('заявка: решения мастера', () => {
  it('подтверждение: статус, карточка обновлена, повторное нажатие ничего не ломает', async () => {
    const { id } = await book();
    await press('owner', OWNER, `rq:ok:${id}`);
    expect(await status(id)).toBe('CONFIRMED');
    expect(sent('OWNER', 'editMessageText').at(-1)?.body.text).toContain('Подтверждена');
    await press('owner', OWNER, `rq:ok:${id}`);
    const n = await db.query<{ n: number }>(`select count(*)::int as n from appointments where request_id = $1 and status = 'CONFIRMED'`, [id]);
    expect(n[0].n).toBe(1);
    expect(await slotStatus(date, '10:00')).toBe('busy');
  });

  it('клиент с привязанным Telegram получает подтверждение', async () => {
    const { id, link } = await book();
    await text('client', CLIENT_TG, `/start ${link.split('start=')[1]}`);
    expect(lastText('CLIENT')).toContain(`№${id} привязана`);
    await press('owner', OWNER, `rq:ok:${id}`);
    expect(lastText('CLIENT')).toContain(`Запись №${id} подтверждена`);
  });

  it('отклонение с причиной освобождает окно и сообщает причину клиенту', async () => {
    const { id, link } = await book();
    await text('client', CLIENT_TG, `/start ${link.split('start=')[1]}`);
    await press('owner', OWNER, `rq:no:${id}`);
    await press('owner', OWNER, `rqr:${id}:custom`);
    await text('owner', OWNER, 'Нет нужной краски');
    expect(await status(id)).toBe('REJECTED');
    expect(await slotStatus(date, '10:00')).toBe('free');
    expect(lastText('CLIENT')).toContain('Нет нужной краски');
  });

  it('другое время: старое окно свободно, новое держится; клиенту приходит выбор', async () => {
    const { id, link } = await book();
    await text('client', CLIENT_TG, `/start ${link.split('start=')[1]}`);
    await press('owner', OWNER, `pt:${id}:${date2.replace(/-/g, '')}:1400`);
    expect(await status(id)).toBe('PENDING');
    expect(await slotStatus(date, '10:00')).toBe('free');
    expect(await slotStatus(date2, '14:00')).toBe('busy');
    expect(JSON.stringify(sent('CLIENT').at(-1)?.body.reply_markup)).toContain(`cl:acc:${id}`);
    await press('owner', OWNER, `rq:ok:${id}`);
    const [r] = await db.query<{ d: string; t: string }>(`select slot_date::text as d, to_char(slot_time,'HH24:MI') as t from requests where id = $1`, [id]);
    expect(r).toEqual({ d: date2, t: '14:00' });
  });

  it('перенос подтверждённой записи и запрет на занятое время', async () => {
    const a = await book('10:00');
    const b = await book('12:00');
    await press('owner', OWNER, `rq:ok:${a.id}`);
    await press('owner', OWNER, `pt:${a.id}:${date.replace(/-/g, '')}:1200`);
    expect(tg.calls.at(-1)?.method === 'editMessageText' || sent('OWNER', 'answerCallbackQuery').at(-1)?.body.text).toBeTruthy();
    expect(String(sent('OWNER', 'answerCallbackQuery').at(-1)?.body.text)).toContain('занято');
    await press('owner', OWNER, `pt:${a.id}:${date.replace(/-/g, '')}:1500`);
    expect(await slotStatus(date, '10:00')).toBe('free');
    expect(await slotStatus(date, '15:00')).toBe('busy');
    expect(await status(b.id)).toBe('NEW');
  });

  it('отмена и «выполнена»', async () => {
    const a = await book('10:00');
    const b = await book('11:00');
    await press('owner', OWNER, `rq:ok:${a.id}`);
    await press('owner', OWNER, `rq:ok:${b.id}`);
    await press('owner', OWNER, `rq:cxy:${a.id}`);
    await press('owner', OWNER, `rq:dn:${b.id}`);
    expect(await status(a.id)).toBe('CANCELLED');
    expect(await status(b.id)).toBe('COMPLETED');
    expect(await slotStatus(date, '10:00')).toBe('free');
  });

  it('мастер пишет клиенту, ответ уходит в клиентский бот', async () => {
    const { id, link } = await book();
    await text('client', CLIENT_TG, `/start ${link.split('start=')[1]}`);
    await press('owner', OWNER, `rq:wr:${id}`);
    await text('owner', OWNER, 'Приезжайте на 15 минут раньше');
    expect(lastText('CLIENT')).toContain('Приезжайте на 15 минут раньше');
  });
});

describe('расписание из бота', () => {
  it('занять и освободить окно вручную', async () => {
    const d = date.replace(/-/g, '');
    await press('owner', OWNER, `sl:${d}:1300`);
    expect(await slotStatus(date, '13:00')).toBe('busy');
    await press('owner', OWNER, `sl:${d}:1300`);
    expect(await slotStatus(date, '13:00')).toBe('free');
  });

  it('выходной нельзя поставить на день с записями; без записей — можно', async () => {
    await book('10:00');
    await press('owner', OWNER, `dof:${date.replace(/-/g, '')}:0`);
    expect(String(sent('OWNER', 'answerCallbackQuery').at(-1)?.body.text)).toContain('есть записи');
    await press('owner', OWNER, `dof:${date2.replace(/-/g, '')}:0`);
    const res = await getSlots(new Request(`https://api.test/api/slots?date=${date2}`), db);
    expect(((await res.json()) as { slots: unknown[] }).slots).toEqual([]);
  });

  it('рабочие часы и длительность окна', async () => {
    await press('owner', OWNER, 'whc:3:10:16');
    await press('owner', OWNER, 'wdur:120');
    const res = await getSlots(new Request(`https://api.test/api/slots?date=${date}`), db);
    const slots = ((await res.json()) as { slots: { time: string }[] }).slots.map((s) => s.time);
    expect(slots).toEqual(['10:00', '12:00', '14:00']);
  });
});

describe('демо и уведомления', () => {
  it('/demo с кодом даёт доступ, чужой телефон скрыт', async () => {
    await text('owner', 333, '/demo wrong');
    expect(lastText('OWNER')).toContain('не подошёл');
    await text('owner', 333, '/demo secret42');
    expect(lastText('OWNER')).toContain('Демо-доступ');
    await book();
    const card = sent('OWNER').find((c) => c.body.chat_id === 333 && String(c.body.text).includes('Заявка №'));
    expect(String(card?.body.text)).toContain('•••');
    const ownerCard = sent('OWNER').find((c) => c.body.chat_id === OWNER && String(c.body.text).includes('Заявка №'));
    expect(String(ownerCard?.body.text)).not.toContain('•••');
  });

  it('напоминание клиенту накануне — один раз', async () => {
    const { id, link } = await book('10:00', date);
    await text('client', CLIENT_TG, `/start ${link.split('start=')[1]}`);
    await press('owner', OWNER, `rq:ok:${id}`);
    const eve = new Date(date + 'T12:00:00Z');
    eve.setUTCDate(eve.getUTCDate() - 1);
    const at = toInstant(eve.toISOString().slice(0, 10), 18 * 60 + 5, 'Europe/Moscow');
    await dailyJobs(db, env, at);
    await dailyJobs(db, env, at);
    const { processOutbox } = await import('../src/outbox.ts');
    await processOutbox(db, env);
    expect(sent('CLIENT').filter((c) => String(c.body.text).includes('Напоминаем'))).toHaveLength(1);
  });
});
