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
/** Постоянные кнопки внизу экрана (главное меню) */
export type ReplyKeyboard = { keyboard: { text: string; request_contact?: boolean }[][]; resize_keyboard?: boolean; is_persistent?: boolean; one_time_keyboard?: boolean; input_field_placeholder?: string };
export type RemoveKeyboard = { remove_keyboard: true };
export type Markup = InlineKeyboard | ReplyKeyboard | RemoveKeyboard;

/* ─── Типы входящих событий (только нужные поля) ─── */
export type TgUser = { id: number; is_bot?: boolean; first_name?: string; last_name?: string; username?: string };
export type TgPhotoSize = { file_id: string; file_size?: number; width: number; height: number };
export type TgMessage = {
  message_id: number;
  from?: TgUser;
  chat: { id: number; type: string };
  date: number;
  text?: string;
  caption?: string;
  photo?: TgPhotoSize[];
  contact?: { phone_number: string; user_id?: number; first_name?: string };
  reply_to_message?: TgMessage;
};
export type TgCallback = { id: string; from: TgUser; message?: TgMessage; data?: string };
export type TgUpdate = { update_id: number; message?: TgMessage; callback_query?: TgCallback };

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

export const sendMessage = (token: string, chatId: number, text: string, markup?: Markup, opts: { silent?: boolean } = {}) =>
  tg<Message>(token, 'sendMessage', {
    chat_id: chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true },
    ...(markup ? { reply_markup: markup } : {}),
    ...(opts.silent ? { disable_notification: true } : {}),
  });

/** Изменить текст и кнопки сообщения. «Не изменилось» и «сообщение удалено» — не ошибка. */
export async function editMessage(token: string, chatId: number, messageId: number, text: string, keyboard?: InlineKeyboard) {
  try {
    await tg(token, 'editMessageText', {
      chat_id: chatId, message_id: messageId, text, parse_mode: 'HTML',
      link_preview_options: { is_disabled: true }, reply_markup: keyboard ?? { inline_keyboard: [] },
    });
    return true;
  } catch (e) {
    if (e instanceof TgError && /not modified|not found|can't be edited/i.test(e.description)) return false;
    throw e;
  }
}

export const answerCallback = (token: string, id: string, text?: string, alert = false) =>
  tg(token, 'answerCallbackQuery', { callback_query_id: id, ...(text ? { text, show_alert: alert } : {}) }).catch(() => undefined);

/** Секрет вебхука выводится из токена бота — отдельный секрет заводить не нужно */
export async function webhookSecret(token: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`webhook:${token}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 48);
}

/** Фото для альбома: либо file_id, уже загруженный этим ботом, либо байты */
export type PhotoInput = { fileId?: string; bytes?: Uint8Array; mime?: string };

/** Отправить 1–10 фото альбомом. Возвращает file_id каждого фото в этом боте. */
export async function sendPhotos(token: string, chatId: number, photos: PhotoInput[], caption?: string, opts: { silent?: boolean } = {}): Promise<string[]> {
  const form = new FormData();
  form.set('chat_id', String(chatId));
  if (opts.silent) form.set('disable_notification', 'true');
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

/** Скачать файл, загруженный в этого бота (для пересылки фото из клиентского бота владельцу) */
export async function downloadFile(token: string, fileId: string): Promise<Uint8Array> {
  const f = await tg<{ file_path: string }>(token, 'getFile', { file_id: fileId });
  const res = await fetch(`${apiBase}/file/bot${token}/${f.file_path}`);
  if (!res.ok) throw new Error(`getFile download ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}
