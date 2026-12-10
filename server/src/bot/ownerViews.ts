import { formatPhone } from '../../../src/lib/phone.ts';
import type { Db } from '../db.ts';
import { serviceTitle } from '../requests.ts';
import {
  bookingRange, hoursFor, loadCalendar, loadSettings, loadWeek, slotsFor, today, type Settings,
} from '../schedule.ts';
import { escapeHtml as e, type InlineButton, type InlineKeyboard, type ReplyKeyboard } from '../telegram.ts';
import { addDays, hmToMin, humanDate, minToHm, weekday, type HM, type ISODate } from '../time.ts';

/** Экраны бота владельца: текст + кнопки. Только чтение из базы, без изменений. */

export const MENU = {
  NEW: '🆕 Новые заявки',
  TODAY: '📅 Сегодня',
  TOMORROW: '📅 Завтра',
  UPCOMING: '🗂 Все записи',
  CALENDAR: '🗓 Расписание',
  HOURS: '⚙️ Часы и окна',
  NOTIFY: '🔔 Уведомления',
} as const;

export const menuKeyboard: ReplyKeyboard = {
  keyboard: [
    [{ text: MENU.NEW }],
    [{ text: MENU.TODAY }, { text: MENU.TOMORROW }, { text: MENU.UPCOMING }],
    [{ text: MENU.CALENDAR }, { text: MENU.HOURS }, { text: MENU.NOTIFY }],
  ],
  resize_keyboard: true,
  is_persistent: true,
};

export type View = { text: string; keyboard?: InlineKeyboard };

/** 2026-12-12 ↔ 20261212 — компактная дата для кнопок (в callback_data не больше 64 байт) */
export const packDate = (d: ISODate) => d.replace(/-/g, '');
export const unpackDate = (s: string): ISODate => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
export const packTime = (t: HM) => t.replace(':', '');
export const unpackTime = (s: string): HM => `${s.slice(0, 2)}:${s.slice(2, 4)}`;

const WD_FULL = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
const WD_SHORT = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const ddmm = (d: ISODate) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;
const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/* ─────────── Списки заявок и записей ─────────── */

type Row = {
  id: string; status: string; d: ISODate; t: HM; pd: ISODate | null; pt: HM | null;
  name: string; service_id: string; car: string;
};

const ICON: Record<string, string> = { NEW: '🆕', PENDING: '🕒', CONFIRMED: '✅', COMPLETED: '🏁' };

export async function newRequestsView(db: Db): Promise<View> {
  const rows = await db.query<Row>(
    `select r.id::text, r.status, r.slot_date::text as d, to_char(r.slot_time, 'HH24:MI') as t,
            r.proposed_date::text as pd, to_char(r.proposed_time, 'HH24:MI') as pt,
            c.name, r.service_id, r.car
       from requests r join clients c on c.id = r.client_id
      where r.status in ('NEW', 'PENDING') order by r.created_at limit 30`,
  );
  if (!rows.length) return { text: '🆕 Новых заявок нет — всё разобрано 👌' };
  const lines = rows.map((r) => {
    const when = r.status === 'PENDING' && r.pd ? `${humanDate(r.pd)}, ${r.pt} (предложено)` : `${humanDate(r.d)}, ${r.t}`;
    return `${ICON[r.status]} <b>№${r.id}</b> · ${when}\n     ${e(r.name)} · ${e(serviceTitle(r.service_id))}`;
  });
  return {
    text: `🆕 <b>Ждут решения: ${rows.length}</b>\n\n${lines.join('\n\n')}`,
    keyboard: { inline_keyboard: chunk(rows.map((r) => ({ text: `№${r.id} ${r.name.split(' ')[0]}`, callback_data: `rq:in:${r.id}` })), 2) },
  };
}

