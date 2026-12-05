/**
 * Wandelt einen geparsten Spielstand (@etothepii/satisfactory-file-parser) in den
 * kompakten Snapshot um. Nur ausgewählte Daten, keine Spielerinventare.
 *
 * Die Struktur des Spielstands ist nicht offiziell dokumentiert; die Zugriffe hier sind
 * deshalb defensiv geschrieben. Unbekanntes landet in `warnings` statt einen Fehler zu werfen.
 */
import { GD } from '../calc/gamedata';
import { SNAPSHOT_SCHEMA, type Circuit, type Extractor, type Generator, type Machine, type MachineStatus, type Purity, type Snapshot } from '../shared/snapshot';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Obj = { typePath: string; instanceName: string; properties: Record<string, any>; transform?: any; specialProperties?: any; components?: { pathName: string }[] };

const lastSeg = (path: string | undefined | null) => (path ? path.split('.').pop()! : '');
const val = (o: Obj | undefined, key: string): any => {
  const p = o?.properties?.[key];
  if (p === undefined) return undefined;
  return Array.isArray(p) ? p.map((x) => x?.value) : p.value;
};
const num = (o: Obj | undefined, key: string, def: number) => {
  const v = val(o, key);
  return typeof v === 'number' && Number.isFinite(v) ? v : def;
};
const ref = (o: Obj | undefined, key: string): string | null => {
  const v = val(o, key);
  return v && typeof v === 'object' && typeof v.pathName === 'string' ? v.pathName : null;
};
const shortId = (instanceName: string) => instanceName.split('.').pop()!.replace(/^Build_/, '');

function posOf(o: Obj) {
  const t = o.transform?.translation ?? { x: 0, y: 0, z: 0 };
  return { x: Math.round(t.x / 100), y: Math.round(t.y / 100), z: Math.round(t.z / 100) };
}

/** Item-Klassen aus einer Inventar-Komponente (FGInventoryComponent.mInventoryStacks) */
function inventoryItems(inv: Obj | undefined): { item: string; amount: number }[] {
  const stacks = val(inv, 'mInventoryStacks');
  if (!Array.isArray(stacks)) return [];
  const out: { item: string; amount: number }[] = [];
  for (const s of stacks) {
    const props = s?.properties ?? s?.value?.properties ?? s;
    const itemVal = props?.Item?.value ?? props?.Item;
    const itemPath = itemVal?.itemReference?.pathName ?? itemVal?.itemClass?.pathName ?? itemVal?.itemName ?? '';
    const amount = props?.NumItems?.value ?? props?.NumItems ?? 0;
    const item = lastSeg(itemPath);
    if (item && amount > 0) out.push({ item, amount });
  }
  return out;
}

const PURITY: Record<string, Purity> = { RP_Inpure: 'impure', RP_Impure: 'impure', RP_Normal: 'normal', RP_Pure: 'pure' };
const PHASE_RE = /Phase_(\d)/;

export interface ExtractOptions { fileName: string; uploadedBy: string }

