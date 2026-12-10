import { bots } from '../../../brand/bots.ts';
import { bookingServices } from '../../../brand/services.ts';
import { site } from '../../../brand/site.ts';
import { formatPhone, isValidPhone, phoneDigits } from '../../../src/lib/phone.ts';
import { cancel, confirm, refreshCards } from '../actions.ts';
import { ownerRecipients } from '../admins.ts';
import { bookingSchema, createBooking, rateLimit } from '../bookings.ts';
import type { Db } from '../db.ts';
import type { Env } from '../env.ts';
import { enqueue, flushRequest, processOutbox } from '../outbox.ts';
import { getRequest, serviceTitle } from '../requests.ts';
import { bookingRange, loadCalendar, loadSettings, slotsFor } from '../schedule.ts';
import {
  answerCallback, editMessage, escapeHtml as e, sendMessage,
  type InlineButton, type InlineKeyboard, type Markup, type ReplyKeyboard, type TgCallback, type TgMessage, type TgUpdate, type TgUser,
} from '../telegram.ts';
import { addDays, humanDate, weekday, type HM, type ISODate } from '../time.ts';
import { setState, touchUser } from '../tgusers.ts';
import { packDate, packTime, unpackDate, unpackTime } from './ownerViews.ts';

/**
 * Клиентский бот: запись на ремонт по шагам, вопросы мастеру, контакты, мои записи.
 * Шаг диалога хранится в telegram_users.state — переживает перезапуски сервера.
 */

const MENU = {
  BOOK: '📅 Записаться на ремонт',
  ASK: '💬 Задать вопрос',
  CONTACT: '📞 Связаться с мастером',
  MINE: '🗂 Мои записи',
} as const;

const menuKeyboard: ReplyKeyboard = {
  keyboard: [[{ text: MENU.BOOK }], [{ text: MENU.ASK }, { text: MENU.CONTACT }], [{ text: MENU.MINE }]],
  resize_keyboard: true,
  is_persistent: true,
};

const MAKES = ['Lada', 'Kia', 'Hyundai', 'Toyota', 'Volkswagen', 'Renault', 'Skoda', 'Nissan', 'Haval', 'Chery', 'Geely', 'BMW', 'Mercedes', 'Audi', 'Mazda'];
const MAX_PHOTOS = 5;
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

type Draft = {
  step: 'service' | 'make' | 'model' | 'year' | 'desc' | 'photos' | 'date' | 'time' | 'name' | 'phone' | 'confirm';
  serviceId?: string;
  make?: string;
  model?: string;
  year?: number | null;
  desc?: string;
  photos?: string[];
  date?: ISODate;
  time?: HM;
  name?: string;
  phone?: string;
  albums?: string[];
};
type State = { mode: 'book'; d: Draft } | { mode: 'ask' } | { mode: 'callback' } | null;

type Ctx = { db: Db; env: Env; token: string; user: TgUser; chatId: number; state: State };

export async function handleClientUpdate(u: TgUpdate, db: Db, env: Env, token: string) {
  const msg = u.message;
  const cb = u.callback_query;
  const from = msg?.from ?? cb?.from;
  if (!from || from.is_bot) return;
  if (msg && msg.chat.type !== 'private') return;
  const payload = msg?.text?.startsWith('/start') ? msg.text.slice(6).trim() || null : null;
  const { state } = await touchUser(db, 'client', from, payload);
  const c: Ctx = { db, env, token, user: from, chatId: from.id, state: state as State };
  if (msg) return onMessage(c, msg, payload);
  if (cb) return onCallback(c, cb);
}

const say = (c: Ctx, text: string, markup?: Markup) => sendMessage(c.token, c.chatId, text, markup);
const save = (c: Ctx, s: State) => setState(c.db, 'client', c.user.id, s as Record<string, unknown> | null);
const cancelRow: InlineButton[] = [{ text: '✖️ Отменить запись', callback_data: 'cl:quit' }];

/* ─────────── Сообщения ─────────── */

