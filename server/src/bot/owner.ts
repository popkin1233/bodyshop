import { bots } from '../../../brand/bots.ts';
import { cancel, complete, confirm, moveOrPropose, reject, writeToClient, type ActionCode } from '../actions.ts';
import { rateLimit } from '../bookings.ts';
import type { Db } from '../db.ts';
import type { Env } from '../env.ts';
import { processOutbox } from '../outbox.ts';
import { getRequest, ownerCard, ownerCardKeyboard } from '../requests.ts';
import { addDays } from '../time.ts';
import { loadSettings, saveSetting, today, type Settings } from '../schedule.ts';
import {
  answerCallback, editMessage, escapeHtml, sendMessage, sendPhotos,
  type TgCallback, type TgMessage, type TgUpdate,
} from '../telegram.ts';
import { roleOf, setState, touchUser, type Role } from '../tgusers.ts';
import {
  calendarView, contactText, dayEditView, dayListView, durationView, holdView, hoursCloseView, hoursOpenView, hoursView,
  MENU, menuKeyboard, newRequestsView, notifyView, pickDateView, pickTimeView, unpackDate, unpackTime, upcomingView, type View,
} from './ownerViews.ts';

/** Бот владельца: заявки, записи, расписание. Доступ — только владельцу, администраторам и по демо-коду. */

type Ctx = { db: Db; env: Env; token: string; chatId: number; userId: number; role: Role | null; state: Record<string, unknown> | null };

export async function handleOwnerUpdate(u: TgUpdate, db: Db, env: Env, token: string) {
  const msg = u.message;
  const cb = u.callback_query;
  const from = msg?.from ?? cb?.from;
  if (!from || from.is_bot) return;
  if (msg && msg.chat.type !== 'private') return;
  const { state } = await touchUser(db, 'owner', from);
  const role = await roleOf(db, env, from.id);
  const ctx: Ctx = { db, env, token, chatId: msg?.chat.id ?? cb?.message?.chat.id ?? from.id, userId: from.id, role, state };
  if (msg) return onMessage(ctx, msg);
  if (cb) return onCallback(ctx, cb);
}

const send = (c: Ctx, v: View | string) =>
  typeof v === 'string' ? sendMessage(c.token, c.chatId, v) : sendMessage(c.token, c.chatId, v.text, v.keyboard);

const edit = (c: Ctx, messageId: number, v: View) => editMessage(c.token, c.chatId, messageId, v.text, v.keyboard);

const clientBotLink = (env: Env) => (env.CLIENT_BOT_USERNAME ? `https://t.me/${env.CLIENT_BOT_USERNAME}` : null);

/* ─────────── Сообщения ─────────── */

