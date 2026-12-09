/**
 * Элементы кузова для интерактивной схемы.
 * ДЕМО: работы и цены «от» — примерные. Геометрия деталей — src/components/car/geometry.ts.
 */
export type PartKind = 'metal' | 'bumper' | 'glass' | 'roof' | 'sill';

export type PartWork = { name: string; price: number };

export const kindWorks: Record<PartKind, PartWork[]> = {
  metal: [
    { name: 'Удаление вмятины без покраски', price: 2500 },
    { name: 'Рихтовка и окраска', price: 9000 },
    { name: 'Замена элемента с окраской', price: 14000 },
    { name: 'Локальный ремонт сколов и царапин', price: 4500 },
  ],
  bumper: [
    { name: 'Пайка трещин пластика', price: 3000 },
    { name: 'Ремонт и окраска', price: 9000 },
    { name: 'Замена бампера с окраской', price: 13000 },
    { name: 'Восстановление креплений', price: 1500 },
  ],
  glass: [
    { name: 'Ремонт скола', price: 1500 },
    { name: 'Замена стекла', price: 4500 },
    { name: 'Перенос датчиков и камер', price: 1000 },
  ],
  roof: [
    { name: 'Удаление вмятин (в т.ч. после града)', price: 4000 },
    { name: 'Рихтовка и окраска крыши', price: 12000 },
    { name: 'Замена панели крыши', price: 35000 },
  ],
  sill: [
    { name: 'Локальный ремонт порога', price: 4000 },
    { name: 'Замена порога со сваркой', price: 8000 },
    { name: 'Антикоррозийная обработка', price: 2500 },
  ],
};

export type Part = { id: string; code: string; title: string; kind: PartKind; note?: string };

export const parts: Part[] = [
  { id: 'bumper-front', code: 'FB-01', title: 'Передний бампер', kind: 'bumper' },
  { id: 'hood', code: 'HD-02', title: 'Капот', kind: 'metal' },
  { id: 'fender-fl', code: 'FL-03', title: 'Переднее левое крыло', kind: 'metal' },
  { id: 'fender-fr', code: 'FR-04', title: 'Переднее правое крыло', kind: 'metal' },
  { id: 'door-fl', code: 'DL-05', title: 'Передняя левая дверь', kind: 'metal' },
  { id: 'door-fr', code: 'DR-06', title: 'Передняя правая дверь', kind: 'metal' },
  { id: 'door-rl', code: 'DL-07', title: 'Задняя левая дверь', kind: 'metal' },
  { id: 'door-rr', code: 'DR-08', title: 'Задняя правая дверь', kind: 'metal' },
  { id: 'quarter-rl', code: 'QL-09', title: 'Заднее левое крыло', kind: 'metal', note: 'Несъёмный элемент: замена — только со сваркой.' },
  { id: 'quarter-rr', code: 'QR-10', title: 'Заднее правое крыло', kind: 'metal', note: 'Несъёмный элемент: замена — только со сваркой.' },
  { id: 'sill-l', code: 'SL-11', title: 'Левый порог', kind: 'sill' },
  { id: 'sill-r', code: 'SR-12', title: 'Правый порог', kind: 'sill' },
  { id: 'roof', code: 'RF-13', title: 'Крыша', kind: 'roof' },
  { id: 'trunk', code: 'TL-14', title: 'Крышка багажника', kind: 'metal' },
  { id: 'bumper-rear', code: 'RB-15', title: 'Задний бампер', kind: 'bumper' },
  { id: 'windshield', code: 'WS-16', title: 'Лобовое стекло', kind: 'glass' },
  { id: 'rear-glass', code: 'RG-17', title: 'Заднее стекло', kind: 'glass' },
  { id: 'glass-l', code: 'GL-18', title: 'Боковые стёкла слева', kind: 'glass' },
  { id: 'glass-r', code: 'GR-19', title: 'Боковые стёкла справа', kind: 'glass' },
];

export const partById = Object.fromEntries(parts.map((p) => [p.id, p])) as Record<string, Part>;
