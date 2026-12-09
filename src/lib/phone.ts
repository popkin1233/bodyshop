/** Маска российского номера: +7 (900) 000-00-00 */
export function formatPhone(input: string) {
  let d = input.replace(/\D/g, '');
  if (d.startsWith('8')) d = '7' + d.slice(1);
  if (d && !d.startsWith('7')) d = '7' + d;
  d = d.slice(0, 11);
  const p = d.slice(1);
  if (!d) return '';
  let out = '+7';
  if (p.length > 0) out += ` (${p.slice(0, 3)}`;
  if (p.length >= 3) out += ')';
  if (p.length > 3) out += ` ${p.slice(3, 6)}`;
  if (p.length > 6) out += `-${p.slice(6, 8)}`;
  if (p.length > 8) out += `-${p.slice(8, 10)}`;
  return out;
}

export const phoneDigits = (s: string) => s.replace(/\D/g, '');

/** Валиден: 11 цифр, начинается с 7, код оператора/города не с 0 и не с 1 */
export function isValidPhone(s: string) {
  const d = phoneDigits(s);
  return d.length === 11 && d[0] === '7' && /[2-9]/.test(d[1]);
}