async function onMessage(c: Ctx, m: TgMessage, payload: string | null) {
  const text = (m.text ?? '').trim();

  if (text.startsWith('/start')) {
    await save(c, null);
    if (payload?.startsWith('r_')) {
      const linked = await linkRequest(c.db, c.user, payload.slice(2));
      if (linked) {
        return say(c, `✅ Заявка №${linked} привязана к Telegram.\nКак только мастер подтвердит время, мы напишем сюда. Здесь же можно задать вопрос мастеру.`, menuKeyboard);
      }
    }
    if (payload === 'book') return startBooking(c);
    return say(c, bots.client.welcome, menuKeyboard);
  }
  if (text === '/book' || text === MENU.BOOK) return startBooking(c);
  if (text === MENU.ASK) {
    await save(c, { mode: 'ask' });
    return say(c, '💬 Напишите ваш вопрос одним сообщением — мастер ответит сюда же.\nМожно приложить фото повреждения.', { inline_keyboard: [[{ text: 'Отмена', callback_data: 'cl:menu' }]] });
  }
  if (text === MENU.CONTACT) return contact(c);
  if (text === MENU.MINE) return mine(c);
  if (text === '/menu') {
    await save(c, null);
    return say(c, 'Главное меню 👇', menuKeyboard);
  }

  const st = c.state;
  if (st?.mode === 'book') return bookingInput(c, st.d, m);
  if (st?.mode === 'callback') return callbackPhone(c, m);
  // Любое другое сообщение — вопрос мастеру (не ограничиваем кнопками)
  return question(c, m);
}

/* ─────────── Вопрос мастеру ─────────── */

async function question(c: Ctx, m: TgMessage) {
  const body = (m.text ?? m.caption ?? '').trim().slice(0, 3000);
  const photo = m.photo ? pickPhoto(m.photo) : null;
  if (!body && !photo) return say(c, 'Пока я понимаю только текст и фото. Напишите вопрос словами 🙂', menuKeyboard);
  if (!(await rateLimit(c.db, `ask:${c.user.id}`, 20, 60))) return say(c, 'Вы отправили много сообщений подряд. Мастер скоро ответит — подождите немного.');
  await c.db.query(
    `insert into messages (client_tg_id, direction, kind, body, photo_file_ids) values ($1, 'in', 'question', $2, $3)`,
    [c.user.id, body || null, photo ? [photo] : null],
  );
  await enqueue(c.db, 'owner_question', { client_tg_id: c.user.id, kind: 'question', text: body, photos: photo ? [photo] : [] });
  await processOutbox(c.db, c.env, { limit: 5 });
  await processOutbox(c.db, c.env, { limit: 5 });
  const first = c.state?.mode === 'ask';
  if (first) await save(c, null);
  return say(c, first ? '✓ Передали мастеру. Ответ придёт сюда — обычно в течение рабочего дня.' : '✓ Передали мастеру.', menuKeyboard);
}

function pickPhoto(sizes: NonNullable<TgMessage['photo']>) {
  const ok = sizes.filter((p) => !p.file_size || p.file_size <= MAX_PHOTO_BYTES);
  return ok.at(-1)?.file_id ?? null;
}

/* ─────────── Связаться с мастером ─────────── */

async function contact(c: Ctx) {
  const ct = site.contacts;
  const route = `https://yandex.ru/maps/?rtext=~${ct.map.lat},${ct.map.lon}&rtt=auto`;
  return say(c, [
    `📞 <b>${e(site.brand.name)}</b>`,
    '',
    `Телефон: ${e(ct.phone)}`,
    `Адрес: ${e(ct.address)}${ct.addressNote ? `\n${e(ct.addressNote)}` : ''}`,
    `Часы работы:\n${ct.hours.map((h) => `${e(h.days)}: ${e(h.time)}`).join('\n')}`,
    '',
    'Можно позвонить, попросить перезвонить или написать мастеру прямо здесь.',
  ].join('\n'), {
    inline_keyboard: [
      [{ text: '📲 Перезвоните мне', callback_data: 'cl:cb' }],
      [{ text: '✍️ Написать мастеру', callback_data: 'cl:ask' }],
      [{ text: '🗺 Построить маршрут', url: route }, { text: '🌐 Сайт', url: site.url }],
    ],
  });
}

async function requestCallback(c: Ctx) {
  const phone = await knownPhone(c);
  if (phone) return sendCallbackRequest(c, phone);
  await save(c, { mode: 'callback' });
  return say(c, 'На какой номер перезвонить? Нажмите кнопку ниже или напишите номер.', phoneKeyboard);
}

