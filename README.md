# Кузовной цех — демо-сайт кузовной мастерской

Одностраничный сайт: React 19 + TypeScript + Vite + Tailwind 4 + Motion + Lenis.
Тёмная «инженерная» концепция (коды деталей, размерные линии), акцент красный + золото.

## Запуск

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # сборка в dist/
npm run preview    # проверить сборку локально
```

## Где менять контент (компоненты трогать не нужно)

| Что | Файл |
|---|---|
| Название, телефон, мессенджеры, адрес, карта, режим работы, меню, SEO | `src/content/site.ts` |
| Пометки «демо» на сайте | `site.demo` в `src/content/site.ts` (`false` — убрать) |
| Услуги (каталог операций) | `src/content/services.ts` |
| Прайс-лист | `src/content/prices.ts` |
| «Паспорт мастерской» и цифры первого экрана | `src/content/advantages.ts` |
| Детали на схеме авто, работы и цены по ним | `src/content/parts.ts` |
| Портфолио и пары «до/после» | `src/content/portfolio.ts` |
| Расписание (часы, шаг, дни вперёд) | `src/content/schedule.ts` |
| Подписи к фото | `src/content/media.ts` |
| JSON-LD для поисковиков | `index.html` |
| Политика конфиденциальности | `public/privacy.html` |

### Фотографии

Сейчас — стоковые кадры Pexels (свободная лицензия), на сайте помечены как демо.
Чтобы поставить фото мастерской:

1. Положить файл в `photos-src/<ключ>.jpg` (ключи — в `src/content/media.ts`, например `crash-fiesta.jpg`).
2. `npm run photos -- --local` — скрипт сделает AVIF/WebP трёх размеров в едином цветовом грейде.
3. Для «до/после» — фото одной машины с одного ракурса.

## Онлайн-запись

- `src/lib/booking/` — слой данных. Компонент записи работает с интерфейсом `BookingAdapter`.
- **demo** (по умолчанию): тестовое расписание в браузере, заявка никуда не уходит — так и написано на сайте.
- **api** (`VITE_BOOKING_MODE=api`): расписание и заявки через сервер.
  - `api/bookings.ts` — Vercel Function, отправляет заявку владельцу в Telegram. Токен бота — только в переменных окружения Vercel.
  - Перед включением нужна БД (Vercel Postgres / Supabase) с `UNIQUE (slot_date, slot_time)` и эндпоинт `/api/slots` — схема в комментарии `api/bookings.ts`. Уникальный индекс + вставка `ON CONFLICT DO NOTHING` гарантируют, что два клиента не займут одно окно; клиент уже обрабатывает ответ 409.

## Деплой на Vercel

1. Создать репозиторий на GitHub и запушить папку проекта.
2. vercel.com → Add New → Project → импортировать репозиторий. Framework определится как Vite, ничего менять не нужно.
3. Deploy. Ссылка вида `bodyshop-xxx.vercel.app` готова.
4. (Позже) Settings → Environment Variables: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `VITE_BOOKING_MODE=api`.

Карта — виджет Яндекс Карт. Если Яндекс недоступен из сети посетителя, вместо карты показывается адрес и ссылка «Открыть в Яндекс Картах».