export function extractSnapshot(save: any, opts: ExtractOptions): Snapshot {
  const warnings: string[] = [];
  const objects: Obj[] = Object.values(save.levels as Record<string, { objects: Obj[] }>).flatMap((l) => l.objects);
  const byName = new Map<string, Obj>();
  for (const o of objects) byName.set(o.instanceName, o);
  const comp = (o: Obj, key: string) => {
    const p = ref(o, key);
    return p ? byName.get(p) : undefined;
  };

  // Stromnetze: Komponente -> Netz-ID
  const circuitOf = new Map<string, number>();
  const circuits: Circuit[] = [];
  for (const o of objects) {
    if (!o.typePath.endsWith('FGPowerCircuit')) continue;
    const id = num(o, 'mCircuitID', circuits.length);
    const members = val(o, 'mComponents');
    if (Array.isArray(members)) for (const m of members) if (m?.pathName) circuitOf.set(m.pathName.split('.').slice(0, -1).join('.'), id);
    circuits.push({ id, production: 0, consumption: 0, batteryCapacity: 0, fuseTripped: !!val(o, 'mIsFuseTriggered') });
  }
  const circuitFor = (o: Obj) => circuitOf.get(o.instanceName);

  const machines: Machine[] = [];
  const extractors: Extractor[] = [];
  const generators: Generator[] = [];
  const storageTotals = new Map<string, number>();
  const addStock = (item: string, amount: number) => storageTotals.set(item, (storageTotals.get(item) ?? 0) + amount);
  const depot: { item: string; amount: number }[] = [];
  let unlockedRecipes: string[] = [];
  let phase = 1;
  const delivered: { item: string; amount: number }[] = [];
  const foundationCells = new Set<string>();
  const CELL = 8;

  for (const o of objects) {
    const cls = lastSeg(o.typePath);
    const building = GD.buildings[cls];

    if (building?.kind === 'manufacturer' || building?.kind === 'pressurizer') {
      const recipe = lastSeg(ref(o, 'mCurrentRecipe')) || null;
      const clock = num(o, 'mCurrentPotential', 1);
      const boost = num(o, 'mCurrentProductionBoost', 1);
      const produceDur = num(o, 'mLastProductivityMeasurementProduceDuration', NaN);
      const measureDur = num(o, 'mLastProductivityMeasurementDuration', NaN);
      const productivity = Number.isFinite(produceDur) && measureDur > 0 ? Math.min(1, produceDur / measureDur) : undefined;
      const shards = inventoryItems(comp(o, 'mInventoryPotential')).filter((s) => s.item === 'Desc_CrystalShard_C').reduce((a, s) => a + s.amount, 0);
      let status: MachineStatus = 'unknown';
      if (!recipe && building.kind === 'manufacturer') status = 'noRecipe';
      else if (val(o, 'mIsProductionPaused')) status = 'paused';
      else if (productivity !== undefined) status = productivity > 0.05 ? 'running' : guessIdle(o, comp, recipe);
      machines.push({
        id: shortId(o.instanceName), building: cls, recipe, clock, shards,
        sloops: Math.round((boost - 1) * (building.sloopSlots || 0)),
        status, productivity, circuit: circuitFor(o), pos: posOf(o),
      });
      continue;
    }

    if (building?.kind === 'extractor' || building?.kind === 'well') {
      const nodePath = ref(o, 'mExtractableResource');
      const node = nodePath ? byName.get(nodePath) : undefined;
      let item = lastSeg(ref(node, 'mResourceClass')) || null;
      if (!item && cls === 'Build_WaterPump_C') item = 'Desc_Water_C';
      const purityRaw = val(node, 'mPurity');
      const purity = typeof purityRaw === 'string' ? PURITY[lastSeg(purityRaw.replace('::', '.'))] ?? null : null;
      const produceDur = num(o, 'mLastProductivityMeasurementProduceDuration', NaN);
      const measureDur = num(o, 'mLastProductivityMeasurementDuration', NaN);
      extractors.push({
        id: shortId(o.instanceName), building: cls, item, purity: cls === 'Build_WaterPump_C' ? 'normal' : purity,
        clock: num(o, 'mCurrentPotential', 1),
        shards: inventoryItems(comp(o, 'mInventoryPotential')).filter((s) => s.item === 'Desc_CrystalShard_C').reduce((a, s) => a + s.amount, 0),
        status: val(o, 'mIsProductionPaused') ? 'paused' : Number.isFinite(produceDur) && measureDur > 0 ? (produceDur / measureDur > 0.05 ? 'running' : 'outputFull') : 'unknown',
        circuit: circuitFor(o), pos: posOf(o),
      });
      continue;
    }

    if (building?.kind === 'generator') {
      const clock = num(o, 'mCurrentPotential', 1);
      const fuelInv = inventoryItems(comp(o, 'mFuelInventory'));
      const fuel = lastSeg(ref(o, 'mCurrentFuelClass')) || fuelInv[0]?.item || null;
      const hasFuel = cls === 'Build_GeneratorGeoThermal_C' || fuelInv.length > 0 || num(o, 'mCurrentFuelAmount', 0) > 0;
      const base = building.powerProduction ?? 0;
      const power = hasFuel ? base * Math.pow(clock, 1 / building.powerExponent) : 0;
      generators.push({ id: shortId(o.instanceName), building: cls, fuel, clock, power, circuit: circuitFor(o), pos: posOf(o) });
      continue;
    }

    if (/StorageContainer|StorageIntegrated|StoragePlayer|CentralStorage|StorageMedkit/.test(cls) && cls.startsWith('Build_')) {
      for (const s of inventoryItems(comp(o, 'mStorageInventory'))) addStock(s.item, s.amount);
      continue;
    }

    if (/CentralStorageSubsystem/.test(cls)) {
      const stored = val(o, 'mStoredItems');
      if (Array.isArray(stored)) {
        for (const s of stored) {
          const p = s?.properties ?? s;
          const item = lastSeg(p?.ItemClass?.value?.pathName ?? p?.ItemClass?.pathName);
          const amount = p?.Amount?.value ?? p?.Amount ?? 0;
          if (item && amount > 0) { depot.push({ item, amount }); addStock(item, amount); }
        }
      }
      continue;
    }

    if (/RecipeManager/.test(cls)) {
      const list = val(o, 'mAvailableRecipes');
      if (Array.isArray(list)) unlockedRecipes = list.map((r: any) => lastSeg(r?.pathName)).filter(Boolean);
      continue;
    }

    if (/GamePhaseManager/.test(cls)) {
      const p = ref(o, 'mCurrentGamePhase') ?? String(val(o, 'mCurrentGamePhase') ?? '');
      const m = p.match(PHASE_RE);
      if (m) phase = Number(m[1]);
      else if (/Victory|Launch/i.test(p)) phase = 6;
      const paid = val(o, 'mPaidOffCost') ?? val(o, 'mCurrentPhasePaidOffCosts');
      if (Array.isArray(paid)) {
        for (const c of paid) {
          const props = c?.properties ?? c;
          const item = lastSeg(props?.ItemClass?.value?.pathName ?? props?.ItemClass?.pathName);
          const amount = props?.Amount?.value ?? props?.Amount ?? 0;
          if (item) delivered.push({ item, amount });
        }
      }
      continue;
    }

    if (/LightweightBuildableSubsystem/.test(cls)) {
      const list = o.specialProperties?.buildables ?? [];
      for (const b of list) {
        const type = lastSeg(b?.typeReference?.pathName ?? '');
        if (!/Foundation|Ramp/.test(type)) continue;
        for (const inst of b.instances ?? []) {
          const t = inst?.transform?.translation;
          if (t) foundationCells.add(`${Math.floor(t.x / 100 / CELL)},${Math.floor(t.y / 100 / CELL)}`);
        }
      }
    }
  }

  // Strom je Netz aus Gebäuden berechnen
  const circuitMap = new Map(circuits.map((c) => [c.id, c]));
  for (const g of generators) if (g.circuit !== undefined) circuitMap.get(g.circuit)!.production += g.power;
  for (const m of machines) {
    if (m.circuit === undefined || m.status === 'paused' || m.status === 'noRecipe') continue;
    const r = m.recipe ? GD.recipes[m.recipe] : undefined;
    const b = GD.buildings[m.building];
    const base = r?.variablePower ? (r.variablePower.min + r.variablePower.max) / 2 : b?.power ?? 0;
    const slots = b?.sloopSlots ?? 0;
    const boost = slots > 0 ? 1 + m.sloops / slots : 1;
    circuitMap.get(m.circuit)!.consumption += base * Math.pow(m.clock, b?.powerExponent ?? 1.321929) * boost * boost;
  }
  for (const e of extractors) {
    if (e.circuit === undefined) continue;
    const b = GD.buildings[e.building];
    circuitMap.get(e.circuit)!.consumption += (b?.power ?? 0) * Math.pow(e.clock, b?.powerExponent ?? 1.321929);
  }

  if (unlockedRecipes.length === 0) warnings.push('Freigeschaltete Rezepte nicht gefunden.');
  const header = save.header ?? {};
  const saveDate = typeof header.saveDateTime === 'string' && /^\d+$/.test(header.saveDateTime)
    ? ticksToIso(header.saveDateTime) : null;

  return {
    schema: SNAPSHOT_SCHEMA,
    id: '', createdAt: new Date().toISOString(), uploadedBy: opts.uploadedBy, source: 'save',
    save: {
      fileName: opts.fileName, sessionName: header.sessionName ?? '', savedAt: saveDate,
      playtimeSeconds: header.playDurationSeconds ?? null, buildVersion: header.buildVersion ?? null,
    },
    elevator: { phase, delivered },
    unlockedRecipes,
    machines, extractors, generators,
    circuits: [...circuitMap.values()],
    storage: [...storageTotals].map(([item, amount]) => ({ item, amount })),
    depot,
    foundations: { cell: CELL, cells: [...foundationCells].map((c) => c.split(',').map(Number) as [number, number]) },
    warnings,
  };
}

/** Warum steht eine Maschine? Fehlt ein Input, ist es "missingInput", sonst "outputFull". */
function guessIdle(o: Obj, comp: (o: Obj, key: string) => Obj | undefined, recipe: string | null): MachineStatus {
  const r = recipe ? GD.recipes[recipe] : undefined;
  if (!r) return 'unknown';
  const inv = inventoryItems(comp(o, 'mInputInventory'));
  const lacks = r.inputs.some((i) => (inv.find((s) => s.item === i.item)?.amount ?? 0) < i.amount * (GD.items[i.item]?.form === 'solid' ? 1 : 1000));
  return lacks ? 'missingInput' : 'outputFull';
}

/** .NET-Ticks (100 ns seit 0001-01-01) in ISO-Datum */
function ticksToIso(ticks: string): string | null {
  try {
    const ms = Number(BigInt(ticks) / 10000n) - 62135596800000;
    return new Date(ms).toISOString();
  } catch {
    return null;
  }
}
