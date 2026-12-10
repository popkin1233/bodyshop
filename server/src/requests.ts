import { bookingServices } from '../../brand/services.ts';
import { partById } from '../../brand/parts.ts';
import { formatPhone } from '../../src/lib/phone.ts';
import type { Db } from './db.ts';
import { humanDate, humanInstant, type HM, type ISODate } from './time.ts';
import { escapeHtml, type InlineKeyboard } from './telegram.ts';

export type RequestStatus = 'NEW' | 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'CANCELLED' | 'COMPLETED';

/** Заявка со всем, что нужно показать мастеру */
export type RequestView = {
  id: number;
  status: RequestStatus;
  source: 'site' | 'telegram';
  serviceId: string;
  partId: string | null;
  car: string;
  description: string | null;
  date: ISODate;
  time: HM;
  proposedDate: ISODate | null;
  proposedTime: HM | null;
  holdUntil: string | null;
  createdAt: string;
  client: { id: number; name: string; phone: string; tgId: number | null; tgUsername: string | null };
  photos: number;
  rejectReason: string | null;
  cancelReason: string | null;
};

export async function getRequest(db: Db, id: number): Promise<RequestView | null> {
  const rows = await db.query<Record<string, string | null>>(
    `select r.id::text, r.status, r.source, r.service_id, r.part_id, r.car, r.description,
            r.slot_date::text as slot_date, to_char(r.slot_time, 'HH24:MI') as slot_time,
            r.proposed_date::text as proposed_date, to_char(r.proposed_time, 'HH24:MI') as proposed_time,
            r.created_at::text as created_at, r.reject_reason, r.cancel_reason,
            c.id::text as client_id, c.name, c.phone, c.tg_user_id::text as tg_id, c.tg_username,
            (select a.hold_until::text from appointments a
              where a.request_id = r.id and a.status = 'HOLD' order by a.id desc limit 1) as hold_until,
            (select count(*)::text from request_photos p where p.request_id = r.id) as photos
       from requests r join clients c on c.id = r.client_id
      where r.id = $1`,
    [id],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: Number(r.id),
    status: r.status as RequestStatus,
    source: r.source as RequestView['source'],
    serviceId: r.service_id!,
    partId: r.part_id,
    car: r.car!,
    description: r.description,
    date: r.slot_date!,
    time: r.slot_time!,
    proposedDate: r.proposed_date,
    proposedTime: r.proposed_time,
    holdUntil: r.hold_until,
    createdAt: r.created_at!,
    client: {
      id: Number(r.client_id),
      name: r.name!,
      phone: r.phone!,
      tgId: r.tg_id ? Number(r.tg_id) : null,
      tgUsername: r.tg_username,
    },
    photos: Number(r.photos),
    rejectReason: r.reject_reason,
    cancelReason: r.cancel_reason,
  };
}

export const serviceTitle = (id: string) => bookingServices.find((s) => s.id === id)?.title ?? id;
export const partTitle = (id: string | null) => {
  if (!id) return null;
  const p = partById[id];
  return p ? `${p.code} ${p.title}` : id;
};

const STATUS_LABEL: Record<RequestStatus, string> = {
  NEW: '🆕 Новая — ждёт решения',
  PENDING: '🕒 Предложено другое время — ждём ответа клиента',
  CONFIRMED: '✅ Подтверждена',
  REJECTED: '❌ Отклонена',
  CANCELLED: '⚪️ Отменена',
  COMPLETED: '🏁 Выполнена',
};

/** Скрыть середину номера (для демо-доступа: чужие телефоны не показываем) */
export const maskPhone = (phone: string) => formatPhone(phone).replace(/\d{3}-\d{2}(-\d{2})$/, '•••-••$1');