const normalizePhone = (raw: string) => (raw.trim().startsWith('+') || raw.replace(/\D/g, '').length < 11 ? raw : `+${raw.trim()}`);

async function callbackPhone(c: Ctx, m: TgMessage) {
  const normalized = normalizePhone(m.contact?.phone_number ?? m.text ?? '');
  if (!isValidPhone(normalized)) return say(c, 'Не похоже на номер телефона. Пример: +7 900 123-45-67', phoneKeyboard);
  await save(c, null);
  await c.db.query(
    `insert into clients (name, phone, tg_user_id, tg_username) values ($1, $2, $3, $4)
     on conflict (phone) do update set tg_user_id = excluded.tg_user_id, tg_username = coalesce(excluded.tg_username, clients.tg_username), updated_at = now()`,
    [displayName(c.user), phoneDigits(normalized), c.user.id, c.user.username ?? null],
  );
  return sendCallbackRequest(c, phoneDigits(normalized));
}

async function sendCallbackRequest(c: Ctx, phone: string) {
  if (!(await rateLimit(c.db, `cb:${c.user.id}`, 3, 60 * 24))) return say(c, 'Мы уже получили вашу просьбу — мастер перезвонит.', menuKeyboard);
  await enqueue(c.db, 'owner_question', { client_tg_id: c.user.id, kind: 'callback', text: `Перезвонить на ${formatPhone(phone)}` });
  await processOutbox(c.db, c.env, { limit: 5 });
  await processOutbox(c.db, c.env, { limit: 5 });
  return say(c, `✓ Мастер перезвонит на ${formatPhone(phone)} в рабочее время.`, menuKeyboard);
}

const phoneKeyboard: ReplyKeyboard = {
  keyboard: [[{ text: '📱 Отправить мой номер', request_contact: true }], [{ text: MENU.CONTACT }]],
  resize_keyboard: true,
  one_time_keyboard: true,
};

async function knownPhone(c: Ctx) {
  const [r] = await c.db.query<{ phone: string }>('select phone from clients where tg_user_id = $1 order by updated_at desc limit 1', [c.user.id]);
  return r?.phone ?? null;
}

const displayName = (u: TgUser) => [u.first_name, u.last_name].filter(Boolean).join(' ').slice(0, 60) || 'Клиент';

/* ─────────── Мои записи ─────────── */

async function mine(c: Ctx) {
  await save(c, null);
  const rows = await c.db.query<{ id: string; status: string; d: ISODate; t: HM; pd: ISODate | null; pt: HM | null; service_id: string }>(
    `select r.id::text, r.status, r.slot_date::text as d, to_char(r.slot_time, 'HH24:MI') as t,
            r.proposed_date::text as pd, to_char(r.proposed_time, 'HH24:MI') as pt, r.service_id
       from requests r join clients cl on cl.id = r.client_id
      where cl.tg_user_id = $1 and r.status in ('NEW', 'PENDING', 'CONFIRMED') and r.slot_date >= current_date - 1
      order by r.slot_date, r.slot_time limit 10`,
    [c.user.id],
  );
  if (!rows.length) return say(c, 'Активных записей нет.', { inline_keyboard: [[{ text: '📅 Записаться', callback_data: 'cl:book' }]] });
  const label: Record<string, string> = { NEW: '🕒 ждёт подтверждения мастера', PENDING: '↪️ мастер предложил другое время', CONFIRMED: '✅ подтверждена' };
  const lines = rows.map((r) => {
    const when = r.status === 'PENDING' && r.pd ? `${humanDate(r.pd)}, ${r.pt}` : `${humanDate(r.d)}, ${r.t}`;
    return `<b>№${r.id}</b> · ${when}\n${e(serviceTitle(r.service_id))} · ${label[r.status]}`;
  });
  const kb: InlineButton[][] = rows.map((r) =>
    r.status === 'PENDING'
      ? [{ text: `✅ №${r.id}: подходит`, callback_data: `cl:acc:${r.id}` }, { text: '❌ Не подходит', callback_data: `cl:dec:${r.id}` }]
      : [{ text: `Отменить №${r.id}`, callback_data: `cl:cx:${r.id}` }]);
  return say(c, `🗂 <b>Ваши записи</b>\n\n${lines.join('\n\n')}`, { inline_keyboard: kb });
}