/** Записи на день: подтверждённые, брони и ручные блокировки */
async function dayEntries(db: Db, date: ISODate) {
  return db.query<{ t: HM; dur: number; kind: string; status: string; id: string | null; name: string | null; service_id: string | null; car: string | null; note: string | null }>(
    `select to_char(a.slot_time, 'HH24:MI') as t, a.duration_min as dur, a.kind, a.status,
            r.id::text, c.name, r.service_id, r.car, a.note
       from appointments a
       left join requests r on r.id = a.request_id
       left join clients c on c.id = r.client_id
      where a.slot_date = $1 and (a.status in ('CONFIRMED', 'COMPLETED') or (a.status = 'HOLD' and a.hold_until > now()))
      order by a.slot_time`,
    [date],
  );
}

export async function dayListView(db: Db, date: ISODate, title: string): Promise<View> {
  const [rows, cal] = await Promise.all([dayEntries(db, date), loadCalendar(db, date, date)]);
  const hours = hoursFor(date, cal.week, cal.overrides);
  const head = `${title}, <b>${humanDate(date)}</b>${hours ? ` · ${minToHm(hours.open)}–${minToHm(hours.close)}` : ' · выходной'}`;
  const free = slotsFor(cal, date, new Date()).filter((s) => s.status === 'free').length;
  const items = rows.map((r) => {
    if (r.kind === 'manual') return `${r.t} 🔒 занято вручную${r.note ? ` · ${e(r.note)}` : ''}`;
    const icon = r.status === 'HOLD' ? '⏳' : r.status === 'COMPLETED' ? '🏁' : '✅';
    return `${r.t} ${icon} <b>${e(r.name ?? '')}</b> · ${e(serviceTitle(r.service_id ?? ''))} · ${e(r.car ?? '')} (№${r.id})`;
  });
  const text = [head, '', items.length ? items.join('\n') : 'Записей нет.', '', hours ? `Свободных окон: ${free}` : '', rows.some((r) => r.status === 'HOLD') ? '⏳ — ждёт вашего решения' : '']
    .filter((x, i, a) => x !== '' || (i > 0 && a[i - 1] !== '')).join('\n').trim();
  const buttons: InlineButton[] = rows.filter((r) => r.id).map((r) => ({ text: `${r.t} №${r.id}`, callback_data: `rq:in:${r.id}` }));
  return {
    text,
    keyboard: { inline_keyboard: [...chunk(buttons, 3), [{ text: '🗓 Открыть день в расписании', callback_data: `day:${packDate(date)}` }]] },
  };
}

export async function upcomingView(db: Db, settings: Settings): Promise<View> {
  const from = today(settings, new Date());
  const rows = await db.query<Row>(
    `select r.id::text, r.status, r.slot_date::text as d, to_char(r.slot_time, 'HH24:MI') as t,
            null as pd, null as pt, c.name, r.service_id, r.car
       from requests r join clients c on c.id = r.client_id
      where r.status = 'CONFIRMED' and r.slot_date >= $1
      order by r.slot_date, r.slot_time limit 40`,
    [from],
  );
  if (!rows.length) return { text: '🗂 Подтверждённых записей впереди нет.' };
  const byDay = new Map<ISODate, Row[]>();
  for (const r of rows) byDay.set(r.d, [...(byDay.get(r.d) ?? []), r]);
  const blocks = [...byDay].map(([d, rs]) => `<b>${humanDate(d)}</b>\n${rs.map((r) => `${r.t} · ${e(r.name)} · ${e(serviceTitle(r.service_id))} (№${r.id})`).join('\n')}`);
  return {
    text: `🗂 <b>Предстоящие записи: ${rows.length}</b>\n\n${blocks.join('\n\n')}`,
    keyboard: { inline_keyboard: chunk(rows.map((r) => ({ text: `${ddmm(r.d)} ${r.t} №${r.id}`, callback_data: `rq:in:${r.id}` })), 2) },
  };
}

/* ─────────── Календарь и день ─────────── */

const PAGE = 14;

