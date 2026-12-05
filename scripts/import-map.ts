/**
 * Kartengrafik vorbereiten: Übersicht (2048 px) und 4×4 Kacheln à 2048 px aus der 8192-px-Grafik.
 * Aufruf: npx tsx scripts/import-map.ts <pfad/zur/map.avif>
 * Quelle: Ficsit Remote Monitoring (www/map/map.avif), Bereich siehe MAP_IMAGE_BOUNDS.
 */
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

const src = process.argv[2];
if (!src) throw new Error('Pfad zur Kartengrafik fehlt');
const out = 'public/map';
mkdirSync(out, { recursive: true });
const img = sharp(src, { limitInputPixels: false });
const { width = 0 } = await img.metadata();
await img.clone().resize(2048, 2048).webp({ quality: 78 }).toFile(`${out}/overview.webp`);
const n = 4;
const t = width / n;
for (let y = 0; y < n; y++) {
  for (let x = 0; x < n; x++) {
    await img.clone().extract({ left: x * t, top: y * t, width: t, height: t }).webp({ quality: 74 }).toFile(`${out}/tile-${x}-${y}.webp`);
  }
}
console.log('fertig', width, 'px');