/* ─────────── Запись по шагам ─────────── */

async function startBooking(c: Ctx) {
  const d: Draft = { step: 'service' };
  await save(c, { mode: 'book', d });
  await say(c, '📅 <b>Запись на ремонт</b>\nОтветьте на несколько вопросов — это займёт пару минут.', { remove_keyboard: true });
  return ask(c, d);
}

/** Задать вопрос текущего шага */
async function ask(c: Ctx, d: Draft, prefix = '') {
  const p = prefix ? `${prefix}\n\n` : '';
  switch (d.step) {
    case 'service':
      return say(c, `${p}<b>Шаг 1 из 10.</b> Что нужно сделать?`, {
        inline_keyboard: [...bookingServices.map((s) => [{ text: s.title, callback_data: `cb:sv:${s.id}` }]), cancelRow],
      });
    case 'make':
      return say(c, `${p}<b>Шаг 2 из 10.</b> Марка автомобиля? Выберите или напишите.`, {
        inline_keyboard: [
          ...chunk(MAKES.map((mk) => ({ text: mk, callback_data: `cb:mk:${mk}` })), 3),
          [{ text: '✍️ Моей марки нет — напишу сам', callback_data: 'cb:mkx' }],
          backRow('service'), cancelRow,
        ],
      });
    case 'model':
      return say(c, `${p}<b>Шаг 3 из 10.</b> Модель? Напишите, например: <i>Rio</i>, <i>Camry</i>, <i>Vesta</i>.`, { inline_keyboard: [backRow('make'), cancelRow] });
    case 'year':
      return say(c, `${p}<b>Шаг 4 из 10.</b> Год выпуска? Напишите числом или пропустите.`, {
        inline_keyboard: [[{ text: 'Пропустить', callback_data: 'cb:yr:skip' }], backRow('model'), cancelRow],
      });
    case 'desc':
      return say(c, `${p}<b>Шаг 5 из 10.</b> Опишите проблему: что и где повреждено.\n<i>Например: вмятина на заднем левом крыле после парковки.</i>`, { inline_keyboard: [backRow('year'), cancelRow] });
    case 'photos':
      return say(c, `${p}<b>Шаг 6 из 10.</b> Пришлите фото повреждения (до ${MAX_PHOTOS}) — мастер заранее оценит объём работ. Или пропустите.`, {
        inline_keyboard: [[{ text: d.photos?.length ? `Дальше → (фото: ${d.photos.length})` : 'Без фото →', callback_data: 'cb:ph:done' }], backRow('desc'), cancelRow],
      });
    case 'date':
      return say(c, `${p}<b>Шаг 7 из 10.</b> Выберите удобный день:`, await dateKeyboard(c));
    case 'time':
      return say(c, `${p}<b>Шаг 8 из 10.</b> ${humanDate(d.date!)} — выберите время:`, await timeKeyboard(c, d.date!));
    case 'name':
      return say(c, `${p}<b>Шаг 9 из 10.</b> Как к вам обращаться? Напишите имя.`, {
        inline_keyboard: [...(c.user.first_name ? [[{ text: `Я — ${displayName(c.user)}`, callback_data: 'cb:nm:tg' }]] : []), backRow('date'), cancelRow],
      });
    case 'phone':
      return say(c, `${p}<b>Шаг 10 из 10.</b> Телефон для связи — нажмите кнопку внизу или напишите номер.`, phoneKeyboard);
    case 'confirm':
      return say(c, `${p}${summary(d)}`, {
        inline_keyboard: [
          [{ text: '✅ Отправить заявку', callback_data: 'cb:send' }],
          [{ text: '✏️ Заполнить заново', callback_data: 'cl:book' }, { text: '✖️ Отмена', callback_data: 'cl:quit' }],
        ],
      });
  }
}

const backRow = (to: Draft['step']): InlineButton[] => [{ text: '← Назад', callback_data: `cb:back:${to}` }];
const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const carLine = (d: Draft) => [d.make, d.model, d.year].filter(Boolean).join(' ');