/** Карточка заявки для мастера (HTML-разметка Telegram) */
export function ownerCard(r: RequestView, tz: string, opts: { mask?: boolean } = {}) {
  const e = escapeHtml;
  const lines = [
    `<b>Заявка №${r.id}</b> · ${r.source === 'site' ? 'с сайта' : 'из Telegram'}`,
    STATUS_LABEL[r.status],
    '',
    `👤 ${e(r.client.name)}`,
    `📞 ${e(opts.mask ? maskPhone(r.client.phone) : formatPhone(r.client.phone))}`,
  ];
  if (!opts.mask && r.client.tgUsername) lines.push(`✈️ @${e(r.client.tgUsername)}`);
  if (r.status === 'CANCELLED' && r.cancelReason) {
    lines[1] = r.cancelReason === 'expired' ? '⌛️ Бронь истекла — окно освобождено' : r.cancelReason === 'client' ? '⚪️ Отменена клиентом' : r.cancelReason === 'declined' ? '⚪️ Клиент отказался от предложенного времени' : '⚪️ Отменена';
  }
  lines.push(`🚗 ${e(r.car)}`, `🔧 ${e(serviceTitle(r.serviceId))}`);
  const part = partTitle(r.partId);
  if (part) lines.push(`🧩 Деталь: ${e(part)}`);
  if (r.description) lines.push(`📝 ${e(r.description)}`);
  lines.push('', `📅 <b>${humanDate(r.date)}, ${r.time}</b>`);
  if (r.proposedDate && r.proposedTime) lines.push(`↪️ Предложено: ${humanDate(r.proposedDate)}, ${r.proposedTime}`);
  if ((r.status === 'NEW' || r.status === 'PENDING') && r.holdUntil) lines.push(`⏳ Окно держим до ${humanInstant(new Date(r.holdUntil), tz)}`);
  if (r.status === 'REJECTED' && r.rejectReason) lines.push(`Причина: ${e(r.rejectReason)}`);
  if (r.photos) lines.push(`📷 Фото: ${r.photos}`);
  return lines.join('\n');
}

/** Кнопки под карточкой — зависят от статуса */
export function ownerCardKeyboard(r: RequestView): InlineKeyboard | undefined {
  const id = r.id;
  const photos = r.photos ? [{ text: `📷 Фото (${r.photos})`, callback_data: `rq:ph:${id}` }] : [];
  if (r.status === 'NEW') {
    return {
      inline_keyboard: [
        [{ text: '✅ Подтвердить', callback_data: `rq:ok:${id}` }, { text: '❌ Отклонить', callback_data: `rq:no:${id}` }],
        [{ text: '🕒 Другое время', callback_data: `rq:mv:${id}` }, { text: '📞 Связаться', callback_data: `rq:ct:${id}` }],
        [{ text: '📋 Подробнее', callback_data: `rq:in:${id}` }, ...photos],
      ],
    };
  }
  if (r.status === 'PENDING') {
    return {
      inline_keyboard: [
        [{ text: '✅ Подтвердить новое время', callback_data: `rq:ok:${id}` }],
        [{ text: '🕒 Другое время', callback_data: `rq:mv:${id}` }, { text: '❌ Отклонить', callback_data: `rq:no:${id}` }],
        [{ text: '📞 Связаться', callback_data: `rq:ct:${id}` }, ...photos],
      ],
    };
  }
  if (r.status === 'CONFIRMED') {
    return {
      inline_keyboard: [
        [{ text: '🕒 Перенести', callback_data: `rq:mv:${id}` }, { text: '🚫 Отменить запись', callback_data: `rq:cx:${id}` }],
        [{ text: '📞 Связаться', callback_data: `rq:ct:${id}` }, { text: '🏁 Выполнена', callback_data: `rq:dn:${id}` }],
        ...(photos.length ? [photos] : []),
      ],
    };
  }
  if (r.status === 'CANCELLED' && r.cancelReason === 'expired') {
    return {
      inline_keyboard: [
        [{ text: '✅ Подтвердить всё равно', callback_data: `rq:ok:${id}` }, { text: '🕒 Другое время', callback_data: `rq:mv:${id}` }],
        [{ text: '📞 Связаться', callback_data: `rq:ct:${id}` }, ...photos],
      ],
    };
  }
  return photos.length || r.status !== 'COMPLETED'
    ? { inline_keyboard: [[{ text: '📞 Связаться', callback_data: `rq:ct:${id}` }, ...photos]] }
    : undefined;
}
