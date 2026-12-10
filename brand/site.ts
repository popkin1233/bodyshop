import { schedule } from './schedule.ts';

/** Часы работы для сайта — считаются из расписания (brand/schedule.ts), чтобы не расходились с записью */
function hoursFromSchedule() {
  const names = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  const full: Record<string, string> = { Сб: 'Суббота', Вс: 'Воскресенье' };
  const pad = (h: number) => `${String(h).padStart(2, '0')}:00`;
  const order = [1, 2, 3, 4, 5, 6, 0];
  const groups: { from: number; to: number; key: string }[] = [];
  for (const d of order) {
    const h = schedule.hours[d];
    const key = h ? `${pad(h.from)} — ${pad(h.to)}` : 'выходной';
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.to = d;
    else groups.push({ from: d, to: d, key });
  }
  return groups.map((g) => ({
    days: g.from === g.to ? (full[names[g.from]] ?? names[g.from]) : `${names[g.from]} — ${names[g.to]}`,
    time: g.key,
  }));
}

/** Username клиентского Telegram-бота без @. Пусто — кнопки «через Telegram» на сайте скрыты. */
const clientBot = 'kuzovnoy_tseh_demo_bot';

/** Ссылка на клиентского бота; from — откуда пришёл человек (видно в статистике бота) */
export const telegramBotLink = (from: string) => (clientBot ? `https://t.me/${clientBot}?start=${from}` : null);

/**
 * Бренд, контакты и навигация.
 * ДЕМО: всё ниже — временные значения. Для реального клиента меняется только этот файл.
 */
export const site = {
  /** Временный нейтральный бренд — заменяется названием мастерской */
  brand: {
    name: 'Кузовной цех',
    tagline: 'Кузовной ремонт и покраска',
    mark: 'КЦ',
  },
  /** true — на сайте видны пометки «демо» у цифр, цен и фото */
  demo: true,
  city: 'Москва',
  /** Адрес сайта — для ссылок из ботов (политика конфиденциальности, «открыть сайт») */
  url: 'https://popkin1233.github.io/bodyshop/',
  contacts: {
    phone: '+7 900 000-00-00',
    phoneHref: 'tel:+79000000000',
    telegram: telegramBotLink('contacts') ?? 'https://t.me/',
    telegramLabel: clientBot ? `@${clientBot}` : '@ваш_сервис',
    whatsapp: 'https://wa.me/79000000000',
    email: 'hello@example.ru',
    address: 'Москва, Промышленная улица',
    addressNote: 'Въезд со стороны шлагбаума, бокс 3',
    /** Центр карты: долгота, широта */
    map: { lon: 37.6176, lat: 55.7558, zoom: 12 },
    /** Не редактировать: берётся из brand/schedule.ts */
    hours: hoursFromSchedule(),
  },
  socials: [
    { label: 'Telegram', href: telegramBotLink('footer') ?? 'https://t.me/' },
    { label: 'ВКонтакте', href: 'https://vk.com/' },
    { label: 'WhatsApp', href: 'https://wa.me/79000000000' },
  ],
  nav: [
    { id: 'services', label: 'Услуги' },
    { id: 'car', label: 'Схема' },
    { id: 'works', label: 'Наши работы' },
    { id: 'prices', label: 'Цены' },
    { id: 'booking', label: 'Запись' },
    { id: 'contacts', label: 'Контакты' },
  ],
  seo: {
    title: 'Кузовной ремонт, сварка и покраска автомобилей — Кузовной цех',
    description:
      'Кузовной ремонт после ДТП, аргонная сварка и сварка алюминия, покраска, замена стёкол и установка обвеса. Онлайн-запись на осмотр.',
    /** Заголовок и текст карточки при отправке ссылки в мессенджер */
    shareTitle: 'Кузовной ремонт, сварка и покраска автомобилей',
    shareDescription: 'Ремонт, после которого не видно ремонта. Онлайн-запись на осмотр и расчёт стоимости.',
    /** Цвет панели браузера на телефоне — как фон сайта (brand/theme.css, --color-bg) */
    themeColor: '#0c0c0d',
    /** Тип организации для поисковиков (schema.org) */
    schemaType: 'AutoBodyShop',
    streetAddress: 'Промышленная улица',
  },
} as const;

export type Site = typeof site;
