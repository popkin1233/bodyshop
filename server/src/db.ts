import { neon } from '@neondatabase/serverless';

/**
 * Доступ к базе. Сервер работает только через этот интерфейс, поэтому
 * на другом хостинге (Яндекс, VPS) меняется одна функция подключения.
 * Все многошаговые операции сделаны одной SQL-командой или функцией в базе —
 * они атомарны без интерактивных транзакций.
 */
export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
}

export function neonDb(url: string): Db {
  const sql = neon(url);
  return {
    query: async <T>(text: string, params: unknown[] = []) => (await sql.query(text, params)) as T[],
  };
}

/** Ошибка из функции базы (raise exception 'slot_taken' и т.п.) */
export const dbErrorCode = (e: unknown) => {
  const msg = e instanceof Error ? e.message : String(e);
  return msg.includes('slot_taken') ? 'slot_taken' : null;
};
