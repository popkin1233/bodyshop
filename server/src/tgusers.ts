import type { Db } from './db.ts';
import { ownerIdsFromEnv, type Env } from './env.ts';
import type { TgUser } from './telegram.ts';

export type Bot = 'owner' | 'client';
export type Role = 'owner' | 'admin' | 'demo';

/** Запомнить пользователя бота и вернуть его текущий шаг диалога */
export async function touchUser(db: Db, bot: Bot, u: TgUser, startPayload?: string | null) {
  const rows = await db.query<{ state: string | null; client_id: string | null }>(
    `insert into telegram_users (bot, tg_id, username, first_name, last_name, start_payload)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (bot, tg_id) do update
        set username = excluded.username, first_name = excluded.first_name, last_name = excluded.last_name,
            start_payload = coalesce(excluded.start_payload, telegram_users.start_payload), last_seen_at = now()
     returning state::text, client_id::text`,
    [bot, u.id, u.username ?? null, u.first_name ?? null, u.last_name ?? null, startPayload ?? null],
  );
  const r = rows[0];
  return { state: r?.state ? (JSON.parse(r.state) as Record<string, unknown>) : null, clientId: r?.client_id ? Number(r.client_id) : null };
}

export async function setState(db: Db, bot: Bot, tgId: number, state: Record<string, unknown> | null) {
  await db.query('update telegram_users set state = $3 where bot = $1 and tg_id = $2', [bot, tgId, state ? JSON.stringify(state) : null]);
}

/** Роль в боте владельца: владелец из OWNER_IDS, администратор или демо-доступ из базы */
export async function roleOf(db: Db, env: Env, tgId: number): Promise<Role | null> {
  if (ownerIdsFromEnv(env).includes(tgId)) return 'owner';
  const rows = await db.query<{ role: Role }>(
    `select role from admins where tg_id = $1 and (expires_at is null or expires_at > now())`,
    [tgId],
  );
  return rows[0]?.role ?? null;
}
