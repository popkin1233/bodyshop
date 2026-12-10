import type { Db } from '../db.ts';
import type { Env } from '../env.ts';
import { log } from '../log.ts';
import { webhookSecret, type TgUpdate } from '../telegram.ts';
import type { Bot } from '../tgusers.ts';
import { handleClientUpdate } from './client.ts';
import { handleOwnerUpdate } from './owner.ts';

/**
 * Вход для событий Telegram: POST /tg/owner и /tg/client.
 * Проверяем секретный заголовок (его знает только Telegram — мы передали его при настройке вебхука)
 * и не обрабатываем одно событие дважды (Telegram может прислать повтор).
 */
export async function handleWebhook(req: Request, db: Db, env: Env, bot: Bot): Promise<Response> {
  const token = bot === 'owner' ? env.OWNER_BOT_TOKEN : env.CLIENT_BOT_TOKEN;
  if (!token) return new Response('bot not configured', { status: 404 });
  if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== (await webhookSecret(token))) {
    return new Response('forbidden', { status: 403 });
  }

  let update: TgUpdate;
  try {
    update = (await req.json()) as TgUpdate;
  } catch {
    return new Response('bad json', { status: 400 });
  }
  if (!Number.isSafeInteger(update?.update_id)) return new Response('bad update', { status: 400 });

  const fresh = await db.query(
    'insert into processed_updates (bot, update_id) values ($1, $2) on conflict do nothing returning 1',
    [bot, update.update_id],
  );
  if (!fresh.length) return new Response('duplicate');

  try {
    if (bot === 'owner') await handleOwnerUpdate(update, db, env, token);
    else await handleClientUpdate(update, db, env, token);
  } catch (e) {
    // Отвечаем Telegram «ок», иначе он будет повторять событие; ошибку пишем в журнал
    await log(db, 'error', `bot:${bot}`, e instanceof Error ? e.message : String(e), { update_id: update.update_id });
  }
  return new Response('ok');
}
