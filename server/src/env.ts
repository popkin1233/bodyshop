/** Переменные окружения сервера. Секреты задаются в Cloudflare, не в коде. */
export interface Env {
  /** Строка подключения к PostgreSQL (Neon) — секрет */
  DATABASE_URL: string;
  /** Токен бота владельца — секрет */
  OWNER_BOT_TOKEN?: string;
  /** Токен клиентского бота — секрет */
  CLIENT_BOT_TOKEN?: string;
  /** Telegram ID владельцев через запятую */
  OWNER_IDS?: string;
  /** Код демо-доступа к боту владельца — секрет */
  DEMO_CODE?: string;
  ALLOWED_ORIGINS?: string;
  CLIENT_BOT_USERNAME?: string;
  OWNER_BOT_USERNAME?: string;
  /** Публичный адрес сервера (https://…workers.dev) — для вебхуков */
  PUBLIC_URL?: string;
}

export const ownerIdsFromEnv = (env: Env) =>
  (env.OWNER_IDS ?? '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isSafeInteger(n) && n > 0);