async function onMessage(c: Ctx, m: TgMessage) {
  const text = (m.text ?? '').trim();

  if (/^\/demo(\s|$)/.test(text)) return demo(c, text.slice(5).trim());

  if (!c.role) {
    const link = clientBotLink(c.env);
    return sendMessage(c.token, c.chatId, bots.owner.stranger, link ? { inline_keyboard: [[{ text: 'Открыть бота для записи', url: link }]] } : undefined);
  }

  if (text === '/start' || text === '/menu') {
    await setState(c.db, 'owner', c.userId, null);
    return sendMessage(c.token, c.chatId, `${bots.owner.welcome}${c.role === 'demo' ? '\n\n<i>Демо-доступ на 24 часа. Чужие телефоны скрыты.</i>' : ''}`, menuKeyboard);
  }

  const settings = await loadSettings(c.db);
  switch (text) {
    case MENU.NEW: return send(c, await newRequestsView(c.db));
    case MENU.TODAY: return send(c, await dayListView(c.db, today(settings, new Date()), '📅 Сегодня'));
    case MENU.TOMORROW: return send(c, await dayListView(c.db, addDays(today(settings, new Date()), 1), '📅 Завтра'));
    case MENU.UPCOMING: return send(c, await upcomingView(c.db, settings));
    case MENU.CALENDAR: return send(c, await calendarView(c.db, 0));
    case MENU.HOURS: return send(c, await hoursView(c.db));
    case MENU.NOTIFY: return send(c, await notifyView(c.db));
  }

  // Ждём текст после кнопки: причина отказа или сообщение клиенту
  const st = c.state;
  if (st?.await === 'reject' && text) {
    await setState(c.db, 'owner', c.userId, null);
    const id = Number(st.requestId);
    return report(c, await reject(c.db, c.env, id, text.slice(0, 300)), `❌ Заявка №${id} отклонена. Причина отправлена клиенту.`, id);
  }
  if (st?.await === 'write' && text) {
    await setState(c.db, 'owner', c.userId, null);
    await writeToClient(c.db, Number(st.clientTgId), text.slice(0, 3000), st.requestId ? Number(st.requestId) : null);
    await processOutbox(c.db, c.env, { limit: 5 });
    return send(c, '✓ Отправлено клиенту.');
  }

  // Ответ (reply) на пересланный вопрос клиента или на карточку заявки — уходит клиенту
  if (m.reply_to_message && text) {
    const target = await replyTarget(c, m.reply_to_message.message_id);
    if (target) {
      await writeToClient(c.db, target.clientTgId, text.slice(0, 3000), target.requestId);
      await processOutbox(c.db, c.env, { limit: 5 });
      return send(c, '✓ Ответ отправлен клиенту.');
    }
    return send(c, 'У этого клиента не привязан Telegram — ответить можно только по телефону.');
  }

  return sendMessage(c.token, c.chatId, 'Выберите раздел в меню внизу 👇', menuKeyboard);
}

/** Кому ответить, если мастер ответил на сообщение в чате */
async function replyTarget(c: Ctx, messageId: number) {
  const [q] = await c.db.query<{ tg: string; rid: string | null }>(
    `select client_tg_id::text as tg, request_id::text as rid from owner_copies where chat_id = $1 and message_id = $2`,
    [c.chatId, messageId],
  );
  if (q) return { clientTgId: Number(q.tg), requestId: q.rid ? Number(q.rid) : null };
  const [card] = await c.db.query<{ rid: string; tg: string | null }>(
    `select oc.request_id::text as rid, cl.tg_user_id::text as tg
       from owner_cards oc join requests r on r.id = oc.request_id join clients cl on cl.id = r.client_id
      where oc.chat_id = $1 and oc.message_id = $2`,
    [c.chatId, messageId],
  );
  return card?.tg ? { clientTgId: Number(card.tg), requestId: Number(card.rid) } : null;
}

async function demo(c: Ctx, code: string) {
  if (c.role === 'owner' || c.role === 'admin') return send(c, 'У вас уже полный доступ.');
  if (!(await rateLimit(c.db, `demo:${c.userId}`, 5, 60))) return send(c, 'Слишком много попыток. Попробуйте через час.');
  if (!c.env.DEMO_CODE || code !== c.env.DEMO_CODE) return send(c, 'Код не подошёл. Уточните его у того, кто прислал вам ссылку.');
  await c.db.query(
    `insert into admins (tg_id, role, expires_at) values ($1, 'demo', now() + interval '24 hours')
     on conflict (tg_id) do update set role = 'demo', expires_at = now() + interval '24 hours'`,
    [c.userId],
  );
  const link = clientBotLink(c.env);
  await sendMessage(c.token, c.chatId,
    `✅ <b>Демо-доступ на 24 часа</b>\n\nВы — владелец мастерской. Оставьте заявку как клиент${link ? ` в <a href="${link}">клиентском боте</a>` : ''} или на сайте — она придёт сюда с кнопками.\n\nЧужие телефоны в демо скрыты.`,
    menuKeyboard);
}

/* ─────────── Кнопки ─────────── */

