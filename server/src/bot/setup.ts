import { bots } from '../../../brand/bots.ts';
import type { Db } from '../db.ts';
import type { Env } from '../env.ts';
import { log } from '../log.ts';
import { tg, webhookSecret } from '../telegram.ts';
import type { Bot } from '../tgusers.ts';

const SETUP_VERSION = 3;

/**
 * Боты настраиваются сами: при первом запуске (и после смены токена или адреса)
 * плановая задача регистрирует вебхук, команды и описание. Вручную ничего делать не нужно.
 */
export async function ensureBotsSetup(db: Db, env: Env) {
  if (!env.PUBLIC_URL) return;
  for (const bot of ['owner', 'client'] as Bot[]) {
    const token = bot === 'owner' ? env.OWNER_BOT_TOKEN : env.CLIENT_BOT_TOKEN;
    if (!token) continue;
    const secret = await webhookSecret(token);
    const marker = `${SETUP_VERSION}|${env.PUBLIC_URL}|${secret.slice(0, 8)}`;
    const key = `tgSetup_${bot}`;
    const [row] = await db.query<{ value: string }>(`select value #>> '{}' as value from settings where key = $1`, [key]);
    if (row?.value === marker) continue;
    try {
      await tg(token, 'setWebhook', {
        url: `${env.PUBLIC_URL.replace(/\/$/, '')}/tg/${bot}`,
        secret_token: secret,
        allowed_updates: ['message', 'callback_query'],
        max_connections: 10,
      });
      const texts = bots[bot];
      await tg(token, 'setMyDescription', { description: texts.description });
      await tg(token, 'setMyShortDescription', { short_description: texts.shortDescription });
      await tg(token, 'setMyCommands', {
        commands: bot === 'owner'
          ? [{ command: 'start', description: 'Открыть меню' }]
          : [{ command: 'start', description: 'Главное меню' }, { command: 'book', description: 'Записаться на ремонт' }],
      });
      await db.query(
        `insert into settings (key, value) values ($1, to_jsonb($2::text)) on conflict (key) do update set value = excluded.value, updated_at = now()`,
        [key, marker],
      );
      await log(db, 'info', 'setup', `бот ${bot}: вебхук и меню настроены`);
    } catch (e) {
      await log(db, 'error', 'setup', `бот ${bot}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
