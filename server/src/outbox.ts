import { ownerRecipients } from './admins.ts';
import { fromBase64, toBase64 } from './bytes.ts';
import type { Db } from './db.ts';
import type { Env } from './env.ts';
import { log } from './log.ts';
import { getRequest, ownerCard, ownerCardKeyboard } from './requests.ts';
import { refreshCards } from './actions.ts';
import { hoursFor, isQuiet, loadOverrides, loadSettings, loadWeek } from './schedule.ts';
import { roleOf } from './tgusers.ts';
import { downloadFile, escapeHtml, sendMessage, sendPhotos, TgError, type InlineKeyboard } from './telegram.ts';
import { addDays, hmToMin, humanDate, zoned } from './time.ts';

/**
 * Очередь уведомлений. Каждое уведомление сначала пишется в таблицу outbox,
 * потом отправляется. Если Telegram недоступен — повтор с нарастающей паузой.
 * Так заявка не теряется, даже если отправка сорвалась.
 */
type Job = { id: number; kind: string; payload: Record<string, unknown>; attempts: number };

const BACKOFF_MIN = [1, 2, 5, 15, 30, 60, 120, 240, 480, 720];
const MAX_ATTEMPTS = 14;

export async function enqueue(db: Db, kind: string, payload: Record<string, unknown>) {
  await db.query('insert into outbox (kind, payload) values ($1, $2)', [kind, JSON.stringify(payload)]);
}

/** Взять пачку готовых к отправке задач. Две параллельные обработки не возьмут одну задачу. */
async function claim(db: Db, limit: number, onlyRequest?: number): Promise<Job[]> {
  const rows = await db.query<{ id: string; kind: string; payload: string; attempts: number }>(
    `update outbox set locked_at = now(), attempts = attempts + 1
      where id in (
        select id from outbox
         where sent_at is null and next_at <= now()
           and (locked_at is null or locked_at < now() - interval '2 minutes')
           and ($2::bigint is null or payload->>'request_id' = $2::text)
         order by id limit $1
         for update skip locked)
      returning id::text, kind, payload::text, attempts`,
    [limit, onlyRequest ?? null],
  );
  return rows.map((r) => ({ id: Number(r.id), kind: r.kind, payload: JSON.parse(r.payload), attempts: r.attempts }));
}

export async function processOutbox(db: Db, env: Env, opts: { limit?: number; requestId?: number } = {}) {
  const jobs = await claim(db, opts.limit ?? 20, opts.requestId);
  for (const job of jobs) {
    try {
      await handle(db, env, job);
      await db.query('update outbox set sent_at = now(), locked_at = null, last_error = null where id = $1', [job.id]);
    } catch (e) {
      const err = e instanceof Error ? e.message : String(e);
      const giveUp = job.attempts >= MAX_ATTEMPTS || (e instanceof TgError && e.permanent && job.kind.startsWith('client_'));
      const waitMin = e instanceof TgError && e.retryAfter ? Math.ceil(e.retryAfter / 60) : BACKOFF_MIN[Math.min(job.attempts - 1, BACKOFF_MIN.length - 1)];
      await db.query(
        `update outbox set locked_at = null, last_error = $2,
                next_at = case when $3 then 'infinity'::timestamptz else now() + make_interval(mins => $4) end
          where id = $1`,
        [job.id, err.slice(0, 1000), giveUp, waitMin],
      );
      const hint = e instanceof TgError && e.permanent && !job.kind.startsWith('client_')
        ? 'Получатель не нажал Start в боте владельца или заблокировал его'
        : undefined;
      await log(db, giveUp ? 'error' : 'warn', 'outbox', `${job.kind} #${job.id}: ${err}`, { payload: job.payload, attempt: job.attempts, hint });
    }
  }
  return jobs.length;
}

/** Ускорить отправку уведомлений по заявке (после сохранения фото) и сразу отправить */
export async function flushRequest(db: Db, env: Env, requestId: number) {
  await db.query(
    `update outbox set next_at = now() where sent_at is null and payload->>'request_id' = $1::text and attempts = 0`,
    [requestId],
  );
  // Сначала рассылка по администраторам, затем сами карточки
  await processOutbox(db, env, { requestId });
  await processOutbox(db, env, { requestId });
}

