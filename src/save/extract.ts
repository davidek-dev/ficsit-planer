/**
 * Wandelt einen geparsten Spielstand (@etothepii/satisfactory-file-parser 4.x, Spielversion 1.2)
 * in den kompakten Snapshot um. Nur ausgewählte Daten, keine Spielerinventare.
 *
 * Struktur (am echten Spielstand der Gruppe geprüft):
 *  - Eigenschaften: properties[name].value, Arrays: properties[name].values
 *  - Inventare: Komponente "<Gebäude>.InputInventory" usw. mit mInventoryStacks
 *  - Stromnetze: FGPowerCircuit mit mCircuitID und mComponents (Stromanschlüsse der Gebäude)
 *  - Aufzug: BP_GamePhaseManager_C.mTargetGamePhase, Lieferungen im Inventar des Weltraumaufzugs
 *  - Reinheit der Nodes steht NICHT im Spielstand: Abgleich über die Position mit src/data/resource-nodes.json
 */
import { GD } from '../calc/gamedata';
import nodeData from '../data/resource-nodes.json';
import nodePurity from '../data/node-purity.json';
import {
  SNAPSHOT_SCHEMA, type Circuit, type Extractor, type Generator, type Machine, type MachineStatus, type Purity, type Snapshot,
} from '../shared/snapshot';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Obj = { typePath: string; instanceName: string; properties: Record<string, any>; transform?: any; specialProperties?: any };

const lastSeg = (path: string | undefined | null) => (path ? path.split('.').pop()! : '');
const prop = (o: Obj | undefined, key: string): any => o?.properties?.[key];
const val = (o: Obj | undefined, key: string): any => {
  const p = prop(o, key);
  return p === undefined ? undefined : p.values ?? p.value;
};
const num = (o: Obj | undefined, key: string, def: number): number => {
  const v = val(o, key);
  return typeof v === 'number' && Number.isFinite(v) ? v : def;
};
const ref = (o: Obj | undefined, key: string): string | null => {
  const v = val(o, key);
  return v && typeof v === 'object' && typeof v.pathName === 'string' && v.pathName ? v.pathName : null;
};
const shortId = (instanceName: string) => instanceName.split('.').pop()!.replace(/^Build_/, '').replace(/_C_/, '-');

function posOf(o: Obj) {
  const t = o.transform?.translation ?? { x: 0, y: 0, z: 0 };
  return { x: Math.round(t.x / 100), y: Math.round(t.y / 100), z: Math.round(t.z / 100) };
}

