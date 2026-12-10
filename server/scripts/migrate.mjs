/**
 * Создать/обновить таблицы в базе и заполнить настройки из brand/schedule.ts.
 * Запуск: npm run db:migrate — скрипт попросит вставить строку подключения из Neon
 * (её не видно при вводе и она нигде не сохраняется).
 * Повторный запуск безопасен: уже применённые шаги пропускаются, настройки владельца не затираются.
 */
import { Pool, neonConfig } from '@neondatabase/serverless';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';

const here = dirname(fileURLToPath(import.meta.url));
const { schedule } = await import(join(here, '../../brand/schedule.ts'));

async function askHidden(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  rl._writeToOutput = (s) => { if (s.includes(question)) process.stdout.write(s); };
  const answer = await new Promise((res) => rl.question(question, res));
  rl.close();
  process.stdout.write('\n');
  return answer.trim();
}

let url = process.env.DATABASE_URL;
if (!url) url = await askHidden('Вставьте строку подключения из Neon (postgresql://…) и нажмите Enter: ');
if (!/^postgres(ql)?:\/\//.test(url)) {
  console.error('Это не похоже на строку подключения. Она должна начинаться с postgresql://');
  process.exit(1);
}

neonConfig.webSocketConstructor = WebSocket;
const pool = new Pool({ connectionString: url });

try {
  await pool.query('create table if not exists schema_migrations (version text primary key, applied_at timestamptz not null default now())');
  const done = new Set((await pool.query('select version from schema_migrations')).rows.map((r) => r.version));
  const files = readdirSync(join(here, '../migrations')).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    if (done.has(f)) {
      console.log(`✓ ${f} — уже применена`);
      continue;
    }
    const sql = readFileSync(join(here, '../migrations', f), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query(sql);
      await client.query('insert into schema_migrations (version) values ($1)', [f]);
      await client.query('commit');
      console.log(`✓ ${f} — применена`);
    } catch (e) {
      await client.query('rollback');
      throw e;
    } finally {
      client.release();
    }
  }

  // Настройки по умолчанию из бренда — только если их ещё нет
  const defaults = {
    timezone: schedule.timezone,
    slotMinutes: schedule.slotMinutes,
    leadMinutes: schedule.leadMinutes,
    daysAhead: schedule.daysAhead,
    holdWorkingHours: schedule.holdWorkingHours,
    reminderTime: schedule.reminderTime,
  };
  for (const [k, v] of Object.entries(defaults)) {
    await pool.query('insert into settings (key, value) values ($1, $2) on conflict (key) do nothing', [k, JSON.stringify(v)]);
  }
  for (let d = 0; d < 7; d++) {
    const h = schedule.hours[d];
    await pool.query(
      'insert into working_hours (weekday, is_open, open_min, close_min) values ($1, $2, $3, $4) on conflict (weekday) do nothing',
      [d, !!h, h ? h.from * 60 : null, h ? h.to * 60 : null],
    );
  }
  console.log('✓ Настройки расписания на месте');
  console.log('\nГотово: база настроена.');
} catch (e) {
  console.error('\nОшибка:', e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