async function handle(db: Db, env: Env, job: Job) {
  const p = job.payload;
  switch (job.kind) {
    case 'owner_new_request':
      return fanOutToOwners(db, env, 'owner_card', { request_id: p.request_id });
    case 'owner_card':
      return sendOwnerCard(db, env, Number(p.request_id), Number(p.chat_id), job.id);
    case 'request_expired':
      return requestExpired(db, env, Number(p.request_id));
    case 'owner_text': {
      const quiet = isQuiet(await loadSettings(db), new Date());
      return void (await sendMessage(ownerToken(env), Number(p.chat_id), String(p.text), p.keyboard as InlineKeyboard | undefined, { silent: quiet }));
    }
    case 'owner_question':
      return fanOutToOwners(db, env, 'owner_question_copy', { ...p });
    case 'owner_question_copy':
      return sendQuestionCopy(db, env, p);
    case 'client_status':
      return clientStatus(db, env, Number(p.request_id), String(p.event));
    case 'client_text':
      return void (await sendMessage(clientToken(env), Number(p.tg_id), String(p.text), p.keyboard as InlineKeyboard | undefined));
    default:
      throw new Error(`неизвестный тип задачи ${job.kind}`);
  }
}

const ownerToken = (env: Env) => {
  if (!env.OWNER_BOT_TOKEN) throw new Error('OWNER_BOT_TOKEN не задан');
  return env.OWNER_BOT_TOKEN;
};
const clientToken = (env: Env) => {
  if (!env.CLIENT_BOT_TOKEN) throw new Error('CLIENT_BOT_TOKEN не задан');
  return env.CLIENT_BOT_TOKEN;
};

/** Разослать задачу каждому администратору отдельно — сбой у одного не повторяет отправку другим */
async function fanOutToOwners(db: Db, env: Env, kind: string, payload: Record<string, unknown>) {
  const ids = await ownerRecipients(db, env);
  if (!ids.length) throw new Error('Не задан ни один владелец (OWNER_IDS) — уведомление ждёт');
  await db.query(
    `insert into outbox (kind, payload)
     select $1, $2::jsonb || jsonb_build_object('chat_id', x) from unnest($3::bigint[]) as x`,
    [kind, JSON.stringify(payload), ids],
  );
}

async function sendOwnerCard(db: Db, env: Env, requestId: number, chatId: number, jobId: number) {
  const token = ownerToken(env);
  const r = await getRequest(db, requestId);
  if (!r) throw new Error(`заявка ${requestId} не найдена`);

  const photos = await db.query<{ id: string; mime: string; owner_file_id: string | null; b64: string | null; client_file_id: string | null }>(
    `select id::text, mime, owner_file_id, client_file_id, case when owner_file_id is null then encode(bytes, 'base64') end as b64
       from request_photos where request_id = $1 order by id limit 10`,
    [requestId],
  );
  // Фото из клиентского бота: file_id другого бота не подходит — скачиваем и загружаем заново
  for (const ph of photos) {
    if (!ph.owner_file_id && !ph.b64 && ph.client_file_id && env.CLIENT_BOT_TOKEN) {
      ph.b64 = toBase64(await downloadFile(env.CLIENT_BOT_TOKEN, ph.client_file_id));
    }
  }
  const settings = await loadSettings(db);
  const silent = isQuiet(settings, new Date());
  const mask = (await roleOf(db, env, chatId)) === 'demo' && r.client.tgId !== chatId;
  const ready = photos.filter((ph) => ph.owner_file_id || ph.b64);
  if (ready.length) {
    const ids = await sendPhotos(
      token, chatId,
      ready.map((ph) => (ph.owner_file_id ? { fileId: ph.owner_file_id } : { bytes: fromBase64(ph.b64!), mime: ph.mime })),
      `📷 Фото к заявке №${requestId}`,
      { silent },
    );
    for (let i = 0; i < ready.length; i++) {
      if (!ready[i].owner_file_id && ids[i]) {
        await db.query('update request_photos set owner_file_id = $2 where id = $1', [ready[i].id, ids[i]]);
      }
    }
  }

  const msg = await sendMessage(token, chatId, ownerCard(r, settings.timezone, { mask }), ownerCardKeyboard(r), { silent });
  await db.query(
    `insert into owner_cards (request_id, chat_id, message_id) values ($1, $2, $3)
     on conflict (request_id, chat_id) do update set message_id = excluded.message_id`,
    [requestId, chatId, msg.message_id],
  );

  // Фото доставлены всем — байты больше не нужны, остаётся file_id в Telegram
  await db.query(
    `update request_photos set bytes = null
      where request_id = $1 and owner_file_id is not null
        and not exists (select 1 from outbox where kind = 'owner_card' and sent_at is null
                         and payload->>'request_id' = $1::text and id <> $2)`,
    [requestId, jobId],
  );
}