function summary(d: Draft) {
  return [
    '📋 <b>Проверьте заявку</b>',
    '',
    `🔧 ${e(serviceTitle(d.serviceId!))}`,
    `🚗 ${e(carLine(d))}`,
    `📝 ${e(d.desc!)}`,
    ...(d.photos?.length ? [`📷 Фото: ${d.photos.length}`] : []),
    `📅 ${humanDate(d.date!)}, ${d.time}`,
    `👤 ${e(d.name!)}`,
    `📞 ${formatPhone(d.phone!)}`,
    '',
    `<i>Нажимая «Отправить», вы соглашаетесь на обработку персональных данных (<a href="${site.url}privacy.html">политика</a>).</i>`,
  ].join('\n');
}

async function dateKeyboard(c: Ctx): Promise<InlineKeyboard> {
  const s = await loadSettings(c.db);
  const range = bookingRange(s, new Date());
  const to = addDays(range.from, 13) < range.to ? addDays(range.from, 13) : range.to;
  const cal = await loadCalendar(c.db, range.from, to);
  const WD = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  const btns: InlineButton[] = [];
  for (let d = range.from; d <= to; d = addDays(d, 1)) {
    if (!slotsFor(cal, d, new Date()).some((x) => x.status === 'free')) continue;
    btns.push({ text: `${WD[weekday(d)]} ${d.slice(8, 10)}.${d.slice(5, 7)}`, callback_data: `cb:dt:${packDate(d)}` });
  }
  if (!btns.length) return { inline_keyboard: [[{ text: 'Свободных дней нет — написать мастеру', callback_data: 'cl:ask' }], cancelRow] };
  return { inline_keyboard: [...chunk(btns, 3), backRow('photos'), cancelRow] };
}

async function timeKeyboard(c: Ctx, date: ISODate): Promise<InlineKeyboard> {
  const cal = await loadCalendar(c.db, date, date);
  const free = slotsFor(cal, date, new Date()).filter((s) => s.status === 'free');
  return {
    inline_keyboard: [
      ...chunk(free.map((s) => ({ text: s.time, callback_data: `cb:tm:${packTime(s.time)}` })), 4),
      [{ text: '← Другой день', callback_data: 'cb:back:date' }],
      cancelRow,
    ],
  };
}

/** Текст или фото на шаге записи */
async function bookingInput(c: Ctx, d: Draft, m: TgMessage) {
  const text = (m.text ?? '').trim();
  const next = async (patch: Partial<Draft>, prefix = '') => {
    const nd = { ...d, ...patch };
    await save(c, { mode: 'book', d: nd });
    return ask(c, nd, prefix);
  };

  if (d.step === 'photos' && m.photo) return addPhoto(c, m);
  if (d.step === 'phone') {
    const normalized = normalizePhone(m.contact?.phone_number ?? text);
    if (!isValidPhone(normalized)) return say(c, 'Не похоже на номер телефона. Пример: +7 900 123-45-67', phoneKeyboard);
    await say(c, '👍', menuKeyboard);
    return next({ phone: phoneDigits(normalized), step: 'confirm' });
  }
  if (!text) return ask(c, d, 'На этом шаге нужен текст.');

  switch (d.step) {
    case 'make':
      if (text.length < 2 || text.length > 30) return ask(c, d, 'Напишите марку, например: Kia.');
      return next({ make: text, step: 'model' });
    case 'model':
      if (text.length > 40) return ask(c, d, 'Слишком длинно — достаточно названия модели.');
      return next({ model: text, step: 'year' });
    case 'year': {
      const y = Number(text);
      const now = new Date().getFullYear();
      if (!Number.isInteger(y) || y < 1960 || y > now + 1) return ask(c, d, `Год — число от 1960 до ${now + 1}. Или нажмите «Пропустить».`);
      return next({ year: y, step: 'desc' });
    }
    case 'desc':
      if (text.length < 3) return ask(c, d, 'Опишите чуть подробнее.');
      return next({ desc: text.slice(0, 1000), step: 'photos' });
    case 'photos':
      return ask(c, d, 'Пришлите фото или нажмите кнопку «Дальше».');
    case 'name':
      if (text.length < 2 || text.length > 60) return ask(c, d, 'Напишите имя (от 2 букв).');
      return next({ name: text, step: 'phone' });
    default:
      return ask(c, d, 'Выберите вариант кнопкой 👇');
  }
}

/**
 * Фото на шаге 6. Альбом приходит отдельными событиями почти одновременно —
 * добавляем атомарно в базе, чтобы ни одно фото не потерялось, и отвечаем один раз на альбом.
 */