async function onCallback(c: Ctx, cb: TgCallback) {
  const data = cb.data ?? '';
  const msgId = cb.message?.message_id;
  if (!c.role) return answerCallback(c.token, cb.id, 'Нет доступа', true);
  if (data === 'nop') return answerCallback(c.token, cb.id);
  if (data === 'close') {
    await answerCallback(c.token, cb.id);
    if (msgId) await editMessage(c.token, c.chatId, msgId, 'Отменено.');
    return;
  }

  const [head, ...rest] = data.split(':');
  switch (head) {
    case 'rq': return requestAction(c, cb, rest[0], Number(rest[1]));
    case 'rqr': return rejectWithReason(c, cb, Number(rest[0]), rest[1]);
    case 'qa': return answerClient(c, cb, Number(rest[0]));
    case 'pdp': return answerThen(c, cb, null, async () => msgId && edit(c, msgId, await pickDateView(c.db, Number(rest[0]), Number(rest[1]))));
    case 'pd': return answerThen(c, cb, null, async () => msgId && edit(c, msgId, await pickTimeView(c.db, Number(rest[0]), unpackDate(rest[1]))));
    case 'pt': return pickedTime(c, cb, Number(rest[0]), unpackDate(rest[1]), unpackTime(rest[2]));
    case 'cal': return answerThen(c, cb, null, async () => msgId && edit(c, msgId, await calendarView(c.db, Number(rest[0]))));
    case 'day': return answerThen(c, cb, null, async () => msgId && edit(c, msgId, await dayEditView(c.db, unpackDate(rest[0]))));
    case 'sl': return toggleSlot(c, cb, unpackDate(rest[0]), unpackTime(rest[1]));
    case 'dof': return toggleDay(c, cb, unpackDate(rest[0]), rest[1] === '1');
    case 'wh': return hoursAction(c, cb, rest);
    case 'who': return answerThen(c, cb, null, async () => msgId && edit(c, msgId, hoursCloseView(Number(rest[0]), Number(rest[1]))));
    case 'whc': return saveHours(c, cb, Number(rest[0]), Number(rest[1]) * 60, Number(rest[2]) * 60);
    case 'whx': return saveHours(c, cb, Number(rest[0]), null, null);
    case 'wdur': return saveAndShow(c, cb, 'slotMinutes', Number(rest[0]), [30, 45, 60, 90, 120], () => durationView(c.db));
    case 'whold': return saveAndShow(c, cb, 'holdWorkingHours', Number(rest[0]), [4, 8, 12, 24], () => holdView(c.db));
    case 'ns': return toggleNotify(c, cb, rest[0] as keyof Settings);
  }
  return answerCallback(c.token, cb.id);
}

async function answerThen(c: Ctx, cb: TgCallback, _unused: unknown, fn: () => Promise<unknown>) {
  await answerCallback(c.token, cb.id);
  await fn();
}

const CODE_TEXT: Record<ActionCode, string> = {
  ok: 'Готово',
  already: 'Уже сделано',
  bad_status: 'Заявка уже в другом статусе — обновил карточку',
  slot_taken: 'Это время уже занято. Предложите другое время.',
  not_found: 'Заявка не найдена',
  has_bookings: 'На этот день есть записи',
};

/** Ответ на нажатие + при необходимости отдельное сообщение */
async function report(c: Ctx, code: ActionCode, okText: string, requestId?: number, cbId?: string) {
  if (cbId) await answerCallback(c.token, cbId, code === 'ok' ? okText.replace(/<[^>]+>/g, '').slice(0, 190) : CODE_TEXT[code], code !== 'ok' && code !== 'already');
  if (code === 'ok' && !cbId) await send(c, okText);
  if (code === 'ok' && requestId) {
    const r = await getRequest(c.db, requestId);
    if (r && !r.client.tgId && (r.status === 'CONFIRMED' || r.status === 'PENDING' || r.status === 'REJECTED' || r.status === 'CANCELLED')) {
      await send(c, `ℹ️ Клиент по заявке №${requestId} оставил её на сайте без Telegram — сообщите ему по телефону: ${escapeHtml(r.client.phone.replace(/^7(\d{3})(\d{3})(\d{2})(\d{2})$/, '+7 ($1) $2-$3-$4'))}`);
    }
  }
}