export async function calendarView(db: Db, page: number): Promise<View> {
  const settings = await loadSettings(db);
  const start = addDays(today(settings, new Date()), page * PAGE);
  const end = addDays(start, PAGE - 1);
  const cal = await loadCalendar(db, start, end);
  const counts = await db.query<{ d: ISODate; n: number }>(
    `select slot_date::text as d, count(*)::int as n from appointments
      where slot_date between $1 and $2 and kind = 'booking'
        and (status = 'CONFIRMED' or (status = 'HOLD' and hold_until > now()))
      group by slot_date`,
    [start, end],
  );
  const booked = new Map(counts.map((c) => [c.d, c.n]));
  const btns: InlineButton[] = [];
  for (let i = 0; i < PAGE; i++) {
    const d = addDays(start, i);
    const h = hoursFor(d, cal.week, cal.overrides);
    const label = h ? `${WD_SHORT[weekday(d)]} ${ddmm(d)} · ${booked.get(d) ?? 0} зап.` : `${WD_SHORT[weekday(d)]} ${ddmm(d)} · выходной`;
    btns.push({ text: label, callback_data: `day:${packDate(d)}` });
  }
  const nav: InlineButton[] = [];
  if (page > 0) nav.push({ text: '← Раньше', callback_data: `cal:${page - 1}` });
  if (page < 3) nav.push({ text: 'Дальше →', callback_data: `cal:${page + 1}` });
  return {
    text: `🗓 <b>Расписание</b> · ${ddmm(start)} — ${ddmm(end)}\n\nВыберите день: посмотреть записи, занять или освободить окна, сделать выходным.`,
    keyboard: { inline_keyboard: [...chunk(btns, 2), nav] },
  };
}

export async function dayEditView(db: Db, date: ISODate): Promise<View> {
  const [cal, entries] = await Promise.all([loadCalendar(db, date, date), dayEntries(db, date)]);
  const hours = hoursFor(date, cal.week, cal.overrides);
  const now = new Date();
  const back = { text: '← Календарь', callback_data: 'cal:0' };
  if (!hours) {
    return {
      text: `🗓 <b>${WD_FULL[weekday(date)]}, ${humanDate(date).split(', ')[1]}</b>\n\nВыходной — запись закрыта.`,
      keyboard: { inline_keyboard: [[{ text: '✅ Сделать рабочим днём', callback_data: `dof:${packDate(date)}:1` }], [back]] },
    };
  }
  const slots = slotsFor(cal, date, now);
  const at = (t: HM) => entries.find((x) => x.t === t) ?? entries.find((x) => {
    const a = hmToMin(t);
    const b = hmToMin(x.t);
    return b < a + cal.settings.slotMinutes && a < b + x.dur;
  });
  const lines: string[] = [];
  const btns: InlineButton[] = [];
  for (const s of slots) {
    const x = at(s.time);
    if (x?.kind === 'manual') {
      lines.push(`${s.time} 🔒 занято вручную`);
      btns.push({ text: `🔒 ${s.time}`, callback_data: `sl:${packDate(date)}:${packTime(s.time)}` });
    } else if (x) {
      const icon = x.status === 'HOLD' ? '⏳' : x.status === 'COMPLETED' ? '🏁' : '✅';
      lines.push(`${s.time} ${icon} ${e(x.name ?? '')} · ${e(serviceTitle(x.service_id ?? ''))} (№${x.id})`);
      btns.push({ text: `${icon} ${s.time}`, callback_data: `rq:in:${x.id}` });
    } else if (s.status === 'past') {
      lines.push(`${s.time} · прошло`);
      btns.push({ text: `· ${s.time}`, callback_data: 'nop' });
    } else {
      lines.push(`${s.time} ▫️ свободно`);
      btns.push({ text: `▫️ ${s.time}`, callback_data: `sl:${packDate(date)}:${packTime(s.time)}` });
    }
  }
  return {
    text: [
      `🗓 <b>${WD_FULL[weekday(date)]}, ${humanDate(date).split(', ')[1]}</b> · ${minToHm(hours.open)}–${minToHm(hours.close)}`,
      '',
      lines.join('\n') || 'Окон нет.',
      '',
      'Нажмите ▫️ свободное окно — оно станет занятым (🔒). Нажмите 🔒 — снова освободится. ✅ и ⏳ открывают заявку.',
    ].join('\n'),
    keyboard: {
      inline_keyboard: [
        ...chunk(btns, 4),
        [{ text: '🚫 Сделать выходным', callback_data: `dof:${packDate(date)}:0` }],
        [back],
      ],
    },
  };
}

