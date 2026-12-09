/**
 * Прайс-лист. ДЕМО: примерные цены.
 * Когда придёт реальный прайс — названия и цены переносятся сюда один в один.
 * price: число — «от N ₽»; exact: true — фиксированная цена без «от».
 */
export type PriceItem = { name: string; price: number; exact?: boolean; unit?: string };
export type PriceGroup = { id: string; code: string; title: string; items: PriceItem[] };

export const priceNote =
  'Цены указаны ориентировочно. Окончательная стоимость определяется после осмотра автомобиля и согласовывается до начала работ.';

export const priceGroups: PriceGroup[] = [
  {
    id: 'body',
    code: 'BR',
    title: 'Кузовные работы',
    items: [
      { name: 'Ремонт вмятины без покраски', price: 2500 },
      { name: 'Рихтовка элемента', price: 3500 },
      { name: 'Замена крыла', price: 4000 },
      { name: 'Замена двери', price: 4500 },
      { name: 'Ремонт порога', price: 6000 },
      { name: 'Вытяжка на стапеле', price: 9000 },
    ],
  },
  {
    id: 'paint',
    code: 'PT',
    title: 'Покраска',
    items: [
      { name: 'Окраска бампера', price: 9000 },
      { name: 'Окраска крыла', price: 8000 },
      { name: 'Окраска двери', price: 9500 },
      { name: 'Окраска капота', price: 11000 },
      { name: 'Локальный ремонт ЛКП', price: 4500 },
      { name: 'Полная окраска кузова', price: 120000 },
      { name: 'Подбор цвета', price: 1500, exact: true },
    ],
  },
  {
    id: 'weld',
    code: 'WD',
    title: 'Сварочные работы',
    items: [
      { name: 'Полуавтомат, ремонтная вставка', price: 2500 },
      { name: 'Аргонная сварка, шов', price: 2000 },
      { name: 'Сварка алюминия', price: 2500 },
      { name: 'Замена порога (одна сторона)', price: 8000 },
      { name: 'Ремонт арки', price: 6500 },
      { name: 'Изготовление кронштейна', price: 1800 },
    ],
  },
  {
    id: 'glass',
    code: 'GL',
    title: 'Стёкла',
    items: [
      { name: 'Замена лобового стекла', price: 4500, unit: 'без стоимости стекла' },
      { name: 'Замена бокового стекла', price: 3000 },
      { name: 'Замена заднего стекла', price: 4000 },
      { name: 'Перенос датчика дождя / камеры', price: 1000, exact: true },
    ],
  },
  {
    id: 'kit',
    code: 'KT',
    title: 'Обвес и оборудование',
    items: [
      { name: 'Установка бампера / накладки', price: 6000 },
      { name: 'Установка спойлера', price: 4000 },
      { name: 'Расширители арок, комплект', price: 12000 },
      { name: 'Парктроник', price: 5000 },
      { name: 'Камера заднего вида', price: 3500 },
      { name: 'Дополнительный свет', price: 3000 },
    ],
  },
];