async function addPhoto(c: Ctx, m: TgMessage) {
  const fileId = pickPhoto(m.photo!);
  if (!fileId) return say(c, 'Фото слишком большое — пришлите поменьше.');
  const group = (m as { media_group_id?: string }).media_group_id ?? null;
  // Обновление строки идёт под блокировкой: каждое событие видит результат предыдущего.
  // Рядом с фото храним id альбома — по нему понимаем, первое ли это фото альбома.
  const g = group ?? '';
  const [r] = await c.db.query<{ n: number; same: number }>(
    `update telegram_users t
        set state = jsonb_set(jsonb_set(t.state,
              '{d,photos}', coalesce(t.state #> '{d,photos}', '[]'::jsonb) || to_jsonb($2::text)),
              '{d,albums}', coalesce(t.state #> '{d,albums}', '[]'::jsonb) || to_jsonb($3::text))
      where t.bot = 'client' and t.tg_id = $1
        and t.state #>> '{d,step}' = 'photos'
        and jsonb_array_length(coalesce(t.state #> '{d,photos}', '[]'::jsonb)) < $4
      returning jsonb_array_length(t.state #> '{d,photos}')::int as n,
                (select count(*)::int from jsonb_array_elements_text(t.state #> '{d,albums}') x where x = $3 and $3 <> '') as same`,
    [c.user.id, fileId, g, MAX_PHOTOS],
  );
  if (!r) {
    const [o] = await c.db.query<{ same: number }>(
      `select (select count(*)::int from jsonb_array_elements_text(coalesce(state #> '{d,albums}', '[]'::jsonb)) x where x = $2 and $2 <> '') as same
         from telegram_users where bot = 'client' and tg_id = $1`,
      [c.user.id, g],
    );
    if (o?.same) return; // лишние фото того же альбома — молча
    return say(c, `Можно приложить не больше ${MAX_PHOTOS} фото.`, { inline_keyboard: [[{ text: 'Дальше →', callback_data: 'cb:ph:done' }]] });
  }
  if (r.same > 1) return; // на альбом отвечаем один раз
  return say(c, group ? '📷 Фото получены.' : `📷 Фото ${r.n} из ${MAX_PHOTOS} получено.`, {
    inline_keyboard: [[{ text: 'Дальше →', callback_data: 'cb:ph:done' }], [{ text: '🗑 Убрать фото', callback_data: 'cb:ph:clear' }]],
  });
}

async function bookingCallback(c: Ctx, cb: TgCallback, parts: string[]) {
  if (c.state?.mode !== 'book') {
    await answerCallback(c.token, cb.id, 'Эта запись уже неактуальна — начните заново', true);
    return startBooking(c);
  }
  // свежий черновик (фото добавляются атомарно в базе)
  const [fresh] = await c.db.query<{ s: string }>(`select state::text as s from telegram_users where bot = 'client' and tg_id = $1`, [c.user.id]);
  const d = (JSON.parse(fresh.s) as { d: Draft }).d;
  const [act, arg] = parts;
  const go = async (patch: Partial<Draft>, prefix = '') => {
    await answerCallback(c.token, cb.id);
    const nd = { ...d, ...patch };
    await save(c, { mode: 'book', d: nd });
    // убрать кнопки у предыдущего вопроса, чтобы старые нажатия не путали
    if (cb.message?.text) await editMessage(c.token, c.chatId, cb.message.message_id, e(cb.message.text.split('\n')[0]) + ' ✓').catch(() => undefined);
    return ask(c, nd, prefix);
  };

  switch (act) {
    case 'sv': return bookingServices.some((s) => s.id === arg) ? go({ serviceId: arg, step: 'make' }) : answerCallback(c.token, cb.id);
    case 'mk': return go({ make: (arg ?? '').slice(0, 30), step: 'model' });
    case 'mkx':
      await answerCallback(c.token, cb.id);
      return say(c, '✍️ Напишите марку автомобиля одним сообщением, например: <i>Exeed</i>, <i>Tank</i>, <i>Subaru</i>.', { inline_keyboard: [backRow('make'), cancelRow] });
    case 'yr': return go({ year: null, step: 'desc' });
    case 'ph':
      if (arg === 'clear') return go({ photos: [], albums: [], step: 'photos' }, 'Фото убраны.');
      return d.step === 'photos' ? go({ step: 'date' }) : answerCallback(c.token, cb.id);
    case 'dt': return go({ date: unpackDate(arg), step: 'time' });
    case 'tm': return go({ time: unpackTime(arg), step: 'name' });
    case 'nm': return go({ name: displayName(c.user), step: 'phone' });
    case 'back':
      return ['service', 'make', 'model', 'year', 'desc', 'photos', 'date'].includes(arg) ? go({ step: arg as Draft['step'] }) : answerCallback(c.token, cb.id);
    case 'send': return submit(c, cb, d);
  }
  return answerCallback(c.token, cb.id);
}

