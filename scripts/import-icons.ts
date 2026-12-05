/**
 * Übernimmt Item- und Gebäude-Icons aus dem Community-Projekt SatisfactoryTools
 * (https://github.com/greeny/SatisfactoryTools, Ordner www/assets/images/items).
 * Die Bilder sind Spielgrafiken von Coffee Stain Studios – deshalb ist das Repo privat.
 *
 * Aufruf:
 *   git clone --depth 1 https://github.com/greeny/SatisfactoryTools.git /tmp/st
 *   npm run icons -- /tmp/st
 *   npm run gamedata
 *
 * Ergebnis: public/icons/<ClassName>.webp (96 px) und src/data/icons.json
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';

const root = resolve(import.meta.dirname, '..');
const src = process.argv[2];
if (!src || !existsSync(resolve(src, 'www/assets/images/items'))) {
  console.error('Bitte Pfad zum geklonten SatisfactoryTools-Repo angeben: npm run icons -- /pfad/zu/SatisfactoryTools');
  process.exit(1);
}
const iconDir = resolve(src, 'www/assets/images/items');
const outDir = resolve(root, 'public/icons');
mkdirSync(outDir, { recursive: true });

const data = JSON.parse(readFileSync(resolve(root, 'src/data/gamedata.json'), 'utf8')) as {
  items: Record<string, unknown>; buildings: Record<string, unknown>;
};
const ids = [
  ...Object.keys(data.items),
  ...Object.keys(data.buildings).map((b) => b.replace(/^Build_/, 'Desc_')),
];

const map: Record<string, string> = {};
let missing = 0;
for (const id of ids) {
  const slug = id.toLowerCase().replace(/_/g, '-');
  const file = [`${slug}_256.png`, `${slug}_64.png`].map((f) => resolve(iconDir, f)).find(existsSync);
  if (!file) {
    missing++;
    continue;
  }
  await sharp(file).resize(96, 96, { fit: 'contain' }).webp({ quality: 82 }).toFile(resolve(outDir, `${id}.webp`));
  map[id] = `/icons/${id}.webp`;
}
writeFileSync(resolve(root, 'src/data/icons.json'), JSON.stringify(map, null, 1));
console.log(`${Object.keys(map).length} Icons übernommen, ${missing} ohne Bild (die App zeigt dafür ein Kürzel).`);
