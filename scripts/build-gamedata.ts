/**
 * Erzeugt src/data/gamedata.json aus den offiziellen Docs-Dateien des Spiels.
 *
 * Quelle: <Satisfactory-Installationsordner>/CommunityResources/Docs/
 *   - en-US.json  -> data/docs/en-US.json
 *   - de-DE.json  -> data/docs/de-DE.json
 *
 * Aufruf: npm run gamedata
 *
 * Nach einem Spielupdate: neue Docs-Dateien nach data/docs kopieren,
 * GAME_VERSION in src/data/gameVersion.ts anpassen, Skript ausführen,
 * Tests laufen lassen.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GAME_VERSION } from '../src/data/gameVersion.ts';

type DocsClass = Record<string, unknown> & { ClassName: string };
type DocsGroup = { NativeClass: string; Classes: DocsClass[] };

const root = resolve(import.meta.dirname, '..');

function readDocs(file: string): DocsGroup[] {
  const buf = readFileSync(resolve(root, 'data/docs', file));
  // Die Docs-Dateien sind UTF-16 LE mit BOM.
  const text = buf[0] === 0xff && buf[1] === 0xfe ? buf.toString('utf16le').slice(1) : buf.toString('utf8');
  return JSON.parse(text) as DocsGroup[];
}

const en = readDocs('en-US.json');
const de = readDocs('de-DE.json');

const shortClass = (nc: string) => nc.split('.').pop()!.replace(/'$/, '');
const groups = (docs: DocsGroup[], ...names: string[]) =>
  docs.filter((g) => names.includes(shortClass(g.NativeClass))).flatMap((g) => g.Classes);
const str = (c: DocsClass, k: string) => (typeof c[k] === 'string' ? (c[k] as string) : '');
const num = (c: DocsClass, k: string) => Number(str(c, k) || 0);

// Deutsche Namen nach ClassName
const deNames = new Map<string, string>();
for (const g of de) for (const c of g.Classes) if (str(c, 'mDisplayName')) deNames.set(c.ClassName, str(c, 'mDisplayName'));

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------
const ITEM_CLASSES = [
  'FGItemDescriptor', 'FGResourceDescriptor', 'FGItemDescriptorBiomass', 'FGItemDescriptorNuclearFuel',
  'FGItemDescriptorPowerBoosterFuel', 'FGPowerShardDescriptor', 'FGConsumableDescriptor', 'FGEquipmentDescriptor',
  'FGAmmoTypeProjectile', 'FGAmmoTypeSpreadshot', 'FGAmmoTypeInstantHit', 'FGBuildingDescriptor', 'FGVehicleDescriptor',
];
const RAW_RESOURCES = new Set(groups(en, 'FGResourceDescriptor').map((c) => c.ClassName));

type Form = 'solid' | 'liquid' | 'gas';
const formOf = (c: DocsClass): Form => (str(c, 'mForm') === 'RF_LIQUID' ? 'liquid' : str(c, 'mForm') === 'RF_GAS' ? 'gas' : 'solid');

interface ItemOut {
  id: string; name: { en: string; de: string }; form: Form; raw: boolean; sink: number; energy: number; icon: string | null;
}
const items: Record<string, ItemOut> = {};
for (const c of groups(en, ...ITEM_CLASSES)) {
  const name = str(c, 'mDisplayName');
  if (!name) continue;
  items[c.ClassName] = {
    id: c.ClassName,
    name: { en: name, de: deNames.get(c.ClassName) ?? name },
    form: formOf(c),
    raw: RAW_RESOURCES.has(c.ClassName),
    sink: num(c, 'mResourceSinkPoints'),
    energy: num(c, 'mEnergyValue'),
    icon: null, // wird von scripts/import-icons.ts gesetzt
  };
}

// ---------------------------------------------------------------------------
// Rezepte
// ---------------------------------------------------------------------------
const parseAmounts = (s: string) =>
  [...s.matchAll(/\.([A-Za-z0-9_]+_C)'",Amount=(\d+)/g)].map((m) => ({ item: m[1], amount: Number(m[2]) }));
const producedIn = (s: string) => [...s.matchAll(/\.(Build_[A-Za-z0-9_]+_C)/g)].map((m) => m[1]);
const fluidScale = (itemId: string) => (items[itemId] && items[itemId].form !== 'solid' ? 1 / 1000 : 1);

// Welche Rezepte sind Alternativrezepte (über Festplatten-Schematics)?
const schematics = groups(en, 'FGSchematic');
const alternateRecipes = new Set<string>();
const recipeSchematic = new Map<string, string>();
for (const s of schematics) {
  const unlocks = (s.mUnlocks as { Class: string; mRecipes?: string }[] | undefined) ?? [];
  for (const u of unlocks) {
    if (!u.mRecipes) continue;
    for (const m of u.mRecipes.matchAll(/\.(Recipe_[A-Za-z0-9_]+_C)/g)) {
      recipeSchematic.set(m[1], s.ClassName);
      if (str(s, 'mType') === 'EST_Alternate') alternateRecipes.add(m[1]);
    }
  }
}

interface RecipeOut {
  id: string; name: { en: string; de: string }; building: string; duration: number; alternate: boolean;
  /** Mengen pro Durchlauf; Flüssigkeiten/Gase in m³ */
  inputs: { item: string; amount: number }[]; outputs: { item: string; amount: number }[];
  /** Nur bei Gebäuden mit variablem Verbrauch (Teilchenbeschleuniger, Konverter, Quantenkodierer) */
  variablePower?: { min: number; max: number };
  /** Entpacken-Rezepte etc., die der Planer standardmäßig ignoriert */
  plannerExcluded?: boolean;
}
const recipes: Record<string, RecipeOut> = {};
const buildCosts: Record<string, { item: string; amount: number }[]> = {};
const ALLOWED_PRODUCERS = new Set(
  groups(en, 'FGBuildableManufacturer', 'FGBuildableManufacturerVariablePower').map((c) => c.ClassName),
);