async function requestAction(c: Ctx, cb: TgCallback, act: string, id: number) {
  const msgId = cb.message?.message_id;
  switch (act) {
    case 'ok':
      return report(c, await confirm(c.db, c.env, id), `✅ Заявка №${id} подтверждена`, id, cb.id);
    case 'no': {
      await answerCallback(c.token, cb.id);
      const reasons = Object.entries(bots.rejectReasons).map(([k, v]) => [{ text: v, callback_data: `rqr:${id}:${k}` }]);
      return sendMessage(c.token, c.chatId, `❌ <b>Отклонить заявку №${id}?</b>\nВыберите причину — её увидит клиент (если он в Telegram).`, {
        inline_keyboard: [
          ...reasons,
          [{ text: '✍️ Написать свою причину', callback_data: `rqr:${id}:custom` }],
          [{ text: '🤐 Без причины', callback_data: `rqr:${id}:none` }],
          [{ text: '🕒 Лучше предложить другое время', callback_data: `rq:mv:${id}` }],
          [{ text: 'Не отклонять', callback_data: 'close' }],
        ],
      });
    }
    case 'mv': {
      await answerCallback(c.token, cb.id);
      const v = await pickDateView(c.db, id);
      // из карточки — новым сообщением; из выбора времени («← Другая дата») — на месте
      if (cb.message && cb.message.text?.startsWith('🕒')) return edit(c, cb.message.message_id, v);
      return send(c, v);
    }
    case 'ct': {
      await answerCallback(c.token, cb.id);
      const r = await getRequest(c.db, id);
      if (!r) return;
      const demoMask = c.role === 'demo' && r.client.tgId !== c.userId;
      const phone = demoMask ? r.client.phone.slice(0, 4) + '•••••' + r.client.phone.slice(-2) : r.client.phone;
      const linked = !!(r.client.tgId && c.env.CLIENT_BOT_TOKEN);
      const kb = [];
      if (linked) kb.push([{ text: '✉️ Написать клиенту в Telegram', callback_data: `rq:wr:${id}` }]);
      if (r.client.tgUsername && !demoMask) kb.push([{ text: `✈️ Открыть чат @${r.client.tgUsername}`, url: `https://t.me/${r.client.tgUsername}` }]);
      return sendMessage(c.token, c.chatId, contactText(r.client.name, phone, demoMask ? null : r.client.tgUsername, linked), kb.length ? { inline_keyboard: kb } : undefined);
    }
    case 'wr': {
      await answerCallback(c.token, cb.id);
      const r = await getRequest(c.db, id);
      if (!r?.client.tgId) return send(c, 'У клиента не привязан Telegram.');
      await setState(c.db, 'owner', c.userId, { await: 'write', clientTgId: r.client.tgId, requestId: id });
      return send(c, `✍️ Напишите сообщение для ${escapeHtml(r.client.name)} — я перешлю его в клиентский бот.`);
    }
    case 'in': {
      await answerCallback(c.token, cb.id);
      const r = await getRequest(c.db, id);
      if (!r) return send(c, 'Заявка не найдена.');
      const s = await loadSettings(c.db);
      const mask = c.role === 'demo' && r.client.tgId !== c.userId;
      const sent = await sendMessage(c.token, c.chatId, ownerCard(r, s.timezone, { mask }), ownerCardKeyboard(r));
      // свежая карточка становится той, что обновляется при изменениях
      await c.db.query(
        `insert into owner_cards (request_id, chat_id, message_id) values ($1, $2, $3)
         on conflict (request_id, chat_id) do update set message_id = excluded.message_id`,
        [id, c.chatId, sent.message_id],
      );
      return;
    }
    case 'ph': {
      await answerCallback(c.token, cb.id);
      const rows = await c.db.query<{ f: string }>(
        `select owner_file_id as f from request_photos where request_id = $1 and owner_file_id is not null order by id limit 10`,
        [id],
      );
      if (!rows.length) return send(c, 'Фото ещё загружаются — попробуйте через минуту.');
      await sendPhotos(c.token, c.chatId, rows.map((r) => ({ fileId: r.f })), `📷 Фото к заявке №${id}`);
      return;
    }
    case 'cx':
      await answerCallback(c.token, cb.id);
      return sendMessage(c.token, c.chatId, `🚫 <b>Отменить запись №${id}?</b>\nОкно освободится, клиент получит уведомление.`, {
        inline_keyboard: [[{ text: 'Да, отменить', callback_data: `rq:cxy:${id}` }, { text: 'Нет', callback_data: 'close' }]],
      });
    case 'cxy': {
      const code = await cancel(c.db, c.env, id, 'owner');
      await report(c, code, `🚫 Запись №${id} отменена`, id, cb.id);
      if (msgId && (code === 'ok' || code === 'already')) await editMessage(c.token, c.chatId, msgId, `🚫 Запись №${id} отменена.`);
      return;
    }
    case 'dn':
      return report(c, await complete(c.db, c.env, id), `🏁 Заявка №${id} выполнена`, id, cb.id);
  }
  return answerCallback(c.token, cb.id);
}

