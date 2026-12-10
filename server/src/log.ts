import type { Db } from './db.ts';

/** Запись в журнал событий (таблица event_log) и в консоль Cloudflare */
export async function log(db: Db, level: 'info' | 'warn' | 'error', source: string, message: string, data?: unknown) {
  (level === 'error' ? console.error : level === 'warn' ? console.warn : console.log)(`[${source}] ${message}`, data ?? '');
  try {
    await db.query('insert into event_log (level, source, message, data) values ($1, $2, $3, $4)', [
      level, source, message.slice(0, 2000), data === undefined ? null : JSON.stringify(data),
    ]);
  } catch (e) {
    console.error('[log] не удалось записать в журнал', e);
  }
}