async function requestExpired(db: Db, env: Env, requestId: number) {
  const r = await getRequest(db, requestId);
  if (!r) return;
  const when = `${humanDate(r.date)}, ${r.time}`;
  await refreshCards(db, env, requestId);
  await fanOutToOwners(db, env, 'owner_text', {
    request_id: requestId,
    text: `⌛️ Бронь по заявке №${requestId} истекла — окно ${when} снова свободно.\nЕсли ещё не поздно, нажмите «Подтвердить всё равно» в карточке заявки.`,
  });
  if (r.client.tgId && env.CLIENT_BOT_TOKEN) {
    await enqueue(db, 'client_text', {
      request_id: requestId,
      tg_id: r.client.tgId,
      text: `К сожалению, мастер не успел подтвердить заявку №${requestId} на ${when}. Выберите другое время — мы постараемся ответить быстрее.`,
    });
  }
}

/** Сообщить клиенту о решении мастера (только если клиент в Telegram) */
async function clientStatus(db: Db, env: Env, requestId: number, event: string) {
  const r = await getRequest(db, requestId);
  if (!r?.client.tgId || !env.CLIENT_BOT_TOKEN) return;
  const when = (d: string, t: string) => `<b>${humanDate(d)}, ${t}</b>`;
  const n = `№${requestId}`;
  let text: string;
  let keyboard: InlineKeyboard | undefined;
  switch (event) {
    case 'confirmed':
      text = `✅ Запись ${n} подтверждена!\n\nЖдём вас ${when(r.date, r.time)}.\nАдрес и маршрут — в разделе «Связаться с мастером». Накануне пришлём напоминание.`;
      keyboard = { inline_keyboard: [[{ text: 'Не смогу приехать', callback_data: `cl:cx:${requestId}` }]] };
      break;
    case 'rejected':
      text = `К сожалению, мастер не может принять заявку ${n}.${r.rejectReason ? `\nПричина: ${r.rejectReason.replace(/</g, '&lt;')}` : ''}\n\nВы можете выбрать другое время или задать вопрос — просто напишите сюда.`;
      keyboard = { inline_keyboard: [[{ text: '📅 Записаться на другое время', callback_data: 'cl:book' }]] };
      break;
    case 'proposed':
      if (!r.proposedDate || !r.proposedTime) return;
      text = `🕒 По заявке ${n} мастер предлагает другое время: ${when(r.proposedDate, r.proposedTime)}.\n\nПодходит?`;
      keyboard = {
        inline_keyboard: [
          [{ text: '✅ Подходит', callback_data: `cl:acc:${requestId}` }, { text: '❌ Не подходит', callback_data: `cl:dec:${requestId}` }],
        ],
      };
      break;
    case 'moved':
      text = `🕒 Запись ${n} перенесена на ${when(r.date, r.time)}.\nЕсли это время не подходит — напишите нам сюда.`;
      break;
    case 'cancelled':
      text = `Запись ${n} на ${when(r.date, r.time)} отменена мастером. Если это неожиданно — напишите нам сюда, разберёмся.`;
      keyboard = { inline_keyboard: [[{ text: '📅 Записаться заново', callback_data: 'cl:book' }]] };
      break;
    default:
      return;
  }
  await sendMessage(clientToken(env), r.client.tgId, text, keyboard);
}