/** «Ответить» под вопросом клиента */
async function answerClient(c: Ctx, cb: TgCallback, clientTgId: number) {
  await answerCallback(c.token, cb.id);
  const [u] = await c.db.query<{ first_name: string | null }>(`select first_name from telegram_users where bot = 'client' and tg_id = $1`, [clientTgId]);
  await setState(c.db, 'owner', c.userId, { await: 'write', clientTgId });
  return send(c, `✍️ Напишите ответ${u?.first_name ? ` для ${escapeHtml(u.first_name)}` : ''} — я перешлю его в клиентский бот.\n<i>Можно и просто ответить (reply) на сообщение клиента.</i>`);
}

async function rejectWithReason(c: Ctx, cb: TgCallback, id: number, key: string) {
  const msgId = cb.message?.message_id;
  if (key === 'custom') {
    await answerCallback(c.token, cb.id);
    await setState(c.db, 'owner', c.userId, { await: 'reject', requestId: id });
    if (msgId) await editMessage(c.token, c.chatId, msgId, `✍️ Напишите причину отказа по заявке №${id} одним сообщением:`);
    return;
  }
  const reason = key === 'none' ? null : bots.rejectReasons[key] ?? null;
  const code = await reject(c.db, c.env, id, reason);
  await report(c, code, `❌ Заявка №${id} отклонена`, id, cb.id);
  if (msgId && (code === 'ok' || code === 'already')) await editMessage(c.token, c.chatId, msgId, `❌ Заявка №${id} отклонена${reason ? `: ${escapeHtml(reason)}` : ''}.`);
}

async function pickedTime(c: Ctx, cb: TgCallback, id: number, date: string, time: string) {
  const { code, kind } = await moveOrPropose(c.db, c.env, id, date, time);
  const when = `${date.slice(8, 10)}.${date.slice(5, 7)} в ${time}`;
  const okText = kind === 'moved' ? `🕒 Запись №${id} перенесена на ${when}` : `🕒 Клиенту предложено ${when}. Окно забронировано.`;
  await report(c, code, okText, id, cb.id);
  const msgId = cb.message?.message_id;
  if (!msgId) return;
  if (code === 'ok') await editMessage(c.token, c.chatId, msgId, `${okText}${kind === 'proposed' ? '\nКогда клиент ответит, карточка обновится.' : ''}`);
  else if (code === 'slot_taken') await edit(c, msgId, await pickTimeView(c.db, id, date));
}

/* ─────────── Расписание ─────────── */

