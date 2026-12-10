/**
 * Минимальный клиент Telegram Bot API (https://core.telegram.org/bots/api).
 * Без библиотек — чтобы сервер был лёгким и одинаково работал на любом хостинге.
 */
export class TgError extends Error {
  method: string;
  code: number;
  description: string;
  retryAfter?: number;
  constructor(method: string, code: number, description: string, retryAfter?: number) {
    super(`Telegram ${method}: ${code} ${description}`);
    this.method = method;
    this.code = code;
    this.description = description;
    this.retryAfter = retryAfter;
  }
  /** Пользователь заблокировал бота или не нажимал Start — повторять бессмысленно */
  get permanent() {
    return this.code === 403 || (this.code === 400 && /chat not found|user is deactivated/i.test(this.description));
  }
}

export type InlineButton = { text: string; callback_data?: string; url?: string };
export type InlineKeyboard = { inline_keyboard: InlineButton[][] };

let apiBase = 'https://api.telegram.org';
/** Для тестов: подменить адрес API */
export const setTelegramApiBase = (url: string) => (apiBase = url);

export async function tg<T = unknown>(token: string, method: string, body: Record<string, unknown> | FormData): Promise<T> {
  const isForm = body instanceof FormData;
  const res = await fetch(`${apiBase}/bot${token}/${method}`, {
    method: 'POST',
    headers: isForm ? undefined : { 'Content-Type': 'application/json' },
    body: isForm ? body : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean; result?: T; error_code?: number; description?: string; parameters?: { retry_after?: number };
  };
  if (!data.ok) throw new TgError(method, data.error_code ?? res.status, data.description ?? 'unknown', data.parameters?.retry_after);
  return data.result as T;
}

type Message = { message_id: number; photo?: { file_id: string }[] };

export const sendMessage = (token: string, chatId: number, text: string, keyboard?: InlineKeyboard) =>
  tg<Message>(token, 'sendMessage', {
    chat_id: chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true },
    ...(keyboard ? { reply_markup: keyboard } : {}),
  });

/** Фото для альбома: либо file_id, уже загруженный этим ботом, либо байты */
export type PhotoInput = { fileId?: string; bytes?: Uint8Array; mime?: string };

/** Отправить 1–10 фото альбомом. Возвращает file_id каждого фото в этом боте. */
export async function sendPhotos(token: string, chatId: number, photos: PhotoInput[], caption?: string): Promise<string[]> {
  const form = new FormData();
  form.set('chat_id', String(chatId));
  const media = photos.map((p, i) => {
    let ref = p.fileId;
    if (!ref && p.bytes) {
      form.set(`p${i}`, new Blob([p.bytes], { type: p.mime ?? 'image/jpeg' }), `photo${i}.jpg`);
      ref = `attach://p${i}`;
    }
    return { type: 'photo', media: ref, ...(i === 0 && caption ? { caption, parse_mode: 'HTML' } : {}) };
  });
  form.set('media', JSON.stringify(media));
  const msgs = await tg<Message[]>(token, 'sendMediaGroup', form);
  return msgs.map((m) => m.photo?.at(-1)?.file_id ?? '');
}

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
