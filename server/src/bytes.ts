/** Байты ↔ base64. Используем встроенные быстрые методы, если они есть. */
type WithB64 = Uint8Array & { toBase64?: () => string };
type B64Ctor = typeof Uint8Array & { fromBase64?: (s: string) => Uint8Array };

export function toBase64(u: Uint8Array): string {
  const native = (u as WithB64).toBase64;
  if (native) return native.call(u);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(s: string): Uint8Array {
  const native = (Uint8Array as B64Ctor).fromBase64;
  if (native) return native(s);
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
