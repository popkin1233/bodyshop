import type { Db } from './db.ts';
import { ownerIdsFromEnv, type Env } from './env.ts';

/** Кому приходят уведомления: владельцы из OWNER_IDS + администраторы и демо-доступ из базы */
export async function ownerRecipients(db: Db, env: Env): Promise<number[]> {
  const rows = await db.query<{ tg_id: string }>(
    `select tg_id::text from admins where expires_at is null or expires_at > now()`,
  );
  return [...new Set([...ownerIdsFromEnv(env), ...rows.map((r) => Number(r.tg_id))])];
}

export async function isOwner(db: Db, env: Env, tgId: number) {
  return (await ownerRecipients(db, env)).includes(tgId);
}
