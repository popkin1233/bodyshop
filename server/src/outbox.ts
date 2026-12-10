import { ownerRecipients } from './admins.ts';
import { fromBase64 } from './bytes.ts';
import type { Db } from './db.ts';
import type { Env } from './env.ts';
import { log } from './log.ts';
import { getRequest, ownerCard, ownerCardKeyboard } from './requests.ts';
import { loadSettings } from './schedule.ts';
import { sendMessage, sendPhotos, TgError, type InlineKeyboard } from './telegram.ts';
import { humanDate } from './time.ts';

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
    case 'owner_text':
      return void (await sendMessage(ownerToken(env), Number(p.chat_id), String(p.text), p.keyboard as InlineKeyboard | undefined));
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

  const photos = await db.query<{ id: string; mime: string; owner_file_id: string | null; b64: string | null }>(
    `select id::text, mime, owner_file_id, case when owner_file_id is null then encode(bytes, 'base64') end as b64
       from request_photos where request_id = $1 order by id limit 10`,
    [requestId],
  );
  const ready = photos.filter((ph) => ph.owner_file_id || ph.b64);
  if (ready.length) {
    const ids = await sendPhotos(
      token, chatId,
      ready.map((ph) => (ph.owner_file_id ? { fileId: ph.owner_file_id } : { bytes: fromBase64(ph.b64!), mime: ph.mime })),
      `📷 Фото к заявке №${requestId}`,
    );
    for (let i = 0; i < ready.length; i++) {
      if (!ready[i].owner_file_id && ids[i]) {
        await db.query('update request_photos set owner_file_id = $2 where id = $1', [ready[i].id, ids[i]]);
      }
    }
  }

  const settings = await loadSettings(db);
  const msg = await sendMessage(token, chatId, ownerCard(r, settings.timezone), ownerCardKeyboard(r));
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
  await fanOutToOwners(db, env, 'owner_text', {
    request_id: requestId,
    text: `⌛️ Бронь по заявке №${requestId} истекла — окно ${when} снова свободно.\nКлиент: ${r.client.name}, ${r.client.phone}`,
  });
  if (r.client.tgId && env.CLIENT_BOT_TOKEN) {
    await enqueue(db, 'client_text', {
      request_id: requestId,
      tg_id: r.client.tgId,
      text: `К сожалению, мастер не успел подтвердить заявку №${requestId} на ${when}. Выберите другое время — мы постараемся ответить быстрее.`,
    });
  }
}