/** Выбор даты для переноса или предложения другого времени */
export async function pickDateView(db: Db, requestId: number, page = 0): Promise<View> {
  const settings = await loadSettings(db);
  const range = bookingRange(settings, new Date());
  const start = addDays(range.from, page * PAGE);
  const end = addDays(start, PAGE - 1);
  const cal = await loadCalendar(db, start, end);
  const btns: InlineButton[] = [];
  for (let i = 0; i < PAGE; i++) {
    const d = addDays(start, i);
    if (d > range.to) break;
    const free = slotsFor(cal, d, new Date()).filter((s) => s.status === 'free').length;
    if (!free) continue;
    btns.push({ text: `${WD_SHORT[weekday(d)]} ${ddmm(d)} · ${free} св.`, callback_data: `pd:${requestId}:${packDate(d)}` });
  }
  const nav: InlineButton[] = [];
  if (page > 0) nav.push({ text: '← Раньше', callback_data: `pdp:${requestId}:${page - 1}` });
  if (end < range.to) nav.push({ text: 'Дальше →', callback_data: `pdp:${requestId}:${page + 1}` });
  return {
    text: `🕒 <b>Заявка №${requestId}</b> — выберите новую дату:`,
    keyboard: { inline_keyboard: [...chunk(btns, 2), nav, [{ text: 'Отмена', callback_data: 'close' }]].filter((r) => r.length) },
  };
}

export async function pickTimeView(db: Db, requestId: number, date: ISODate): Promise<View> {
  const cal = await loadCalendar(db, date, date);
  const free = slotsFor(cal, date, new Date()).filter((s) => s.status === 'free');
  return {
    text: `🕒 <b>Заявка №${requestId}</b> · ${humanDate(date)} — выберите время:`,
    keyboard: {
      inline_keyboard: [
        ...chunk(free.map((s) => ({ text: s.time, callback_data: `pt:${requestId}:${packDate(date)}:${packTime(s.time)}` })), 4),
        [{ text: '← Другая дата', callback_data: `rq:mv:${requestId}` }],
      ],
    },
  };
}

/* ─────────── Рабочие часы, окна, уведомления ─────────── */

export async function hoursView(db: Db): Promise<View> {
  const [week, s] = await Promise.all([loadWeek(db), loadSettings(db)]);
  const order = [1, 2, 3, 4, 5, 6, 0];
  const lines = order.map((d) => {
    const h = week[d];
    return `${WD_SHORT[d]}  ${h ? `${minToHm(h.open)}–${minToHm(h.close)}` : 'выходной'}`;
  });
  return {
    text: [
      '⚙️ <b>Рабочие часы</b>',
      '',
      `<code>${lines.join('\n')}</code>`,
      '',
      `Длительность окна: <b>${s.slotMinutes} мин</b>`,
      `Бронь без подтверждения: <b>${s.holdWorkingHours} рабочих ч</b>`,
      '',
      'Нажмите на день недели, чтобы поменять часы. Отдельные выходные (праздник, отпуск) — в 🗓 Расписании.',
    ].join('\n'),
    keyboard: {
      inline_keyboard: [
        ...chunk(order.map((d) => ({ text: WD_SHORT[d], callback_data: `wh:d:${d}` })), 4),
        [{ text: '⏱ Длительность окна', callback_data: 'wh:dur' }],
        [{ text: '⏳ Сколько держать бронь', callback_data: 'wh:hold' }],
      ],
    },
  };
}