async function submit(c: Ctx, cb: TgCallback, d: Draft) {
  if (d.step !== 'confirm') return answerCallback(c.token, cb.id);
  if (!(await rateLimit(c.db, `tgbook:${c.user.id}`, 4, 60 * 24))) {
    return answerCallback(c.token, cb.id, 'Сегодня вы уже отправили несколько заявок. Если нужно изменить запись — напишите мастеру.', true);
  }
  const parsed = bookingSchema.safeParse({
    serviceId: d.serviceId, partId: null, date: d.date, time: d.time, name: d.name,
    phone: `+${d.phone}`, car: carLine(d), comment: d.desc, consent: true, website: '',
  });
  if (!parsed.success) {
    await answerCallback(c.token, cb.id, 'Что-то заполнено не так — давайте проверим', true);
    return startBooking(c);
  }
  const res = await createBooking(c.db, parsed.data, {
    source: 'telegram', tgId: c.user.id, tgUsername: c.user.username ?? null,
    carMake: d.make ?? null, carModel: d.model ?? null, carYear: d.year ?? null,
  });
  if (!res.ok) {
    await answerCallback(c.token, cb.id);
    const nd: Draft = { ...d, step: 'time', time: undefined };
    await save(c, { mode: 'book', d: nd });
    return ask(c, nd, '😕 Это время только что заняли. Выберите другое:');
  }
  await answerCallback(c.token, cb.id, 'Заявка отправлена');
  for (const f of d.photos ?? []) {
    await c.db.query(`insert into request_photos (request_id, source, mime, client_file_id) values ($1, 'telegram', 'image/jpeg', $2)`, [res.id, f]);
  }
  await c.db.query('update requests set link_token = null where id = $1', [res.id]);
  await save(c, null);
  if (cb.message) await editMessage(c.token, c.chatId, cb.message.message_id, summary(d).replace('Проверьте заявку', `Заявка №${res.id}`));
  await say(c, `Ваша заявка №${res.id} успешно отправлена!\nОжидайте подтверждения от мастера. Мы сообщим вам, как только запись будет согласована.`, menuKeyboard);
  await flushRequest(c.db, c.env, res.id);
}

/* ─────────── Кнопки ─────────── */

async function onCallback(c: Ctx, cb: TgCallback) {
  const parts = (cb.data ?? '').split(':');
  const [head, act, arg] = parts;
  if (head === 'cb') return bookingCallback(c, cb, parts.slice(1));
  if (head !== 'cl') return answerCallback(c.token, cb.id);
  switch (act) {
    case 'book':
      await answerCallback(c.token, cb.id);
      return startBooking(c);
    case 'quit':
      await answerCallback(c.token, cb.id, 'Запись отменена');
      await save(c, null);
      return say(c, 'Хорошо, отменили. Если передумаете — нажмите «Записаться на ремонт».', menuKeyboard);
    case 'menu':
      await answerCallback(c.token, cb.id);
      await save(c, null);
      return say(c, 'Главное меню 👇', menuKeyboard);
    case 'ask':
      await answerCallback(c.token, cb.id);
      await save(c, { mode: 'ask' });
      return say(c, '💬 Напишите ваш вопрос одним сообщением — мастер ответит сюда же.');
    case 'cb':
      await answerCallback(c.token, cb.id);
      return requestCallback(c);
    case 'cx': return clientCancel(c, cb, Number(arg));
    case 'acc': return acceptProposal(c, cb, Number(arg));
    case 'dec': return declineProposal(c, cb, Number(arg));
  }
  return answerCallback(c.token, cb.id);
}