async function toggleSlot(c: Ctx, cb: TgCallback, date: string, time: string) {
  const s = await loadSettings(c.db);
  const [blocked] = await c.db.query(
    `select 1 from appointments where kind = 'manual' and slot_date = $1 and slot_time = $2 and status = 'CONFIRMED'`,
    [date, time],
  );
  const [row] = blocked
    ? await c.db.query<{ r: ActionCode }>('select unblock_slot($1::date, $2::time) as r', [date, time])
    : await c.db.query<{ r: ActionCode }>('select block_slot($1::date, $2::time, $3, $4) as r', [date, time, s.slotMinutes, null]);
  await answerCallback(c.token, cb.id, row.r === 'ok' ? (blocked ? `${time} свободно` : `${time} занято`) : CODE_TEXT[row.r], row.r === 'slot_taken');
  if (cb.message) await edit(c, cb.message.message_id, await dayEditView(c.db, date));
}

async function toggleDay(c: Ctx, cb: TgCallback, date: string, open: boolean) {
  let code: ActionCode;
  if (open) {
    // Вернуть обычный график, а если по графику выходной — открыть с часами понедельника
    await c.db.query('delete from day_overrides where day = $1', [date]);
    const v = await dayEditView(c.db, date);
    if (v.text.includes('Выходной')) {
      const [mon] = await c.db.query<{ o: number; c: number }>('select open_min as o, close_min as c from working_hours where weekday = 1 and is_open');
      [{ r: code }] = await c.db.query<{ r: ActionCode }>('select set_day_open($1::date, true, $2, $3) as r', [date, mon?.o ?? 600, mon?.c ?? 1080]);
    } else code = 'ok';
  } else {
    [{ r: code }] = await c.db.query<{ r: ActionCode }>('select set_day_open($1::date, false, null, null) as r', [date]);
  }
  await answerCallback(
    c.token, cb.id,
    code === 'has_bookings' ? 'На этот день есть записи. Сначала перенесите или отмените их.' : open ? 'День открыт для записи' : 'День закрыт',
    code === 'has_bookings',
  );
  if (cb.message) await edit(c, cb.message.message_id, await dayEditView(c.db, date));
}

async function hoursAction(c: Ctx, cb: TgCallback, rest: string[]) {
  await answerCallback(c.token, cb.id);
  const msgId = cb.message?.message_id;
  if (!msgId) return;
  if (rest[0] === 'd') return edit(c, msgId, hoursOpenView(Number(rest[1])));
  if (rest[0] === 'dur') return edit(c, msgId, await durationView(c.db));
  if (rest[0] === 'hold') return edit(c, msgId, await holdView(c.db));
  return edit(c, msgId, await hoursView(c.db));
}

async function saveHours(c: Ctx, cb: TgCallback, wd: number, open: number | null, close: number | null) {
  if (!(wd >= 0 && wd <= 6) || (open !== null && (close === null || close <= open))) return answerCallback(c.token, cb.id, 'Неверные часы', true);
  await c.db.query(
    `insert into working_hours (weekday, is_open, open_min, close_min) values ($1, $2, $3, $4)
     on conflict (weekday) do update set is_open = excluded.is_open, open_min = excluded.open_min, close_min = excluded.close_min`,
    [wd, open !== null, open, close],
  );
  await answerCallback(c.token, cb.id, 'Сохранено');
  if (cb.message) await edit(c, cb.message.message_id, await hoursView(c.db));
}

async function saveAndShow(c: Ctx, cb: TgCallback, key: keyof Settings, value: number, allowed: number[], view: () => Promise<View>) {
  if (!allowed.includes(value)) return answerCallback(c.token, cb.id, 'Недопустимое значение', true);
  await saveSetting(c.db, key, value);
  await answerCallback(c.token, cb.id, 'Сохранено');
  if (cb.message) await edit(c, cb.message.message_id, await view());
}

async function toggleNotify(c: Ctx, cb: TgCallback, key: keyof Settings) {
  if (!['digestEnabled', 'remindersEnabled', 'quietNight'].includes(key)) return answerCallback(c.token, cb.id);
  const s = await loadSettings(c.db);
  await saveSetting(c.db, key, !s[key]);
  await answerCallback(c.token, cb.id, !s[key] ? 'Включено' : 'Выключено');
  if (cb.message) await edit(c, cb.message.message_id, await notifyView(c.db));
}
