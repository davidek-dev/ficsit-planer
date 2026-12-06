/**
 * Kartengrafik vorbereiten: Übersicht (2048 px) und 4×4 Kacheln à 2048 px aus der 8192-px-Grafik.
 * Aufruf: npx tsx scripts/import-map.ts <pfad/zur/map.avif>
 * Quelle: Ficsit Remote Monitoring (www/map/map.avif), Bereich siehe MAP_IMAGE_BOUNDS.
 *
 * Die schwarzen Flächen außerhalb der Spielwelt (samt grauem Schatten bis zur Küste) werden
 * in der Wasserfarbe der Karte eingefärbt, damit die Welt wie eine Insel im Meer wirkt.
 * Nur Flächen, die mit dem Bildrand verbunden sind, damit dunkle Stellen im Inneren bleiben.
 */
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

/** Wasserfarbe am Kartenrand (gemessen), auch Hintergrund der Kartenseite */
export const WATER = [75, 113, 121] as const;

const src = process.argv[2];
if (!src) throw new Error('Pfad zur Kartengrafik fehlt');
const out = 'public/map';
mkdirSync(out, { recursive: true });

const { data, info } = await sharp(src, { limitInputPixels: false }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const w = info.width;
const h = info.height;
const ch = info.channels;
/** Schwarz bis dunkelgrau ohne Farbstich: Leere außerhalb der Welt und ihr Schatten */
const isVoid = (i: number) => {
  const r = data[i * ch]; const g = data[i * ch + 1]; const b = data[i * ch + 2];
  return Math.max(r, g, b) <= 110 && Math.max(r, g, b) - Math.min(r, g, b) <= 10;
};
const seen = new Uint8Array(w * h);
const queue = new Int32Array(w * h);
let head = 0;
let tail = 0;
const push = (i: number) => { if (!seen[i] && isVoid(i)) { seen[i] = 1; queue[tail++] = i; } };
for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
while (head < tail) {
  const i = queue[head++];
  const x = i % w;
  if (x > 0) push(i - 1);
  if (x < w - 1) push(i + 1);
  if (i >= w) push(i - w);
  if (i < w * (h - 1)) push(i + w);
}
for (let i = 0; i < w * h; i++) {
  if (!seen[i]) continue;
  data[i * ch] = WATER[0]; data[i * ch + 1] = WATER[1]; data[i * ch + 2] = WATER[2];
}
console.log('eingefärbt', tail, 'Pixel von', w * h);

const img = () => sharp(data, { raw: { width: w, height: h, channels: ch as 3 }, limitInputPixels: false });
await img().resize(2048, 2048).webp({ quality: 78 }).toFile(`${out}/overview.webp`);
const n = 4;
const t = w / n;
for (let y = 0; y < n; y++) {
  for (let x = 0; x < n; x++) {
    await img().extract({ left: x * t, top: y * t, width: t, height: t }).webp({ quality: 74 }).toFile(`${out}/tile-${x}-${y}.webp`);
  }
}
console.log('fertig', w, 'px');
