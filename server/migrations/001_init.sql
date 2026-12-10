-- ─────────────────────────────────────────────────────────────
-- Схема базы: заявки, записи, расписание, клиенты, переписка.
-- Защита от двойной записи — уникальный индекс appointments_active_slot:
-- на одно время может быть только одна активная запись (бронь или подтверждённая).
-- ─────────────────────────────────────────────────────────────

-- Настройки, которые владелец меняет через бота (по умолчанию — из brand/schedule.ts)
create table settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

-- Рабочие часы по дням недели (0 — воскресенье); минуты от полуночи
create table working_hours (
  weekday   smallint primary key check (weekday between 0 and 6),
  is_open   boolean  not null,
  open_min  smallint check (open_min between 0 and 1440),
  close_min smallint check (close_min between 0 and 1440)
);

-- Особые дни: выходной или другие часы на конкретную дату
create table day_overrides (
  day       date primary key,
  is_open   boolean not null,
  open_min  smallint,
  close_min smallint,
  note      text
);

create table clients (
  id          bigserial primary key,
  name        text not null,
  phone       text not null unique,          -- только цифры: 79001234567
  tg_user_id  bigint,                        -- Telegram клиента, если привязан
  tg_username text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index clients_tg on clients (tg_user_id);

-- Пользователи обоих ботов и их текущий шаг диалога
create table telegram_users (
  bot           text   not null check (bot in ('client', 'owner')),
  tg_id         bigint not null,
  username      text,
  first_name    text,
  last_name     text,
  client_id     bigint references clients (id),
  state         jsonb,
  start_payload text,                        -- откуда пришёл: site, card и т.п.
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  primary key (bot, tg_id)
);

-- Кто может управлять: владелец и администраторы (кроме тех, что заданы в OWNER_IDS)
create table admins (
  tg_id      bigint primary key,
  role       text not null default 'admin' check (role in ('owner', 'admin', 'demo')),
  added_at   timestamptz not null default now(),
  expires_at timestamptz                      -- для демо-доступа
);

create table requests (
  id             bigserial primary key,       -- он же номер заявки
  client_id      bigint not null references clients (id),
  source         text not null check (source in ('site', 'telegram')),
  status         text not null default 'NEW'
                 check (status in ('NEW', 'PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED', 'COMPLETED')),
  service_id     text not null,
  part_id        text,
  car            text not null,               -- как ввёл клиент на сайте или «Марка Модель, год»
  car_make       text,
  car_model      text,
  car_year       smallint,
  description    text,
  slot_date      date not null,               -- желаемые дата и время
  slot_time      time not null,
  proposed_date  date,                        -- если мастер предложил другое время
  proposed_time  time,
  reject_reason  text,
  cancel_reason  text,
  link_token     text unique,                 -- привязка заявки с сайта к Telegram клиента
  ip             text,
  reminded_at    timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  decided_at     timestamptz
);
alter sequence requests_id_seq restart with 1001;
create index requests_status on requests (status);
create index requests_client on requests (client_id);

-- Занятые окна: бронь по заявке, подтверждённая запись или ручная блокировка мастером
create table appointments (
  id         bigserial primary key,
  request_id bigint references requests (id),
  kind       text not null check (kind in ('booking', 'manual')),
  slot_date  date not null,
  slot_time  time not null,
  duration_min smallint not null default 60 check (duration_min between 5 and 600),
  status     text not null check (status in ('HOLD', 'CONFIRMED', 'CANCELLED', 'COMPLETED')),
  hold_until timestamptz,
  note       text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index appointments_active_slot
  on appointments (slot_date, slot_time) where status in ('HOLD', 'CONFIRMED');
create index appointments_request on appointments (request_id);
create index appointments_date on appointments (slot_date);

-- Фото повреждений. bytes — до доставки владельцу, потом остаётся только file_id Telegram
create table request_photos (
  id               bigserial primary key,
  request_id       bigint not null references requests (id) on delete cascade,
  source           text not null check (source in ('site', 'telegram')),
  mime             text not null,
  bytes            bytea,
  client_file_id   text,                      -- file_id в клиентском боте
  owner_file_id    text,                      -- file_id в боте владельца
  created_at       timestamptz not null default now()
);
create index request_photos_request on request_photos (request_id);

-- Переписка клиента с мастером через ботов
create table messages (
  id               bigserial primary key,
  client_tg_id     bigint not null,
  request_id       bigint references requests (id),
  direction        text not null check (direction in ('in', 'out')),
  kind             text not null default 'text' check (kind in ('text', 'question', 'callback')),
  body             text,
  photo_file_ids   text[],
  owner_chat_id    bigint,                    -- куда переслано владельцу
  owner_message_id integer,                   -- по нему находим клиента, когда мастер отвечает
  created_at       timestamptz not null default now()
);
create index messages_owner_msg on messages (owner_chat_id, owner_message_id);

-- Копии сообщений клиента у каждого администратора: по ним находим клиента, когда мастер отвечает (reply)
create table owner_copies (
  chat_id       bigint not null,
  message_id    integer not null,
  client_tg_id  bigint not null,
  request_id    bigint references requests (id),
  created_at    timestamptz not null default now(),
  primary key (chat_id, message_id)
);

-- Очередь уведомлений: пишется вместе с заявкой, отправляется с повторами
create table outbox (
  id         bigserial primary key,
  kind       text not null,
  payload    jsonb not null,
  attempts   integer not null default 0,
  next_at    timestamptz not null default now(),
  locked_at  timestamptz,
  sent_at    timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);
create index outbox_due on outbox (next_at) where sent_at is null;

-- Где у каждого администратора лежит карточка заявки — чтобы обновлять её у всех сразу
create table owner_cards (
  request_id bigint  not null references requests (id) on delete cascade,
  chat_id    bigint  not null,
  message_id integer not null,
  created_at timestamptz not null default now(),
  primary key (request_id, chat_id)
);

-- Антиспам: счётчики обращений по ключу (ip, телефон) в окне времени
create table rate_limits (
  key          text not null,
  window_start timestamptz not null,
  hits         integer not null default 0,
  primary key (key, window_start)
);

-- Защита от повторной обработки входящих событий Telegram
create table processed_updates (
  bot        text   not null,
  update_id  bigint not null,
  created_at timestamptz not null default now(),
  primary key (bot, update_id)
);

-- Журнал ошибок и важных событий
create table event_log (
  id         bigserial primary key,
  level      text not null check (level in ('info', 'warn', 'error')),
  source     text not null,
  message    text not null,
  data       jsonb,
  created_at timestamptz not null default now()
);
create index event_log_created on event_log (created_at desc);

-- ─────────────────────────────────────────────────────────────
-- Снять просроченные брони. Без аргументов — все; с датой и временем — только это окно.
-- Заявка уходит в CANCELLED, владельцу и клиенту ставится уведомление в очередь.
-- ─────────────────────────────────────────────────────────────
create or replace function expire_holds(p_date date default null, p_time time default null)
returns integer language plpgsql as $$
declare n integer;
begin
  with exp as (
    update appointments
       set status = 'CANCELLED', updated_at = now(), note = 'бронь истекла'
     where status = 'HOLD' and hold_until < now()
       and (p_date is null or (slot_date = p_date and slot_time = p_time))
    returning request_id
  ), req as (
    update requests
       set status = 'CANCELLED', cancel_reason = 'expired', updated_at = now()
     where id in (select request_id from exp where request_id is not null)
       and status in ('NEW', 'PENDING')
    returning id
  ), ins as (
    insert into outbox (kind, payload)
    select 'request_expired', jsonb_build_object('request_id', id) from req
    returning 1
  )
  select count(*) into n from ins;
  return n;
end $$;

-- Занято ли время пересекающейся активной записью (на случай, если мастер менял длительность окна)
create or replace function slot_busy(p_date date, p_time time, p_duration integer, p_except_request bigint default null)
returns boolean language sql stable as $$
  select exists (
    select 1 from appointments a
     where a.slot_date = p_date
       and (a.status = 'CONFIRMED' or (a.status = 'HOLD' and a.hold_until > now()))
       and (p_except_request is null or a.request_id is distinct from p_except_request)
       and a.slot_time < p_time + make_interval(mins => p_duration)
       and p_time < a.slot_time + make_interval(mins => a.duration_min)
  ) or exists (select 1 from day_overrides where day = p_date and not is_open)
$$;

-- ─────────────────────────────────────────────────────────────
-- Создать заявку и забронировать окно одной операцией.
-- Если окно занято или день закрыт — исключение slot_taken, ничего не сохраняется.
-- ─────────────────────────────────────────────────────────────
create or replace function create_booking(
  p_source text, p_name text, p_phone text, p_tg_id bigint, p_tg_username text,
  p_service text, p_part text, p_car text, p_car_make text, p_car_model text, p_car_year smallint,
  p_description text, p_date date, p_time time, p_hold_until timestamptz,
  p_link_token text, p_ip text, p_duration integer
) returns bigint language plpgsql as $$
declare v_client bigint; v_req bigint;
begin
  perform expire_holds(p_date, p_time);

  if slot_busy(p_date, p_time, p_duration) then
    raise exception 'slot_taken';
  end if;

  insert into clients (name, phone, tg_user_id, tg_username)
  values (p_name, p_phone, p_tg_id, p_tg_username)
  on conflict (phone) do update
     set name = excluded.name,
         tg_user_id = coalesce(excluded.tg_user_id, clients.tg_user_id),
         tg_username = coalesce(excluded.tg_username, clients.tg_username),
         updated_at = now()
  returning id into v_client;

  insert into requests (client_id, source, service_id, part_id, car, car_make, car_model, car_year,
                        description, slot_date, slot_time, link_token, ip)
  values (v_client, p_source, p_service, p_part, p_car, p_car_make, p_car_model, p_car_year,
          p_description, p_date, p_time, p_link_token, p_ip)
  returning id into v_req;

  begin
    insert into appointments (request_id, kind, slot_date, slot_time, duration_min, status, hold_until)
    values (v_req, 'booking', p_date, p_time, p_duration, 'HOLD', p_hold_until);
  exception when unique_violation then
    raise exception 'slot_taken';
  end;

  -- Уведомление владельцу ставится в очередь вместе с заявкой — потерять её нельзя.
  -- Отложено на минуту: за это время сервер успевает сохранить фото и отправляет сам;
  -- если сервер упадёт, уведомление отправит плановая задача.
  insert into outbox (kind, payload, next_at)
  values ('owner_new_request', jsonb_build_object('request_id', v_req), now() + interval '1 minute');

  return v_req;
end $$;

-- ─────────────────────────────────────────────────────────────
-- Действия мастера с заявкой. Каждое — одна атомарная операция:
-- статус меняется только из допустимого, повторное нажатие кнопки ничего не ломает.
-- Возвращают код результата: ok, already, bad_status, slot_taken, not_found.
-- Клиенту ставится уведомление в очередь (client_status), если у него привязан Telegram.
-- ─────────────────────────────────────────────────────────────

create or replace function confirm_request(p_id bigint, p_duration integer)
returns text language plpgsql as $$
declare r requests; v_date date; v_time time; v_appt bigint;
begin
  select * into r from requests where id = p_id for update;
  if not found then return 'not_found'; end if;
  if r.status = 'CONFIRMED' then return 'already'; end if;
  if not (r.status in ('NEW', 'PENDING') or (r.status = 'CANCELLED' and r.cancel_reason = 'expired')) then
    return 'bad_status';
  end if;
  v_date := case when r.status = 'PENDING' then r.proposed_date else r.slot_date end;
  v_time := case when r.status = 'PENDING' then r.proposed_time else r.slot_time end;

  select id into v_appt from appointments
   where request_id = p_id and status = 'HOLD' and slot_date = v_date and slot_time = v_time
   order by id desc limit 1 for update;
  if found then
    update appointments set status = 'CONFIRMED', hold_until = null, updated_at = now() where id = v_appt;
  else
    if slot_busy(v_date, v_time, p_duration, p_id) then return 'slot_taken'; end if;
    update appointments set status = 'CANCELLED', updated_at = now() where request_id = p_id and status = 'HOLD';
    begin
      insert into appointments (request_id, kind, slot_date, slot_time, duration_min, status)
      values (p_id, 'booking', v_date, v_time, p_duration, 'CONFIRMED');
    exception when unique_violation then return 'slot_taken';
    end;
  end if;

  update requests set status = 'CONFIRMED', slot_date = v_date, slot_time = v_time,
         proposed_date = null, proposed_time = null, cancel_reason = null,
         decided_at = now(), updated_at = now()
   where id = p_id;
  insert into outbox (kind, payload) values ('client_status', jsonb_build_object('request_id', p_id, 'event', 'confirmed'));
  return 'ok';
end $$;

create or replace function reject_request(p_id bigint, p_reason text)
returns text language plpgsql as $$
declare r requests;
begin
  select * into r from requests where id = p_id for update;
  if not found then return 'not_found'; end if;
  if r.status = 'REJECTED' then return 'already'; end if;
  if r.status not in ('NEW', 'PENDING') then return 'bad_status'; end if;
  update appointments set status = 'CANCELLED', updated_at = now() where request_id = p_id and status = 'HOLD';
  update requests set status = 'REJECTED', reject_reason = p_reason, decided_at = now(), updated_at = now() where id = p_id;
  insert into outbox (kind, payload) values ('client_status', jsonb_build_object('request_id', p_id, 'event', 'rejected'));
  return 'ok';
end $$;

-- Предложить другое время (заявка ждёт ответа клиента) — новое окно сразу бронируется
create or replace function propose_time(p_id bigint, p_date date, p_time time, p_duration integer, p_hold_until timestamptz)
returns text language plpgsql as $$
declare r requests;
begin
  select * into r from requests where id = p_id for update;
  if not found then return 'not_found'; end if;
  if not (r.status in ('NEW', 'PENDING') or (r.status = 'CANCELLED' and r.cancel_reason = 'expired')) then
    return 'bad_status';
  end if;
  if slot_busy(p_date, p_time, p_duration, p_id) then return 'slot_taken'; end if;
  update appointments set status = 'CANCELLED', updated_at = now() where request_id = p_id and status = 'HOLD';
  begin
    insert into appointments (request_id, kind, slot_date, slot_time, duration_min, status, hold_until)
    values (p_id, 'booking', p_date, p_time, p_duration, 'HOLD', p_hold_until);
  exception when unique_violation then return 'slot_taken';
  end;
  update requests set status = 'PENDING', proposed_date = p_date, proposed_time = p_time,
         cancel_reason = null, updated_at = now()
   where id = p_id;
  insert into outbox (kind, payload) values ('client_status', jsonb_build_object('request_id', p_id, 'event', 'proposed'));
  return 'ok';
end $$;

-- Перенести подтверждённую запись на другое время
create or replace function reschedule_request(p_id bigint, p_date date, p_time time, p_duration integer)
returns text language plpgsql as $$
declare r requests;
begin
  select * into r from requests where id = p_id for update;
  if not found then return 'not_found'; end if;
  if r.status <> 'CONFIRMED' then return 'bad_status'; end if;
  if r.slot_date = p_date and r.slot_time = p_time then return 'already'; end if;
  if slot_busy(p_date, p_time, p_duration, p_id) then return 'slot_taken'; end if;
  update appointments set status = 'CANCELLED', updated_at = now() where request_id = p_id and status = 'CONFIRMED';
  begin
    insert into appointments (request_id, kind, slot_date, slot_time, duration_min, status)
    values (p_id, 'booking', p_date, p_time, p_duration, 'CONFIRMED');
  exception when unique_violation then return 'slot_taken';
  end;
  update requests set slot_date = p_date, slot_time = p_time, reminded_at = null, updated_at = now() where id = p_id;
  insert into outbox (kind, payload) values ('client_status', jsonb_build_object('request_id', p_id, 'event', 'moved'));
  return 'ok';
end $$;

-- Отменить заявку или запись (мастером или клиентом)
create or replace function cancel_request(p_id bigint, p_reason text, p_notify_client boolean default true)
returns text language plpgsql as $$
declare r requests;
begin
  select * into r from requests where id = p_id for update;
  if not found then return 'not_found'; end if;
  if r.status = 'CANCELLED' then return 'already'; end if;
  if r.status not in ('NEW', 'PENDING', 'CONFIRMED') then return 'bad_status'; end if;
  update appointments set status = 'CANCELLED', updated_at = now()
   where request_id = p_id and status in ('HOLD', 'CONFIRMED');
  update requests set status = 'CANCELLED', cancel_reason = p_reason, updated_at = now() where id = p_id;
  if p_notify_client then
    insert into outbox (kind, payload) values ('client_status', jsonb_build_object('request_id', p_id, 'event', 'cancelled'));
  end if;
  return 'ok';
end $$;

create or replace function complete_request(p_id bigint)
returns text language plpgsql as $$
declare r requests;
begin
  select * into r from requests where id = p_id for update;
  if not found then return 'not_found'; end if;
  if r.status = 'COMPLETED' then return 'already'; end if;
  if r.status <> 'CONFIRMED' then return 'bad_status'; end if;
  update appointments set status = 'COMPLETED', updated_at = now() where request_id = p_id and status = 'CONFIRMED';
  update requests set status = 'COMPLETED', updated_at = now() where id = p_id;
  return 'ok';
end $$;

-- Ручная блокировка окна мастером и её снятие
create or replace function block_slot(p_date date, p_time time, p_duration integer, p_note text)
returns text language plpgsql as $$
begin
  perform expire_holds(p_date, p_time);
  if slot_busy(p_date, p_time, p_duration) then return 'slot_taken'; end if;
  begin
    insert into appointments (kind, slot_date, slot_time, duration_min, status, note)
    values ('manual', p_date, p_time, p_duration, 'CONFIRMED', p_note);
  exception when unique_violation then return 'slot_taken';
  end;
  return 'ok';
end $$;

create or replace function unblock_slot(p_date date, p_time time)
returns text language plpgsql as $$
declare n integer;
begin
  update appointments set status = 'CANCELLED', updated_at = now()
   where kind = 'manual' and slot_date = p_date and slot_time = p_time and status = 'CONFIRMED';
  get diagnostics n = row_count;
  return case when n > 0 then 'ok' else 'already' end;
end $$;

-- Сделать день выходным (если на нём нет активных записей) или снова рабочим
create or replace function set_day_open(p_date date, p_open boolean, p_open_min integer, p_close_min integer)
returns text language plpgsql as $$
begin
  if not p_open and exists (
    select 1 from appointments where slot_date = p_date and kind = 'booking'
       and (status = 'CONFIRMED' or (status = 'HOLD' and hold_until > now()))) then
    return 'has_bookings';
  end if;
  insert into day_overrides (day, is_open, open_min, close_min) values (p_date, p_open, p_open_min, p_close_min)
  on conflict (day) do update set is_open = excluded.is_open, open_min = excluded.open_min, close_min = excluded.close_min;
  return 'ok';
end $$;
