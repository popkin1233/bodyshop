const nf = new Intl.NumberFormat('ru-RU');

export const rub = (n: number) => `${nf.format(n)} ₽`;
export const fromRub = (n: number) => `от ${rub(n)}`;

export function plural(n: number, forms: [string, string, string]) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b > 1 && b < 5) return forms[1];
  if (b === 1) return forms[0];
  return forms[2];
}
