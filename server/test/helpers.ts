import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from '../src/db.ts';
import { setTelegramApiBase } from '../src/telegram.ts';

/** Настоящий PostgreSQL в памяти (PGlite) со всеми миграциями */
export async function testDb(): Promise<Db & { pg: PGlite }> {
  const pg = new PGlite();
  const dir = join(import.meta.dirname, '../migrations');
  for (const f of readdirSync(dir).sort()) await pg.exec(readFileSync(join(dir, f), 'utf8'));
  return {
    pg,
    query: async <T>(text: string, params: unknown[] = []) => (await pg.query(text, params)).rows as T[],
  };
}

/** Фейковый Telegram: запоминает все вызовы и отвечает «ок» */
export function fakeTelegram() {
  const calls: { token: string; method: string; body: Record<string, unknown>; files: number }[] = [];
  let failWith: { code: number; description: string } | null = null;
  let msgId = 100;
  setTelegramApiBase('https://tg.test');
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith('https://tg.test/')) return realFetch(input, init);
    if (url.startsWith('https://tg.test/file/')) {
      calls.push({ token: new URL(url).pathname.split('/')[2].slice(3), method: 'download', body: {}, files: 0 });
      return new Response(tinyJpeg);
    }
    const [, botPart, method] = new URL(url).pathname.split('/');
    let body: Record<string, unknown> = {};
    let files = 0;
    if (init?.body instanceof FormData) {
      for (const [k, v] of init.body.entries()) {
        if (typeof v === 'string') body[k] = k === 'media' ? JSON.parse(v) : v;
        else files++;
      }
    } else if (init?.body) body = JSON.parse(String(init.body));
    calls.push({ token: botPart.slice(3), method, body, files });
    if (failWith) return Response.json({ ok: false, error_code: failWith.code, description: failWith.description });
    if (method === 'sendMediaGroup') {
      const media = body.media as unknown[];
      return Response.json({ ok: true, result: media.map((_, i) => ({ message_id: ++msgId, photo: [{ file_id: `small${i}` }, { file_id: `owner-file-${msgId}` }] })) });
    }
    if (method === 'getFile') return Response.json({ ok: true, result: { file_id: body.file_id, file_path: `photos/${body.file_id}.jpg` } });
    return Response.json({ ok: true, result: { message_id: ++msgId } });
  }) as typeof fetch;
  return {
    calls,
    fail: (code: number, description: string) => (failWith = { code, description }),
    ok: () => (failWith = null),
    restore: () => (globalThis.fetch = realFetch),
  };
}

/** ExecutionContext, который собирает фоновые задачи, чтобы тест мог их дождаться */
export function fakeCtx() {
  const tasks: Promise<unknown>[] = [];
  return {
    ctx: { waitUntil: (p: Promise<unknown>) => tasks.push(p), passThroughOnException() {}, props: {} } as unknown as ExecutionContext,
    settle: () => Promise.all(tasks),
  };
}

/** Ближайшая будущая дата (через 2+ дня) с нужным днём недели, YYYY-MM-DD */
export function nextWeekday(wd: number, minDaysAhead = 2) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + minDaysAhead);
  while (d.getUTCDay() !== wd) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Маленький настоящий JPEG (1×1) */
export const tinyJpeg = Uint8Array.from(
  atob('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='),
  (c) => c.charCodeAt(0),
);
