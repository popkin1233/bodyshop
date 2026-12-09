/**
 * Vercel Function: приём заявки → уведомление владельцу в Telegram.
 *
 * Секреты — только в переменных окружения Vercel (TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID),
 * во фронтенд они не попадают.
 *
 * ВАЖНО: эта функция пока не хранит расписание. Перед включением VITE_BOOKING_MODE=api
 * нужно подключить БД (Vercel Postgres / Supabase) и:
 *   CREATE TABLE bookings (
 *     id text PRIMARY KEY, slot_date date NOT NULL, slot_time time NOT NULL,
 *     service text NOT NULL, part text, name text NOT NULL, phone text NOT NULL,
 *     car text NOT NULL, comment text, created_at timestamptz DEFAULT now(),
 *     UNIQUE (slot_date, slot_time)          -- защита от двойной записи
 *   );
 * Вставка: INSERT ... ON CONFLICT (slot_date, slot_time) DO NOTHING RETURNING id;
 * пустой результат → ответ 409 (окно уже занято). Плюс эндпоинт /api/slots.
 */

type Body = {
  serviceId?: string; partId?: string; date?: string; time?: string;
  name?: string; phone?: string; car?: string; comment?: string;
};

const json = (status: number, data: unknown) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

const clean = (s: unknown, max: number) => (typeof s === 'string' ? s.trim().slice(0, max) : '');
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

export async function POST(request: Request) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return json(503, { error: 'not_configured' });

  let b: Body;
  try {
    b = await request.json();
  } catch {
    return json(400, { error: 'bad_json' });
  }

  const data = {
    date: clean(b.date, 10),
    time: clean(b.time, 5),
    service: clean(b.serviceId, 40),
    part: clean(b.partId, 40),
    name: clean(b.name, 80),
    phone: clean(b.phone, 24).replace(/\D/g, ''),
    car: clean(b.car, 80),
    comment: clean(b.comment, 1000),
  };
  const valid =
    /^\d{4}-\d{2}-\d{2}$/.test(data.date) &&
    /^\d{2}:\d{2}$/.test(data.time) &&
    data.name.length >= 2 &&
    /^7[2-9]\d{9}$/.test(data.phone) &&
    data.car.length >= 2;
  if (!valid) return json(422, { error: 'validation' });

  // TODO(БД): здесь атомарная вставка с UNIQUE (slot_date, slot_time) → 409 при конфликте.
  const id = `BK-${Date.now().toString(36).toUpperCase()}`;

  const text = [
    `<b>Новая заявка ${id}</b>`,
    `📅 ${data.date} ${data.time}`,
    `🔧 ${esc(data.service)}${data.part ? ` · ${esc(data.part)}` : ''}`,
    `👤 ${esc(data.name)}`,
    `📞 +${data.phone}`,
    `🚗 ${esc(data.car)}`,
    data.comment ? `💬 ${esc(data.comment)}` : '',
  ].filter(Boolean).join('\n');

  const tg = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML' }),
  });
  if (!tg.ok) return json(502, { error: 'notify_failed' });

  return json(201, { id });
}