/** Утренняя сводка владельцу и напоминания клиентам накануне — вызывается плановой задачей */
export async function dailyJobs(db: Db, env: Env, now: Date) {
  const s = await loadSettings(db);
  const z = zoned(now, s.timezone);
  const week = await loadWeek(db);
  const overrides = await loadOverrides(db, z.date, z.date);
  const hours = hoursFor(z.date, week, overrides);

  // Сводка: за час до открытия, раз в день
  if (s.digestEnabled && hours && z.minutes >= hours.open - 60 && z.minutes < hours.close) {
    const done = await db.query(
      `insert into settings (key, value) values ('lastDigest', to_jsonb($1::text))
       on conflict (key) do update set value = excluded.value, updated_at = now()
       where settings.value #>> '{}' is distinct from $1
       returning 1`,
      [z.date],
    );
    if (done.length) {
      const rows = await db.query<{ t: string; name: string; id: string }>(
        `select to_char(r.slot_time, 'HH24:MI') as t, c.name, r.id::text from requests r join clients c on c.id = r.client_id
          where r.status = 'CONFIRMED' and r.slot_date = $1 order by r.slot_time`,
        [z.date],
      );
      const [{ n }] = await db.query<{ n: number }>(`select count(*)::int as n from requests where status in ('NEW', 'PENDING')`);
      const list = rows.length ? rows.map((x) => `${x.t} · ${x.name.replace(/</g, '&lt;')} (№${x.id})`).join('\n') : 'Записей нет.';
      await fanOutToOwners(db, env, 'owner_text', {
        text: `☀️ <b>Доброе утро! Сегодня, ${humanDate(z.date)}</b>\n\n${list}${n ? `\n\n🆕 Ждут решения: ${n}` : ''}`,
      });
    }
  }

  // Напоминания клиентам: в reminderTime о записях на завтра
  if (s.remindersEnabled && env.CLIENT_BOT_TOKEN) {
    if (z.minutes >= hmToMin(s.reminderTime)) {
      const tomorrow = addDays(z.date, 1);
      const due = await db.query<{ id: string; tg: string; t: string }>(
        `update requests r set reminded_at = now()
           from clients c
          where c.id = r.client_id and c.tg_user_id is not null
            and r.status = 'CONFIRMED' and r.slot_date = $1 and r.reminded_at is null
          returning r.id::text, c.tg_user_id::text as tg, to_char(r.slot_time, 'HH24:MI') as t`,
        [tomorrow],
      );
      for (const d of due) {
        await enqueue(db, 'client_text', {
          request_id: Number(d.id),
          tg_id: Number(d.tg),
          text: `🔔 Напоминаем: завтра, ${humanDate(tomorrow)}, в <b>${d.t}</b> ждём вас в мастерской (запись №${d.id}).`,
          keyboard: { inline_keyboard: [[{ text: 'Не смогу приехать', callback_data: `cl:cx:${d.id}` }]] },
        });
      }
    }
  }
}

/**
 * Вопрос или просьба клиента — владельцу. Под сообщением кнопка «Ответить»,
 * а ещё можно просто ответить (reply): копия запоминается в owner_copies.
 */
async function sendQuestionCopy(db: Db, env: Env, p: Record<string, unknown>) {
  const token = ownerToken(env);
  const chatId = Number(p.chat_id);
  const clientTgId = Number(p.client_tg_id);
  const [u] = await db.query<{ first_name: string | null; last_name: string | null; username: string | null; name: string | null; phone: string | null }>(
    `select tu.first_name, tu.last_name, tu.username, c.name, c.phone
       from telegram_users tu left join clients c on c.tg_user_id = tu.tg_id
      where tu.bot = 'client' and tu.tg_id = $1 order by c.updated_at desc nulls last limit 1`,
    [clientTgId],
  );
  const demo = (await roleOf(db, env, chatId)) === 'demo' && chatId !== clientTgId;
  const who = [
    `👤 <b>${escapeHtml(u?.name || [u?.first_name, u?.last_name].filter(Boolean).join(' ') || 'Клиент')}</b>`,
    u?.username && !demo ? `@${escapeHtml(u.username)}` : '',
  ].filter(Boolean).join(' · ');
  const phone = u?.phone ? (demo ? `📞 +${u.phone.slice(0, 2)}•••••${u.phone.slice(-2)}` : `📞 +${u.phone}`) : '';
  const head = p.kind === 'callback' ? '📞 <b>Просит перезвонить</b>' : '💬 <b>Вопрос из клиентского бота</b>';
  const body = p.text ? `\n\n${escapeHtml(String(p.text))}` : '';
  const text = [head, who, phone].filter(Boolean).join('\n') + body + '\n\n<i>Ответьте на это сообщение (reply) — ответ уйдёт клиенту.</i>';
  const keyboard: InlineKeyboard = { inline_keyboard: [[{ text: '✉️ Ответить', callback_data: `qa:${clientTgId}` }]] };
  const silent = isQuiet(await loadSettings(db), new Date());

  const fileIds = (p.photos as string[] | undefined) ?? [];
  const remember = async (messageId: number) =>
    db.query(`insert into owner_copies (chat_id, message_id, client_tg_id) values ($1, $2, $3) on conflict do nothing`, [chatId, messageId, clientTgId]);
  if (fileIds.length && env.CLIENT_BOT_TOKEN) {
    const photos = [];
    for (const f of fileIds.slice(0, 5)) photos.push({ bytes: await downloadFile(env.CLIENT_BOT_TOKEN, f), mime: 'image/jpeg' });
    await sendPhotos(token, chatId, photos, undefined, { silent });
  }
  const msg = await sendMessage(token, chatId, text, keyboard, { silent });
  await remember(msg.message_id);
}
