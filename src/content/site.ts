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
  contacts: {
    phone: '+7 900 000-00-00',
    phoneHref: 'tel:+79000000000',
    telegram: 'https://t.me/',
    telegramLabel: '@ваш_сервис',
    whatsapp: 'https://wa.me/79000000000',
    email: 'hello@example.ru',
    address: 'Москва, Промышленная улица',
    addressNote: 'Въезд со стороны шлагбаума, бокс 3',
    /** Центр карты: долгота, широта */
    map: { lon: 37.6176, lat: 55.7558, zoom: 12 },
    hours: [
      { days: 'Пн — Пт', time: '09:00 — 20:00' },
      { days: 'Суббота', time: '10:00 — 18:00' },
      { days: 'Воскресенье', time: 'выходной' },
    ],
  },
  socials: [
    { label: 'Telegram', href: 'https://t.me/' },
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
  },
} as const;

export type Site = typeof site;