for (const r of groups(en, 'FGRecipe')) {
  const prodIn = str(r, 'mProducedIn');
  const ingredients = parseAmounts(str(r, 'mIngredients'));
  const products = parseAmounts(str(r, 'mProduct'));
  if (prodIn.includes('BP_BuildGun')) {
    // Baukosten von Gebäuden: Produkt ist Desc_X_C, Gebäude heißt Build_X_C
    for (const p of products) buildCosts[p.item.replace(/^Desc_/, 'Build_')] = ingredients;
    continue;
  }
  const building = producedIn(prodIn).find((b) => ALLOWED_PRODUCERS.has(b));
  if (!building || products.length === 0) continue;
  if (![...ingredients, ...products].every((a) => items[a.item])) continue;
  const name = str(r, 'mDisplayName');
  const varConst = num(r, 'mVariablePowerConsumptionConstant');
  const varFactor = num(r, 'mVariablePowerConsumptionFactor');
  const isVariable = groups(en, 'FGBuildableManufacturerVariablePower').some((b) => b.ClassName === building);
  recipes[r.ClassName] = {
    id: r.ClassName,
    name: { en: name, de: deNames.get(r.ClassName) ?? name },
    building,
    duration: num(r, 'mManufactoringDuration'),
    alternate: alternateRecipes.has(r.ClassName),
    inputs: ingredients.map((a) => ({ item: a.item, amount: a.amount * fluidScale(a.item) })),
    outputs: products.map((a) => ({ item: a.item, amount: a.amount * fluidScale(a.item) })),
    ...(isVariable ? { variablePower: { min: varConst, max: varConst + varFactor } } : {}),
    ...(/Unpackage/.test(r.ClassName) ? { plannerExcluded: true } : {}),
  };
}