async function ownRequest(c: Ctx, id: number) {
  if (!Number.isSafeInteger(id)) return null;
  const r = await getRequest(c.db, id);
  return r && r.client.tgId === c.user.id ? r : null;
}

async function notifyOwners(c: Ctx, requestId: number, text: string) {
  for (const chat of await ownerRecipients(c.db, c.env)) {
    await enqueue(c.db, 'owner_text', { request_id: requestId, chat_id: chat, text });
  }
  await processOutbox(c.db, c.env, { requestId });
}

async function clientCancel(c: Ctx, cb: TgCallback, id: number) {
  if (!(await ownRequest(c, id))) return answerCallback(c.token, cb.id, 'Заявка не найдена', true);
  const code = await cancel(c.db, c.env, id, 'client');
  await answerCallback(c.token, cb.id, code === 'ok' ? 'Запись отменена' : 'Запись уже отменена');
  if (code !== 'ok') return;
  if (cb.message) await editMessage(c.token, c.chatId, cb.message.message_id, `Запись №${id} отменена.`);
  await notifyOwners(c, id, `⚪️ Клиент отменил запись №${id}. Окно освобождено.`);
  return say(c, `Запись №${id} отменена. Будем рады видеть вас в другой раз!`, menuKeyboard);
}

async function acceptProposal(c: Ctx, cb: TgCallback, id: number) {
  const r = await ownRequest(c, id);
  if (!r) return answerCallback(c.token, cb.id, 'Заявка не найдена', true);
  if (r.status !== 'PENDING') return answerCallback(c.token, cb.id, 'Предложение уже неактуально', true);
  const code = await confirm(c.db, c.env, id);
  if (code !== 'ok') {
    await answerCallback(c.token, cb.id, 'Не получилось — это время уже недоступно. Мастер свяжется с вами.', true);
    return notifyOwners(c, id, `⚠️ Клиент согласился на предложенное время по №${id}, но окно уже недоступно. Свяжитесь с клиентом.`);
  }
  await answerCallback(c.token, cb.id, 'Запись подтверждена');
  if (cb.message) await editMessage(c.token, c.chatId, cb.message.message_id, `✅ Вы согласились на ${humanDate(r.proposedDate!)}, ${r.proposedTime}.`);
  await notifyOwners(c, id, `✅ Клиент согласился на предложенное время — запись №${id} подтверждена: ${humanDate(r.proposedDate!)}, ${r.proposedTime}.`);
}

async function declineProposal(c: Ctx, cb: TgCallback, id: number) {
  const r = await ownRequest(c, id);
  if (!r) return answerCallback(c.token, cb.id, 'Заявка не найдена', true);
  if (r.status !== 'PENDING') return answerCallback(c.token, cb.id, 'Предложение уже неактуально', true);
  const [{ r: code }] = await c.db.query<{ r: string }>(`select cancel_request($1, 'declined', false) as r`, [id]);
  await answerCallback(c.token, cb.id);
  if (code !== 'ok') return;
  await refreshCards(c.db, c.env, id);
  if (cb.message) await editMessage(c.token, c.chatId, cb.message.message_id, `Вы отказались от предложенного времени по заявке №${id}.`);
  await notifyOwners(c, id, `❌ Клиент отказался от предложенного времени по заявке №${id}. Окно освобождено.`);
  return say(c, 'Понятно. Выберите время, которое удобно вам, или напишите мастеру.', {
    inline_keyboard: [[{ text: '📅 Записаться на другое время', callback_data: 'cl:book' }], [{ text: '✍️ Написать мастеру', callback_data: 'cl:ask' }]],
  });
}

/** Привязать Telegram к заявке по одноразовой ссылке с сайта */
async function linkRequest(db: Db, u: TgUser, token: string) {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(token)) return null;
  const rows = await db.query<{ id: string }>(
    `with r as (
       update requests set link_token = null where link_token = $1 returning id, client_id
     ), c as (
       update clients set tg_user_id = $2, tg_username = coalesce($3, clients.tg_username), updated_at = now()
         from r where clients.id = r.client_id returning clients.id
     ), u as (
       update telegram_users set client_id = (select client_id from r) where bot = 'client' and tg_id = $2
     )
     select id::text from r`,
    [token, u.id, u.username ?? null],
  );
  return rows[0]?.id ?? null;
}
