// Скачивает демо-фото с Pexels и приводит их к единому цветовому грейду.
// Реальные фото владельца: положите в photos-src/<key>.jpg и запустите `npm run photos -- --local`.
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const OUT = 'public/media';
const SRC = 'photos-src';
const local = process.argv.includes('--local');

/** key → Pexels id (демо-материалы, лицензия Pexels, не работы компании) */
const PHOTOS = {
  hero: 9498776, taillight: 6872165, studio: 4157182, garage: 26936248,
  'weld-frame': 10551344, 'weld-argon': 21071597, 'weld-under': 8470886, 'weld-door': 4488652,
  'paint-booth': 17992463, 'paint-gun': 6870314,
  'glass-install': 11950155, 'glass-broken': 2265634,
  'crash-bmw': 6442699, 'crash-fiesta': 11985980,
  'body-shop': 33814735, 'body-bumper': 41358035, 'body-restore': 4489702,
  'equip-diag': 4116193, 'equip-bench': 15489247,
  'kit-wing': 9827715, 'kit-wide': 12565882,
  'clean-fiesta': 12765619, 'clean-bmw': 16551632,
};
const WIDTHS = [640, 1280, 2000];

fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(SRC, { recursive: true });

for (const [key, id] of Object.entries(PHOTOS)) {
  const src = path.join(SRC, `${key}.jpg`);
  if (!local && !fs.existsSync(src)) {
    const res = await fetch(`https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=2400`);
    if (!res.ok) { console.error('fail', key, res.status); continue; }
    fs.writeFileSync(src, Buffer.from(await res.arrayBuffer()));
  }
  if (!fs.existsSync(src)) continue;
  const meta = await sharp(src).metadata();
  for (const w of WIDTHS) {
    if (meta.width && w > meta.width && w !== WIDTHS[0]) continue;
    // Единый грейд: приглушённая насыщенность, тёплые тени, чуть плотнее контраст
    const base = sharp(src).resize({ width: w, withoutEnlargement: true })
      .modulate({ saturation: 0.78, brightness: 0.96 })
      .linear(1.06, -6)
      .recomb([[1.03, 0.02, 0], [0.01, 1.0, 0], [0, 0.01, 0.94]]);
    await base.clone().avif({ quality: 52 }).toFile(path.join(OUT, `${key}-${w}.avif`));
    await base.clone().webp({ quality: 74 }).toFile(path.join(OUT, `${key}-${w}.webp`));
  }
  const m = await sharp(src).metadata();
  console.log(key, `${m.width}x${m.height}`);
}
