import { bots } from '../../../brand/bots.ts';
import { ownerRecipients } from '../admins.ts';
import { cancel } from '../actions.ts';
import { enqueue, processOutbox } from '../outbox.ts';
import type { Db } from '../db.ts';
import type { Env } from '../env.ts';
import { answerCallback, sendMessage, type TgUpdate } from '../telegram.ts';
import { touchUser } from '../tgusers.ts';

/**
 * Клиентский бот. Сейчас (этап 3) — привязка заявки с сайта к Telegram и ответы на кнопки статуса.
 * Полный сценарий (запись, вопросы, связь с мастером) — этап 4.
 */
export async function handleClientUpdate(u: TgUpdate, db: Db, env: Env, token: string) {
  const msg = u.message;
  const cb = u.callback_query;
  const from = msg?.from ?? cb?.from;
  if (!from || from.is_bot) return;
  if (msg && msg.chat.type !== 'private') return;

  if (msg?.text?.startsWith('/start')) {
    const payload = msg.text.slice(6).trim() || null;
    await touchUser(db, 'client', from, payload);
    if (payload?.startsWith('r_')) {
      const linked = await linkRequest(db, from.id, from.username ?? null, payload.slice(2));
      if (linked) {
        return sendMessage(token, from.id, `✅ Заявка №${linked} привязана. Как только мастер подтвердит время, мы напишем сюда.`);
      }
    }
    return sendMessage(token, from.id, bots.client.welcome);
  }
  if (msg) {
    await touchUser(db, 'client', from);
    return sendMessage(token, from.id, bots.client.welcome);
  }
  if (cb) {
    const [, act, id] = (cb.data ?? '').split(':');
    if (act === 'cx' && id) {
      const own = await db.query(
        `select 1 from requests r join clients c on c.id = r.client_id where r.id = $1 and c.tg_user_id = $2`,
        [Number(id), from.id],
      );
      if (!own.length) return answerCallback(token, cb.id, 'Заявка не найдена', true);
      const code = await cancel(db, env, Number(id), 'client');
      await answerCallback(token, cb.id, code === 'ok' ? 'Запись отменена' : 'Запись уже отменена');
      if (code === 'ok') {
        for (const chat of await ownerRecipients(db, env)) {
          await enqueue(db, 'owner_text', { request_id: Number(id), chat_id: chat, text: `⚪️ Клиент отменил запись №${id}. Окно освобождено.` });
        }
        await processOutbox(db, env, { requestId: Number(id) });
        await sendMessage(token, from.id, `Запись №${id} отменена. Будем рады видеть вас в другой раз!`);
      }
      return;
    }
    return answerCallback(token, cb.id);
  }
}

/** Привязать Telegram к заявке по одноразовой ссылке с сайта */
async function linkRequest(db: Db, tgId: number, username: string | null, token: string) {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(token)) return null;
  const rows = await db.query<{ id: string }>(
    `with r as (
       update requests set link_token = null where link_token = $1 returning id, client_id
     ), c as (
       update clients set tg_user_id = $2, tg_username = $3 from r where clients.id = r.client_id returning clients.id
     ), u as (
       update telegram_users set client_id = (select client_id from r) where bot = 'client' and tg_id = $2
     )
     select id::text from r`,
    [token, tgId, username],
  );
  return rows[0]?.id ?? null;
}
