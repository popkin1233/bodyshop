import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleWebhook } from '../src/bot/webhook.ts';
import type { Env } from '../src/env.ts';
import { webhookSecret } from '../src/telegram.ts';
import { fakeTelegram, nextWeekday, testDb } from './helpers.ts';

const OWNER = 111;
const ME = 555;
const env: Env = { DATABASE_URL: 'test', OWNER_BOT_TOKEN: 'OWNER', CLIENT_BOT_TOKEN: 'CLIENT', OWNER_IDS: String(OWNER), CLIENT_BOT_USERNAME: 'demo_client_bot' };
const date = nextWeekday(3);

let db: Awaited<ReturnType<typeof testDb>>;
let tg: ReturnType<typeof fakeTelegram>;
let upd = 1;
beforeEach(async () => { db = await testDb(); tg = fakeTelegram(); });
afterEach(() => tg.restore());

async function hook(bot: 'owner' | 'client', update: Record<string, unknown>) {
  const token = bot === 'owner' ? 'OWNER' : 'CLIENT';
  return handleWebhook(new Request(`https://api.test/tg/${bot}`, {
    method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': await webhookSecret(token) },
    body: JSON.stringify({ update_id: upd++, ...update }),
  }), db, env, bot);
}
const from = (id: number) => ({ id, first_name: 'Анна', last_name: 'Смирнова', username: 'anna_s' });
const msg = (bot: 'owner' | 'client', id: number, extra: Record<string, unknown>) =>
  hook(bot, { message: { message_id: upd, from: from(id), chat: { id, type: 'private' }, date: 0, ...extra } });
const text = (bot: 'owner' | 'client', id: number, t: string, extra: Record<string, unknown> = {}) => msg(bot, id, { text: t, ...extra });
const press = (bot: 'owner' | 'client', id: number, data: string) =>
  hook(bot, { callback_query: { id: `cb${upd}`, from: from(id), data, message: { message_id: 1, chat: { id, type: 'private' }, date: 0, text: 'Шаг' } } });
const photo = (id: number, fid: string, group?: string) =>
  msg('client', id, { photo: [{ file_id: `${fid}-s`, width: 90, height: 90, file_size: 1000 }, { file_id: fid, width: 800, height: 600, file_size: 90000 }], ...(group ? { media_group_id: group } : {}) });

const sent = (token: string, method = 'sendMessage') => tg.calls.filter((c) => c.token === token && c.method === method);
const last = (token: string) => String(sent(token).at(-1)?.body.text ?? '');

async function bookViaBot(time = '11:00') {
  await text('client', ME, '/start site');
  await text('client', ME, '📅 Записаться на ремонт');
  await press('client', ME, 'cb:sv:body');
  await press('client', ME, 'cb:mk:Kia');
  await text('client', ME, 'Rio');
  await text('client', ME, '2019');
  await text('client', ME, 'Вмятина на заднем левом крыле');
  await Promise.all([photo(ME, 'f1', 'g1'), photo(ME, 'f2', 'g1'), photo(ME, 'f3', 'g1')]);
  await press('client', ME, 'cb:ph:done');
  await press('client', ME, `cb:dt:${date.replace(/-/g, '')}`);
  await press('client', ME, `cb:tm:${time.replace(':', '')}`);
  await press('client', ME, 'cb:nm:tg');
  await msg('client', ME, { contact: { phone_number: '79161234567', user_id: ME } });
  expect(last('CLIENT')).toContain('Проверьте заявку');
  await press('client', ME, 'cb:send');
  const [r] = await db.query<{ id: string }>('select id::text from requests order by id desc limit 1');
  return Number(r.id);
}