// ---------------------------------------------------------------------------
// Gebäude
// ---------------------------------------------------------------------------
type Kind = 'manufacturer' | 'extractor' | 'generator' | 'well' | 'pressurizer';
interface BuildingOut {
  id: string; name: { en: string; de: string }; kind: Kind;
  /** Grundverbrauch bei 100 % in MW (bei variablen Gebäuden 0, siehe Rezept) */
  power: number; powerExponent: number; boostPowerExponent: number;
  /** Somersloop-Plätze */
  sloopSlots: number;
  /** Extraktoren: Menge pro Minute auf normaler Node bei 100 % */
  extractPerMin?: number;
  allowedResources?: string[];
  /** Generatoren: Leistung in MW */
  powerProduction?: number;
  buildCost: { item: string; amount: number }[];
  icon: string | null;
}
const buildings: Record<string, BuildingOut> = {};
const nameOf = (c: DocsClass) => ({ en: str(c, 'mDisplayName'), de: deNames.get(c.ClassName) ?? str(c, 'mDisplayName') });
const base = (c: DocsClass, kind: Kind): BuildingOut => ({
  id: c.ClassName, name: nameOf(c), kind,
  power: num(c, 'mPowerConsumption'),
  powerExponent: num(c, 'mPowerConsumptionExponent') || 1.321929,
  boostPowerExponent: num(c, 'mProductionBoostPowerConsumptionExponent') || 2,
  sloopSlots: num(c, 'mProductionShardSlotSize'),
  buildCost: buildCosts[c.ClassName] ?? [],
  icon: null,
});
for (const c of groups(en, 'FGBuildableManufacturer', 'FGBuildableManufacturerVariablePower')) buildings[c.ClassName] = base(c, 'manufacturer');
for (const c of groups(en, 'FGBuildableResourceExtractor', 'FGBuildableWaterPump', 'FGBuildableFrackingExtractor')) {
  const b = base(c, c.ClassName === 'Build_FrackingExtractor_C' ? 'well' : 'extractor');
  const cycle = num(c, 'mExtractCycleTime') || 1;
  const perCycle = num(c, 'mItemsPerCycle');
  const allowed = [...str(c, 'mAllowedResources').matchAll(/\.(Desc_[A-Za-z0-9_]+_C)/g)].map((m) => m[1]);
  const liquid = allowed.length > 0 && allowed.every((a) => items[a]?.form !== 'solid');
  const water = c.ClassName === 'Build_WaterPump_C';
  b.extractPerMin = (perCycle / cycle) * 60 * (liquid || water || b.kind === 'well' ? 1 / 1000 : 1);
  b.allowedResources = water ? ['Desc_Water_C'] : allowed;
  buildings[c.ClassName] = b;
}
for (const c of groups(en, 'FGBuildableGeneratorFuel', 'FGBuildableGeneratorNuclear', 'FGBuildableGeneratorGeoThermal')) {
  const b = base(c, 'generator');
  b.powerProduction = num(c, 'mPowerProduction');
  buildings[c.ClassName] = b;
}
// Druckerzeuger (Resource Well Pressurizer) versorgt die Brunnen-Satelliten mit Strom
for (const c of groups(en, 'FGBuildableFrackingActivator')) buildings[c.ClassName] = base(c, 'pressurizer');

// ---------------------------------------------------------------------------
// Förderbänder und Rohre
// ---------------------------------------------------------------------------
const belts = groups(en, 'FGBuildableConveyorBelt')
  .map((c) => ({ id: c.ClassName, name: nameOf(c), rate: num(c, 'mSpeed') / 2 }))
  .sort((a, b) => a.rate - b.rate);
const pipes = groups(en, 'FGBuildablePipeline')
  .filter((c) => !c.ClassName.includes('NoIndicator'))
  .map((c) => ({ id: c.ClassName, name: nameOf(c), rate: num(c, 'mFlowLimit') * 60 }))
  .sort((a, b) => a.rate - b.rate);

// Nur Items behalten, die in Rezepten, Baukosten oder als Rohstoff vorkommen (hält die Datei klein)
const used = new Set<string>(RAW_RESOURCES);
for (const r of Object.values(recipes)) for (const a of [...r.inputs, ...r.outputs]) used.add(a.item);
for (const b of Object.values(buildings)) for (const a of b.buildCost) used.add(a.item);
used.add('Desc_CrystalShard_C');
used.add('Desc_WAT1_C'); // Somersloop
for (const id of Object.keys(items)) if (!used.has(id)) delete items[id];

// Icons-Zuordnung aus scripts/import-icons.ts übernehmen, falls vorhanden
try {
  const iconMap = JSON.parse(readFileSync(resolve(root, 'src/data/icons.json'), 'utf8')) as Record<string, string>;
  for (const it of Object.values(items)) it.icon = iconMap[it.id] ?? null;
  for (const b of Object.values(buildings)) b.icon = iconMap[b.id.replace(/^Build_/, 'Desc_')] ?? null;
} catch {
  console.warn('Hinweis: src/data/icons.json fehlt, Icons bleiben leer (npm run icons).');
}

const out = {
  gameVersion: GAME_VERSION,
  generatedAt: new Date().toISOString().slice(0, 10),
  items, recipes, buildings, belts, pipes,
  recipeSchematic: Object.fromEntries(recipeSchematic),
};
writeFileSync(resolve(root, 'src/data/gamedata.json'), JSON.stringify(out));
console.log(
  `gamedata.json: ${Object.keys(items).length} Items, ${Object.keys(recipes).length} Rezepte ` +
    `(${Object.values(recipes).filter((r) => r.alternate).length} alternativ), ${Object.keys(buildings).length} Gebäude`,
);
