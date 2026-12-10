import { corsHeaders, getSlots, postBooking } from './api.ts';
import { neonDb, type Db } from './db.ts';
import type { Env } from './env.ts';
import { log } from './log.ts';
import { processOutbox } from './outbox.ts';

/**
 * Точка входа сервера.
 *   GET  /api/health      — проверка, что сервер жив и видит базу
 *   GET  /api/slots       — свободные окна
 *   POST /api/bookings    — заявка с сайта
 *   cron раз в минуту     — снять просроченные брони, дослать уведомления
 */
export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const cors = corsHeaders(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const db = neonDb(env.DATABASE_URL);
    let res: Response;
    try {
      res = await route(req, url, db, env, ctx);
    } catch (e) {
      await log(db, 'error', 'http', `${req.method} ${url.pathname}: ${e instanceof Error ? e.message : String(e)}`);
      res = new Response(JSON.stringify({ error: 'server' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
    }
    for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
    return res;
  },

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    const db = neonDb(env.DATABASE_URL);
    ctx.waitUntil(tick(db, env));
  },
} satisfies ExportedHandler<Env>;

async function route(req: Request, url: URL, db: Db, env: Env, ctx: ExecutionContext): Promise<Response> {
  const p = url.pathname;
  if (req.method === 'GET' && p === '/api/health') {
    await db.query('select 1');
    return Response.json({ ok: true });
  }
  if (req.method === 'GET' && p === '/api/slots') return getSlots(req, db);
  if (req.method === 'POST' && p === '/api/bookings') return postBooking(req, db, env, ctx);
  return new Response('Not found', { status: 404 });
}

/** Плановая задача: раз в минуту */
export async function tick(db: Db, env: Env) {
  try {
    await db.query('select expire_holds()');
    await processOutbox(db, env, { limit: 30 });
    await processOutbox(db, env, { limit: 30 });
    // Чистка служебных таблиц
    await db.query(`delete from rate_limits where window_start < now() - interval '2 days'`);
    await db.query(`delete from processed_updates where created_at < now() - interval '3 days'`);
  } catch (e) {
    await log(db, 'error', 'cron', e instanceof Error ? e.message : String(e));
  }
}
