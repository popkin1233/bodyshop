import type { Db } from './db.ts';
import type { Env } from './env.ts';
import { log } from './log.ts';
import { enqueue, processOutbox } from './outbox.ts';
import { getRequest, ownerCard, ownerCardKeyboard } from './requests.ts';
import { holdUntil, loadCalendar, loadSettings, bookingRange } from './schedule.ts';
import { editMessage } from './telegram.ts';
import { roleOf } from './tgusers.ts';
import type { HM, ISODate } from './time.ts';

/**
 * Действия с заявками. Сама смена статуса — атомарная функция в базе (см. миграцию),
 * здесь — то, что происходит после: обновить карточки у всех администраторов и сразу уведомить клиента.
 */
export type ActionCode = 'ok' | 'already' | 'bad_status' | 'slot_taken' | 'not_found' | 'has_bookings';

async function call(db: Db, sql: string, params: unknown[]): Promise<ActionCode> {
  const [row] = await db.query<{ r: ActionCode }>(`select ${sql} as r`, params);
  return row.r;
}

async function after(db: Db, env: Env, requestId: number, code: ActionCode) {
  if (code !== 'ok') return code;
  await refreshCards(db, env, requestId);
  // Уведомление клиенту уже в очереди — отправляем сразу, не дожидаясь плановой задачи
  await processOutbox(db, env, { requestId }).catch((e) => log(db, 'warn', 'actions', String(e)));
  return code;
}

export async function confirm(db: Db, env: Env, id: number) {
  const s = await loadSettings(db);
  return after(db, env, id, await call(db, 'confirm_request($1, $2)', [id, s.slotMinutes]));
}

export async function reject(db: Db, env: Env, id: number, reason: string | null) {
  return after(db, env, id, await call(db, 'reject_request($1, $2)', [id, reason]));
}

/** Новое время: для подтверждённой записи — перенос, для заявки — предложение клиенту */
export async function moveOrPropose(db: Db, env: Env, id: number, date: ISODate, time: HM): Promise<{ code: ActionCode; kind: 'moved' | 'proposed' }> {
  const r = await getRequest(db, id);
  if (!r) return { code: 'not_found', kind: 'proposed' };
  const s = await loadSettings(db);
  if (r.status === 'CONFIRMED') {
    return { code: await after(db, env, id, await call(db, 'reschedule_request($1, $2::date, $3::time, $4)', [id, date, time, s.slotMinutes])), kind: 'moved' };
  }
  const range = bookingRange(s, new Date());
  const cal = await loadCalendar(db, range.from, range.to);
  const hold = holdUntil(cal, date, time, new Date());
  return {
    code: await after(db, env, id, await call(db, 'propose_time($1, $2::date, $3::time, $4, $5::timestamptz)', [id, date, time, s.slotMinutes, hold.toISOString()])),
    kind: 'proposed',
  };
}

export async function cancel(db: Db, env: Env, id: number, by: 'owner' | 'client') {
  return after(db, env, id, await call(db, 'cancel_request($1, $2, $3)', [id, by, by === 'owner']));
}

export async function complete(db: Db, env: Env, id: number) {
  return after(db, env, id, await call(db, 'complete_request($1)', [id]));
}

/** Обновить карточку заявки у всех, кому она приходила */
export async function refreshCards(db: Db, env: Env, requestId: number) {
  if (!env.OWNER_BOT_TOKEN) return;
  const r = await getRequest(db, requestId);
  if (!r) return;
  const s = await loadSettings(db);
  const cards = await db.query<{ chat_id: string; message_id: number }>(
    'select chat_id::text, message_id from owner_cards where request_id = $1',
    [requestId],
  );
  for (const c of cards) {
    const chat = Number(c.chat_id);
    const mask = (await roleOf(db, env, chat)) === 'demo' && r.client.tgId !== chat;
    try {
      await editMessage(env.OWNER_BOT_TOKEN, chat, c.message_id, ownerCard(r, s.timezone, { mask }), ownerCardKeyboard(r));
    } catch (e) {
      await log(db, 'warn', 'actions', `не удалось обновить карточку ${requestId} у ${chat}: ${String(e)}`);
    }
  }
}

/** Сообщение клиенту от мастера через клиентского бота */
export async function writeToClient(db: Db, clientTgId: number, text: string, requestId: number | null) {
  await db.query(
    `insert into messages (client_tg_id, request_id, direction, kind, body) values ($1, $2, 'out', 'text', $3)`,
    [clientTgId, requestId, text],
  );
  await enqueue(db, 'client_text', {
    tg_id: clientTgId,
    ...(requestId ? { request_id: requestId } : {}),
    text: `💬 <b>Сообщение от мастера</b>\n\n${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}\n\n<i>Ответить можно прямо здесь.</i>`,
  });
}
