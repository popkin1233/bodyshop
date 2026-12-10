import type { PhotoKey } from './media.ts';

/**
 * Портфолио. ДЕМО: стоковые фото, не работы мастерской.
 * Пары «до/после» в демо — разные автомобили одной модели, только для показа интерфейса.
 * Для реального клиента: подставить фото одной машины «до» и «после».
 */
export type WorkCategory = 'before-after' | 'body' | 'weld' | 'paint' | 'crash';

export const workCategories: { id: WorkCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'before-after', label: 'До / После' },
  { id: 'body', label: 'Кузовной ремонт' },
  { id: 'weld', label: 'Сварка' },
  { id: 'paint', label: 'Покраска' },
  { id: 'crash', label: 'После ДТП' },
];

export type Work =
  | { id: string; kind: 'compare'; category: WorkCategory[]; title: string; car: string; before: PhotoKey; after: PhotoKey; tasks: string }
  | { id: string; kind: 'photo'; category: WorkCategory[]; title: string; car: string; photo: PhotoKey; tasks: string };

export const works: Work[] = [
  {
    id: 'w1', kind: 'compare', category: ['before-after', 'crash'],
    title: 'Передняя часть после наезда', car: 'Ford Fiesta',
    before: 'crash-fiesta', after: 'clean-fiesta',
    tasks: 'Бампер, решётка, фара, правка усилителя, окраска',
  },
  {
    id: 'w2', kind: 'compare', category: ['before-after', 'crash'],
    title: 'Восстановление после лобового удара', car: 'BMW 3 серии',
    before: 'crash-bmw', after: 'clean-bmw',
    tasks: 'Капот, крыло, бампер, геометрия проёмов',
  },
  { id: 'w3', kind: 'photo', category: ['paint'], title: 'Окраска кузова в камере', car: 'Классический купе', photo: 'paint-booth', tasks: 'Полная окраска, подбор цвета' },
  { id: 'w4', kind: 'photo', category: ['weld'], title: 'Аргонная сварка', car: 'Элементы выпуска', photo: 'weld-argon', tasks: 'Шов по нержавейке' },
  { id: 'w5', kind: 'photo', category: ['body'], title: 'Ремонт заднего бампера', car: 'Седан', photo: 'body-bumper', tasks: 'Пайка пластика, подготовка' },
  { id: 'w6', kind: 'photo', category: ['weld', 'body'], title: 'Замена элементов кузова', car: 'Внедорожник', photo: 'weld-frame', tasks: 'Вварка ремонтных вставок' },
  { id: 'w7', kind: 'photo', category: ['paint'], title: 'Нанесение базы', car: 'Кузовные детали', photo: 'paint-gun', tasks: 'Окраска элементов' },
  { id: 'w8', kind: 'photo', category: ['body', 'crash'], title: 'Кузов на подъёмнике', car: 'Универсал', photo: 'body-shop', tasks: 'Разборка и дефектовка' },
  { id: 'w9', kind: 'photo', category: ['weld'], title: 'Сварка двери', car: 'Седан', photo: 'body-restore', tasks: 'Восстановление каркаса двери' },
];