/** Inhalt eines Inventars (FGInventoryComponent) */
export function inventoryItems(inv: Obj | undefined): { item: string; amount: number }[] {
  const stacks = val(inv, 'mInventoryStacks');
  if (!Array.isArray(stacks)) return [];
  const out: { item: string; amount: number }[] = [];
  for (const s of stacks) {
    const item = lastSeg(s?.properties?.Item?.value?.itemReference?.pathName);
    const amount = s?.properties?.NumItems?.value ?? 0;
    if (item && amount > 0) out.push({ item, amount });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Reinheit der Rohstoff-Nodes über die Kartenposition
// ---------------------------------------------------------------------------
/** Umrechnung Spielkoordinaten (cm) in das Kartenformat der Knotenliste – exakt ermittelt am Spielstand */
const toMap = (x: number, y: number) => ({ lng: x / 5859.37 + 71.41522, lat: -y / 5859.37 - 80 });
type NodeRow = [string, string, number, number];
const NODES = (nodeData as unknown as { nodes: NodeRow[] }).nodes;
const PURITIES: Record<string, Purity> = { impure: 'impure', normal: 'normal', pure: 'pure' };

/** Reinheit je Node-Instanz (1.0, inklusive Brunnen-Satelliten und Geysire) */
const PURITY_BY_NAME = (nodePurity as unknown as { nodes: Record<string, [string, Purity]> }).nodes;

export function lookupNode(o: Obj | undefined): { item: string | null; purity: Purity | null } {
  // 1. über den Instanznamen der Node im Spielstand (genau)
  const key = o?.instanceName?.split('PersistentLevel.')[1];
  const hit = key ? PURITY_BY_NAME[key] : undefined;
  if (hit) return { item: hit[0] === 'Desc_Geyser_C' ? null : hit[0] === 'Desc_LiquidOilWell_C' ? 'Desc_LiquidOil_C' : hit[0], purity: hit[1] };
  // 2. sonst über die Position in der SCIM-Liste (ältere Stände, Mods)
  const t = o?.transform?.translation;
  if (!t) return { item: null, purity: null };
  const p = toMap(t.x, t.y);
  let best: NodeRow | null = null;
  let bestD = Infinity;
  for (const n of NODES) {
    const d = (n[2] - p.lng) ** 2 + (n[3] - p.lat) ** 2;
    if (d < bestD) { bestD = d; best = n; }
  }
  if (!best || bestD > 0.02 ** 2) return { item: null, purity: null };
  return { item: best[0] === 'geyser' ? null : best[0], purity: PURITIES[best[1]] ?? null };
}

/** Geothermie: Durchschnittsleistung je Reinheit (MW) */
const GEOTHERMAL_MW: Record<Purity, number> = { impure: 100, normal: 200, pure: 400 };
/** Batterie: Kapazität in MWh */
const BATTERY_MWH = 100;
const MANUFACTURER_RE = /^Build_(ConstructorMk1|SmelterMk1|FoundryMk1|OilRefinery|Packager|ManufacturerMk1|AssemblerMk1|Blender|HadronCollider|Converter|QuantumEncoder)_C$/;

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
  const shardsOf = (o: Obj) => inventoryItems(comp(o, 'mInventoryPotential')).filter((s) => s.item === 'Desc_CrystalShard_C').reduce((a, s) => a + s.amount, 0);
  const productivityOf = (o: Obj) => {
    const produce = num(o, 'mLastProductivityMeasurementProduceDuration', 0);
    const total = num(o, 'mLastProductivityMeasurementDuration', 0);
    return total > 0 ? Math.min(1, produce / total) : undefined;
  };

  // Stromnetze: Gebäude-Instanz -> Netz-ID
  const circuitOf = new Map<string, number>();
  const circuits = new Map<number, Circuit>();
  for (const o of objects) {
    if (!o.typePath.endsWith('FGPowerCircuit')) continue;
    const id = num(o, 'mCircuitID', circuits.size);
    for (const m of val(o, 'mComponents') ?? []) {
      if (m?.pathName) circuitOf.set(m.pathName.split('.').slice(0, -1).join('.'), id);
    }
    circuits.set(id, { id, production: 0, consumption: 0, boost: 0, batteryCapacity: 0, fuseTripped: !!val(o, 'mIsFuseTriggered') });
  }
  const circuitFor = (o: Obj) => circuitOf.get(o.instanceName);

  // Tatsächliche Strom-Werte je Gebäude aus dem Spielstand (FGPowerInfoComponent):
  // mTargetConsumption = aktueller Verbrauch, mDynamicProductionCapacity/mBaseProduction = Erzeugung
  const powerInfo = new Map<string, { cons: number; prod: number }>();
  for (const o of objects) {
    if (!o.typePath.endsWith('FGPowerInfoComponent')) continue;
    const owner = (o as any).parentEntityName || o.instanceName.replace(/\.[^.]+$/, '');
    powerInfo.set(owner, {
      cons: num(o, 'mTargetConsumption', 0),
      prod: num(o, 'mDynamicProductionCapacity', 0) + num(o, 'mBaseProduction', 0),
    });
  }
  /** Strom-Boost je Netz (Alien Power Augmenter: 10 %, mit Alien Power Matrix 30 %) */
  const boostPct = new Map<number, number>();

  const machines: Machine[] = [];
  const extractors: Extractor[] = [];
  const generators: Generator[] = [];
  const storage = new Map<string, number>();
  const addStock = (item: string, amount: number) => storage.set(item, (storage.get(item) ?? 0) + amount);
  const depot: { item: string; amount: number }[] = [];
  let unlockedRecipes: string[] = [];
  let phase = 1;
  const delivered: { item: string; amount: number }[] = [];
  const foundationCells = new Set<string>();
  const CELL = 8;
  let unknownPurity = 0;
  let unknownItem = 0;

  for (const o of objects) {
    const cls = lastSeg(o.typePath);
    const building = GD.buildings[cls];

    if (MANUFACTURER_RE.test(cls) && building) {
      const recipe = lastSeg(ref(o, 'mCurrentRecipe')) || null;
      const slots = building.sloopSlots;
      const boost = num(o, 'mCurrentProductionBoost', 1);
      const productivity = productivityOf(o);
      let status: MachineStatus;
      let missing: string[] | undefined;
      if (!recipe) status = 'noRecipe';
      else if (val(o, 'mIsProductionPaused')) status = 'paused';
      else if (circuitFor(o) === undefined || circuits.get(circuitFor(o)!)?.fuseTripped) status = 'noPower';
      else if (productivity === undefined) status = 'unknown';
      else if (productivity > 0.05) status = 'running';
      else {
        missing = missingInputs(o, comp, recipe) ?? undefined;
        status = !missing ? 'unknown' : missing.length > 0 ? 'missingInput' : 'outputFull';
        if (missing?.length === 0) missing = undefined;
      }
      machines.push({
        id: shortId(o.instanceName), building: cls, recipe, clock: num(o, 'mCurrentPotential', 1),
        shards: shardsOf(o), sloops: Math.round((boost - 1) * slots), status, productivity, missing,
        circuit: circuitFor(o), pos: posOf(o),
      });
      continue;
    }

    if (building && (building.kind === 'extractor' || building.kind === 'well')) {
      const node = byName.get(ref(o, 'mExtractableResource') ?? '');
      const fromMap = cls === 'Build_WaterPump_C' ? { item: null, purity: null } : lookupNode(node);
      const out = inventoryItems(comp(o, 'mOutputInventory') ?? byName.get(`${o.instanceName}.OutputInventory`));
      const item = out[0]?.item ?? fromMap.item ?? (cls === 'Build_WaterPump_C' ? 'Desc_Water_C' : null);
      // Wasserextraktoren haben keine Reinheit
      const purity: Purity | null = cls === 'Build_WaterPump_C' ? 'normal' : fromMap.purity;
      if (!purity) unknownPurity++;
      if (!item) unknownItem++;
      const productivity = productivityOf(o);
      extractors.push({
        id: shortId(o.instanceName), building: cls, item, purity: purity ?? 'normal', purityKnown: !!purity,
        clock: num(o, 'mCurrentPotential', 1), shards: shardsOf(o), productivity,
        // Brunnen-Extraktoren hängen am Strom des Druckerzeugers, nicht selbst am Netz
        status: val(o, 'mIsProductionPaused') ? 'paused'
          : building.kind !== 'well' && (circuitFor(o) === undefined || circuits.get(circuitFor(o)!)?.fuseTripped) ? 'noPower'
            : productivity === undefined ? 'unknown' : productivity > 0.05 ? 'running' : 'outputFull',
        circuit: circuitFor(o), pos: posOf(o),
      });
      continue;
    }

    if (building?.kind === 'generator') {
      const clock = num(o, 'mCurrentPotential', 1);
      let power = 0;
      let fuel: string | null = null;
      if (cls === 'Build_GeneratorGeoThermal_C') {
        const purity = lookupNode(byName.get(ref(o, 'mExtractableResource') ?? '')).purity ?? 'normal';
        power = GEOTHERMAL_MW[purity];
      } else {
        fuel = lastSeg(ref(o, 'mCurrentFuelClass')) || inventoryItems(comp(o, 'mFuelInventory'))[0]?.item || null;
        const hasFuel = num(o, 'mCurrentFuelAmount', 0) > 0 || inventoryItems(comp(o, 'mFuelInventory')).length > 0;
        // Seit 1.0 steigt die Leistung von Generatoren linear mit der Taktrate
        power = hasFuel ? (building.powerProduction ?? 0) * clock : 0;
      }
      const info = powerInfo.get(o.instanceName);
      if (info && info.prod > 0) power = info.prod;
      else if (info && cls !== 'Build_GeneratorGeoThermal_C') power = 0; // läuft gerade nicht
      generators.push({ id: shortId(o.instanceName), building: cls, fuel, clock, power, circuit: circuitFor(o), pos: posOf(o) });
      continue;
    }

    if (cls === 'Build_AlienPowerBuilding_C') {
      const id = circuitFor(o);
      const fueled = num(o, 'mCurrentFuelAmount', 0) > 0 || inventoryItems(comp(o, 'mFuelInventory')).length > 0;
      if (id !== undefined) boostPct.set(id, (boostPct.get(id) ?? 0) + (fueled ? 0.3 : 0.1));
      continue;
    }

    if (cls === 'Build_PowerStorageMk1_C') {
      const c = circuits.get(circuitFor(o) ?? -1);
      if (c) c.batteryCapacity += BATTERY_MWH;
      continue;
    }

    if (/^Build_(StorageContainerMk[12]|StorageIntegrated|StorageMedkit|StoragePlayer|IndustrialTank|PipeStorageTank)_C$/.test(cls)) {
      for (const s of inventoryItems(comp(o, 'mStorageInventory'))) addStock(s.item, s.amount);
      continue;
    }

    if (cls === 'FGCentralStorageSubsystem') {
      for (const s of val(o, 'mStoredItems') ?? []) {
        const item = lastSeg(s?.properties?.ItemClass?.value?.pathName);
        const amount = s?.properties?.Amount?.value ?? 0;
        if (item && amount > 0) { depot.push({ item, amount }); addStock(item, amount); }
      }
      continue;
    }

    if (cls === 'FGRecipeManager') {
      unlockedRecipes = (val(o, 'mAvailableRecipes') ?? []).map((r: any) => lastSeg(r?.pathName)).filter(Boolean);
      continue;
    }

    if (cls === 'BP_GamePhaseManager_C') {
      // mTargetGamePhase = Phase, deren Teile gerade geliefert werden
      const target = (ref(o, 'mTargetGamePhase') ?? '').match(/Phase_(\d)/);
      const current = (ref(o, 'mCurrentGamePhase') ?? '').match(/Phase_(\d)/);
      if (target) phase = Number(target[1]);
      else if (current) phase = Number(current[1]) + 1;
      if (/Victory|Launch|Ending/i.test(ref(o, 'mCurrentGamePhase') ?? '')) phase = 6;
      continue;
    }

    if (cls === 'Build_SpaceElevator_C') {
      for (const s of inventoryItems(comp(o, 'mInputInventory'))) delivered.push(s);
      continue;
    }

    if (cls === 'FGLightweightBuildableSubsystem') {
      for (const b of o.specialProperties?.buildables ?? []) {
        if (!/Foundation|Ramp/.test(lastSeg(b?.typeReference?.pathName))) continue;
        for (const inst of b.instances ?? []) {
          const t = inst?.transform?.translation;
          if (t) foundationCells.add(`${Math.floor(t.x / 100 / CELL)},${Math.floor(t.y / 100 / CELL)}`);
        }
      }
    }
  }

  // Lieferungen zusammenfassen (mehrere Stapel desselben Teils)
  const deliveredSum = new Map<string, number>();
  for (const d of delivered) deliveredSum.set(d.item, (deliveredSum.get(d.item) ?? 0) + d.amount);

  // Stromverbrauch je Netz aus den Gebäuden berechnen (Spielstand enthält keine Netz-Statistik)
  const add = (id: number | undefined, key: 'production' | 'consumption', v: number) => {
    const c = id === undefined ? undefined : circuits.get(id);
    if (c) c[key] += v;
  };
  if (powerInfo.size > 0) {
    // Echte Werte aus dem Spielstand: alle Verbraucher (auch Pumpen, Bahnhöfe, Lampen) und Erzeuger
    for (const [owner, info] of powerInfo) {
      const id = circuitOf.get(owner);
      add(id, 'consumption', info.cons);
      add(id, 'production', info.prod);
    }
  } else {
    estimatePower();
  }
  for (const [id, pct] of boostPct) {
    const c = circuits.get(id);
    if (c) c.boost = c.production * pct;
  }

  /** Ältere Spielstände ohne Strom-Infos: aus den Gebäuden schätzen */
  function estimatePower() {
  for (const g of generators) add(g.circuit, 'production', g.power);
  for (const m of machines) {
    if (m.status === 'paused' || m.status === 'noRecipe') continue;
    const r = m.recipe ? GD.recipes[m.recipe] : undefined;
    const b = GD.buildings[m.building];
    const base = r?.variablePower ? (r.variablePower.min + r.variablePower.max) / 2 : b?.power ?? 0;
    const boost = b && b.sloopSlots > 0 ? 1 + m.sloops / b.sloopSlots : 1;
    // Stehende Maschinen verbrauchen fast nichts: mit Produktivität gewichten
    add(m.circuit, 'consumption', base * Math.pow(m.clock, b?.powerExponent ?? 1.321929) * boost * boost * (m.productivity ?? 1));
  }
  for (const e of extractors) {
    const b = GD.buildings[e.building];
    const base = b?.kind === 'well' ? 0 : b?.power ?? 0;
    add(e.circuit, 'consumption', base * Math.pow(e.clock, b?.powerExponent ?? 1.321929) * (e.productivity ?? 1));
  }
  }

  if (unlockedRecipes.length === 0) warnings.push('Freigeschaltete Rezepte wurden nicht gefunden, der Planer nutzt die Standardrezepte.');
  if (unknownPurity > 0) warnings.push(`Bei ${unknownPurity} Extraktoren ist die Reinheit der Node unbekannt (neue Nodes oder Brunnen) und wird als normal gerechnet.`);
  if (unknownItem > 0) warnings.push(`Bei ${unknownItem} Extraktoren ließ sich der Rohstoff nicht bestimmen.`);

  const header = save.header ?? {};
  return {
    schema: SNAPSHOT_SCHEMA,
    id: '', createdAt: new Date().toISOString(), uploadedBy: opts.uploadedBy, source: 'save',
    save: {
      fileName: opts.fileName, sessionName: header.sessionName ?? '',
      savedAt: parseSaveDate(header.saveDateTime),
      playtimeSeconds: typeof header.playDurationSeconds === 'number' ? header.playDurationSeconds : null,
      buildVersion: typeof header.buildVersion === 'number' ? header.buildVersion : null,
    },
    elevator: { phase, delivered: [...deliveredSum].map(([item, amount]) => ({ item, amount })) },
    unlockedRecipes,
    machines, extractors, generators,
    circuits: [...circuits.values()],
    storage: [...storage].map(([item, amount]) => ({ item, amount })),
    depot,
    foundations: { cell: CELL, cells: [...foundationCells].map((c) => c.split(',').map(Number) as [number, number]) },
    warnings,
  };
}

/** Warum steht eine Maschine? Fehlt ein Input, ist es "missingInput", sonst ist der Ausgang voll. */
/** Welche Zutaten fehlen einer stehenden Maschine? Gibt die fehlenden Items zurück (leer = Ausgang voll) */
function missingInputs(o: Obj, comp: (o: Obj, key: string) => Obj | undefined, recipe: string): string[] | null {
  const r = GD.recipes[recipe];
  if (!r) return null;
  const inv = inventoryItems(comp(o, 'mInputInventory'));
  return r.inputs.filter((i) => {
    const have = inv.find((s) => s.item === i.item)?.amount ?? 0;
    // Flüssigkeiten liegen im Inventar in Litern
    return have < i.amount * (GD.items[i.item]?.form === 'solid' ? 1 : 1000);
  }).map((i) => i.item);
}

/** Speicherdatum: Unix-Millisekunden (1.2) oder .NET-Ticks (ältere Saves) */
function parseSaveDate(v: unknown): string | null {
  if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'bigint') return null;
  try {
    const n = BigInt(v as string);
    const ms = n > 10n ** 15n ? Number(n / 10000n) - 62135596800000 : Number(n);
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  } catch {
    return null;
  }
}
