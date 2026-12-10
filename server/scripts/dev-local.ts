/**
 * Локальный сервер для разработки: тот же код, что на Cloudflare, но база — PostgreSQL в памяти (PGlite),
 * а Telegram — заглушка, которая печатает сообщения в консоль (если не заданы настоящие токены).
 * Запуск: npm run dev:local  →  http://localhost:8787
 */
import { PGlite } from '@electric-sql/pglite';
import { createServer } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { schedule } from '../../brand/schedule.ts';
import { corsHeaders, getSlots, postBooking } from '../src/api.ts';
import type { Db } from '../src/db.ts';
import type { Env } from '../src/env.ts';
import { tick } from '../src/index.ts';
import { setTelegramApiBase } from '../src/telegram.ts';

const pg = new PGlite();
const dir = join(import.meta.dirname, '../migrations');
for (const f of readdirSync(dir).sort()) await pg.exec(readFileSync(join(dir, f), 'utf8'));
for (let d = 0; d < 7; d++) {
  const h = schedule.hours[d];
  await pg.query('insert into working_hours values ($1, $2, $3, $4)', [d, !!h, h ? h.from * 60 : null, h ? h.to * 60 : null]);
}
const db: Db = { query: async <T>(t: string, p: unknown[] = []) => (await pg.query(t, p)).rows as T[] };

const env: Env = {
  DATABASE_URL: 'pglite',
  OWNER_BOT_TOKEN: process.env.OWNER_BOT_TOKEN ?? 'LOCAL',
  CLIENT_BOT_TOKEN: process.env.CLIENT_BOT_TOKEN ?? 'LOCAL',
  OWNER_IDS: process.env.OWNER_IDS ?? '1',
  ALLOWED_ORIGINS: 'http://localhost:5180,http://localhost:5181,http://localhost:5182',
  CLIENT_BOT_USERNAME: process.env.CLIENT_BOT_USERNAME ?? 'demo_client_bot',
};

// Заглушка Telegram: печатает, что ушло бы в чат
if (!process.env.OWNER_BOT_TOKEN) {
  setTelegramApiBase('http://telegram.local');
  const real = globalThis.fetch;
  let id = 1;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith('http://telegram.local/')) return real(input, init);
    const method = url.split('/').pop();
    if (init?.body instanceof FormData) {
      const media = JSON.parse(String(init.body.get('media') ?? '[]'));
      console.log(`\n[telegram → ${init.body.get('chat_id')}] ${method}: ${media.length} фото`);
      return Response.json({ ok: true, result: media.map(() => ({ message_id: id++, photo: [{ file_id: `local-${id}` }] })) });
    }
    const b = JSON.parse(String(init?.body ?? '{}'));
    console.log(`\n[telegram → ${b.chat_id}] ${method}:\n${b.text}\n  кнопки: ${JSON.stringify(b.reply_markup?.inline_keyboard?.flat().map((x: { text: string }) => x.text) ?? [])}`);
    return Response.json({ ok: true, result: { message_id: id++ } });
  }) as typeof fetch;
}

const pending: Promise<unknown>[] = [];
const ctx = { waitUntil: (p: Promise<unknown>) => pending.push(p), passThroughOnException() {}, props: {} } as unknown as ExecutionContext;

createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const request = new Request(`http://localhost:8787${req.url}`, {
    method: req.method,
    headers: { ...(req.headers as Record<string, string>), 'CF-Connecting-IP': req.socket.remoteAddress ?? '' },
    body: ['GET', 'HEAD', 'OPTIONS'].includes(req.method!) ? undefined : Buffer.concat(chunks),
  });
  const cors = corsHeaders(request, env);
  let out: Response;
  const path = new URL(request.url).pathname;
  if (req.method === 'OPTIONS') out = new Response(null, { status: 204 });
  else if (path === '/api/slots') out = await getSlots(request, db);
  else if (path === '/api/bookings' && req.method === 'POST') out = await postBooking(request, db, env, ctx);
  else out = new Response('Not found', { status: 404 });
  res.writeHead(out.status, { ...Object.fromEntries(out.headers), ...cors });
  res.end(Buffer.from(await out.arrayBuffer()));
}).listen(8787, () => console.log('Локальный сервер: http://localhost:8787'));

setInterval(() => tick(db, env), 60_000);
