/**
 * Подготовка фото повреждений перед отправкой: уменьшаем до 1600 px по длинной стороне
 * и пересохраняем в JPEG. 10-мегабайтный снимок с телефона превращается в ~300 КБ —
 * заявка уходит быстро даже по мобильному интернету.
 */
export const PHOTO_MAX = 5;
const SIDE = 1600;

export type PreparedPhoto = { blob: Blob; url: string };

export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('format');
  }
  const k = Math.min(1, SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k);
  const h = Math.round(bmp.height * k);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.82));
  if (!blob) throw new Error('format');
  return { blob, url: URL.createObjectURL(blob) };
}