export function hoursOpenView(wd: number): View {
  const opts = [7, 8, 9, 10, 11, 12];
  return {
    text: `⚙️ <b>${WD_FULL[wd]}</b> — во сколько открываетесь?`,
    keyboard: {
      inline_keyboard: [
        ...chunk(opts.map((h) => ({ text: `${String(h).padStart(2, '0')}:00`, callback_data: `who:${wd}:${h}` })), 3),
        [{ text: '🚫 Выходной', callback_data: `whx:${wd}` }],
        [{ text: '← Назад', callback_data: 'wh' }],
      ],
    },
  };
}

export function hoursCloseView(wd: number, open: number): View {
  const opts = [14, 15, 16, 17, 18, 19, 20, 21, 22].filter((h) => h > open);
  return {
    text: `⚙️ <b>${WD_FULL[wd]}</b> · открытие ${String(open).padStart(2, '0')}:00 — во сколько закрываетесь?`,
    keyboard: {
      inline_keyboard: [
        ...chunk(opts.map((h) => ({ text: `${h}:00`, callback_data: `whc:${wd}:${open}:${h}` })), 3),
        [{ text: '← Назад', callback_data: `wh:d:${wd}` }],
      ],
    },
  };
}

export async function durationView(db: Db): Promise<View> {
  const s = await loadSettings(db);
  return {
    text: `⏱ <b>Длительность окна</b>\n\nСейчас: ${s.slotMinutes} мин. Это шаг, с которым клиенты видят свободное время. Уже сделанные записи не сдвинутся.`,
    keyboard: {
      inline_keyboard: [
        [30, 45, 60, 90, 120].map((m) => ({ text: m === s.slotMinutes ? `• ${m} •` : `${m}`, callback_data: `wdur:${m}` })),
        [{ text: '← Назад', callback_data: 'wh' }],
      ],
    },
  };
}

export async function holdView(db: Db): Promise<View> {
  const s = await loadSettings(db);
  return {
    text: `⏳ <b>Сколько держать окно за неподтверждённой заявкой</b>\n\nСейчас: ${s.holdWorkingHours} рабочих часов (ночь и выходные не считаются). Если не подтвердить заявку за это время, окно освободится, а клиент получит сообщение.`,
    keyboard: {
      inline_keyboard: [
        [4, 8, 12, 24].map((h) => ({ text: h === s.holdWorkingHours ? `• ${h} ч •` : `${h} ч`, callback_data: `whold:${h}` })),
        [{ text: '← Назад', callback_data: 'wh' }],
      ],
    },
  };
}

export async function notifyView(db: Db): Promise<View> {
  const s = await loadSettings(db);
  const mark = (v: boolean) => (v ? '✅' : '⬜️');
  return {
    text: [
      '🔔 <b>Уведомления</b>',
      '',
      'Новые заявки приходят сюда всегда. Остальное — по желанию:',
    ].join('\n'),
    keyboard: {
      inline_keyboard: [
        [{ text: `${mark(s.digestEnabled)} Утренняя сводка записей`, callback_data: 'ns:digestEnabled' }],
        [{ text: `${mark(s.remindersEnabled)} Напоминать клиентам накануне`, callback_data: 'ns:remindersEnabled' }],
        [{ text: `${mark(s.quietNight)} Без звука ночью (21:00–8:00)`, callback_data: 'ns:quietNight' }],
      ],
    },
  };
}

export const contactText = (name: string, phone: string, tgUsername: string | null, linked: boolean) =>
  [
    `📞 <b>${e(name)}</b>`,
    `${formatPhone(phone)}`,
    tgUsername ? `✈️ @${e(tgUsername)}` : '',
    linked ? '\nМожно написать клиенту прямо отсюда — он получит сообщение в нашем боте.' : '\nTelegram клиента не привязан — позвоните по номеру выше.',
  ].filter(Boolean).join('\n');