describe('клиентский бот', () => {
  it('старт: приветствие и меню', async () => {
    await text('client', ME, '/start site');
    expect(last('CLIENT')).toContain('Добро пожаловать');
    expect(JSON.stringify(sent('CLIENT').at(-1)?.body.reply_markup)).toContain('Записаться на ремонт');
  });

  it('запись по шагам: заявка в базе, альбом из 3 фото, владелец получил карточку и фото', async () => {
    const id = await bookViaBot();
    expect(sent('CLIENT').some((c) => String(c.body.text).includes(`Ваша заявка №${id} успешно отправлена`))).toBe(true);
    const [r] = await db.query<{ source: string; car: string; status: string; tg: string; n: number }>(
      `select r.source, r.car, r.status, c.tg_user_id::text as tg, (select count(*)::int from request_photos where request_id = r.id) as n
         from requests r join clients c on c.id = r.client_id where r.id = $1`, [id]);
    expect(r).toEqual({ source: 'telegram', car: 'Kia Rio 2019', status: 'NEW', tg: String(ME), n: 3 });
    const album = sent('OWNER', 'sendMediaGroup').at(-1);
    expect(album?.files).toBe(3);
    expect(tg.calls.filter((c) => c.method === 'download' && c.token === 'CLIENT')).toHaveLength(3);
    const card = sent('OWNER').find((c) => String(c.body.text).includes(`Заявка №${id}`));
    expect(String(card?.body.text)).toContain('из Telegram');
    expect(String(card?.body.text)).toContain('Kia Rio 2019');
    // на альбом бот ответил один раз
    expect(sent('CLIENT').filter((c) => String(c.body.text).includes('Фото получены'))).toHaveLength(1);
  });

  it('занятое время при отправке — бот предлагает выбрать другое', async () => {
    await text('client', ME, '📅 Записаться на ремонт');
    await press('client', ME, 'cb:sv:body');
    await press('client', ME, 'cb:mk:Kia');
    await text('client', ME, 'Rio');
    await press('client', ME, 'cb:yr:skip');
    await text('client', ME, 'Царапина');
    await press('client', ME, 'cb:ph:done');
    await press('client', ME, `cb:dt:${date.replace(/-/g, '')}`);
    await press('client', ME, 'cb:tm:1200');
    await press('client', ME, 'cb:nm:tg');
    await text('client', ME, '+7 916 765-43-21');
    // пока клиент думал, окно занял мастер
    await db.query(`select block_slot($1::date, '12:00'::time, 60, null)`, [date]);
    await press('client', ME, 'cb:send');
    expect(last('CLIENT')).toContain('только что заняли');
    expect((await db.query('select 1 from requests')).length).toBe(0);
  });

  it('вопрос мастеру и ответ мастера (reply)', async () => {
    await text('client', ME, '/start');
    await text('client', ME, 'Сколько стоит покрасить бампер?');
    expect(last('CLIENT')).toContain('Передали мастеру');
    const q = sent('OWNER').at(-1)!;
    expect(String(q.body.text)).toContain('Сколько стоит покрасить бампер?');
    expect(String(q.body.text)).toContain('Анна Смирнова');
    expect(String(q.body.text)).not.toContain(String(ME));
    const [copy] = await db.query<{ message_id: number }>('select message_id from owner_copies where chat_id = $1', [OWNER]);
    await text('owner', OWNER, 'От 6000 ₽, приезжайте на осмотр', { reply_to_message: { message_id: copy.message_id, chat: { id: OWNER, type: 'private' }, date: 0 } });
    expect(last('CLIENT')).toContain('От 6000 ₽');
  });

  it('«Перезвоните мне» с отправкой контакта', async () => {
    await text('client', ME, '/start');
    await press('client', ME, 'cl:cb');
    expect(last('CLIENT')).toContain('На какой номер');
    await msg('client', ME, { contact: { phone_number: '+79161112233', user_id: ME } });
    expect(last('CLIENT')).toContain('перезвонит');
    expect(last('OWNER')).toContain('Просит перезвонить');
    expect(last('OWNER')).toContain('+7');
  });

  it('предложенное время: клиент соглашается — запись подтверждена', async () => {
    const id = await bookViaBot('10:00');
    await press('owner', OWNER, `pt:${id}:${date.replace(/-/g, '')}:1500`);
    expect(JSON.stringify(sent('CLIENT').at(-1)?.body.reply_markup)).toContain(`cl:acc:${id}`);
    await press('client', ME, `cl:acc:${id}`);
    const [r] = await db.query<{ status: string; t: string }>(`select status, to_char(slot_time,'HH24:MI') as t from requests where id = $1`, [id]);
    expect(r).toEqual({ status: 'CONFIRMED', t: '15:00' });
    expect(last('OWNER')).toContain('Клиент согласился');
  });

  it('предложенное время: отказ освобождает окно, чужую заявку трогать нельзя', async () => {
    const id = await bookViaBot('10:00');
    await press('owner', OWNER, `pt:${id}:${date.replace(/-/g, '')}:1600`);
    await press('client', 999, `cl:dec:${id}`);
    expect((await db.query<{ status: string }>('select status from requests where id = $1', [id]))[0].status).toBe('PENDING');
    await press('client', ME, `cl:dec:${id}`);
    expect((await db.query<{ status: string }>('select status from requests where id = $1', [id]))[0].status).toBe('CANCELLED');
    expect(last('OWNER')).toContain('отказался');
  });

  it('«Моей марки нет» — клиент пишет марку сам', async () => {
    await text('client', ME, '📅 Записаться на ремонт');
    await press('client', ME, 'cb:sv:body');
    expect(JSON.stringify(sent('CLIENT').at(-1)?.body.reply_markup)).toContain('Моей марки нет');
    await press('client', ME, 'cb:mkx');
    expect(last('CLIENT')).toContain('Напишите марку');
    await text('client', ME, 'Exeed');
    expect(last('CLIENT')).toContain('Шаг 3 из 10');
    const [u] = await db.query<{ make: string }>(`select state #>> '{d,make}' as make from telegram_users where bot = 'client' and tg_id = $1`, [ME]);
    expect(u.make).toBe('Exeed');
  });

  it('мои записи и отмена клиентом', async () => {
    const id = await bookViaBot();
    await text('client', ME, '🗂 Мои записи');
    expect(last('CLIENT')).toContain(`№${id}`);
    await press('client', ME, `cl:cx:${id}`);
    expect((await db.query<{ status: string }>('select status from requests where id = $1', [id]))[0].status).toBe('CANCELLED');
    expect(last('OWNER')).toContain('Клиент отменил');
  });
});
