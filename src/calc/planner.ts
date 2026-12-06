/**
 * Produktionsplaner: baut ein lineares Programm aus Zielen, Rezepten und Vorräten,
 * löst es mit HiGHS und bereitet das Ergebnis für die Bauhilfe auf.
 *
 * Variablen (alle >= 0, Einheit "Gebäude bei 100 % Taktrate"):
 *   x_r   Gebäude mit Rezept r ohne Somersloops
 *   a_r   Gebäude mit Rezept r und vollen Somersloop-Plätzen (doppelte Ausgabe, 4-facher Strom)
 *   raw_i Rohstoffabbau von Item i pro Minute
 *   in_i  Nutzung vorhandener Überschüsse pro Minute (nach oben begrenzt)
 *   ex_i  Überschuss/Nebenprodukt pro Minute
 *   s     nur im Modus "maximieren": Vielfaches der Zielmengen
 *
 * Bilanz je Item: Σ out·(x + 2a) − Σ in·(x + a) + raw + in − ex = Bedarf
 */
import { GD, perMinute, recipePower, powerAt, isFluid, type Recipe } from './gamedata';
import { resourceWeight, MAX_CLOCK, PURITY_FACTOR, type Purity } from '../data/resources';

export type Objective = 'resources' | 'buildings' | 'power';

export interface PlanInput {
  /** Zielitems mit Rate pro Minute (im Modus maximieren: Verhältnis) */
  targets: { item: string; rate: number }[];
  mode: 'targets' | 'maximize';
  /** Vorhandene Mengen pro Minute (Überschüsse aus Fabriken oder vorgegebener Input) */
  inputs: { item: string; rate: number }[];
  objective: Objective;
  /** Erlaubte Rezepte (freigeschaltet) */
  recipes: string[];
  /** Verfügbare Somersloops für diesen Plan (0 = keine) */
  sloops: number;
  /** Power Shards zum Übertakten nutzen (Standard für alle Zeilen) */
  useShards: boolean;
  /** Abweichung je Rezeptzeile: true = mit Shards übertakten, false = ohne */
  shardOverrides?: Record<string, boolean>;
  /**
   * Somersloops je Rezeptzeile: 'full' = alle Gebäude der Zeile voll bestücken (zählt nicht gegen
   * das Budget in sloops), 'off' = keine. Fehlt der Eintrag, entscheidet der Planer im Rahmen von sloops.
   */
  sloopOverrides?: Record<string, 'full' | 'off'>;
  /** Erz-Umwandlung im Konverter erlauben (z. B. Bauxit aus Kupfererz) */
  allowOreConversion?: boolean;
  /** Auch noch nicht freigeschaltete Standardrezepte nutzen (für Pläne der nächsten Stufe) */
  includeLockedStandard?: boolean;
}

export interface LpSolution {
  status: string;
  objective: number;
  values: Record<string, number>;
}
export type LpSolver = (lp: string) => Promise<LpSolution>;

export interface BuildingGroup {
  /** Anzahl Gebäude mit Taktrate in Prozent und Somersloops pro Gebäude */
  count: number; clock: number; sloops: number; shards: number;
}
export interface RecipeLine {
  recipe: string; building: string;
  /** Gebäude-Äquivalente bei 100 % (Kommazahl) */
  machines: number;
  /** Davon ohne Somersloops und mit vollen Somersloops (Gebäude-Äquivalente bei 100 %) */
  plain: number;
  boosted: number;
  /** Diese Zeile wird mit Power Shards übertaktet */
  shards: boolean;
  /** Somersloop-Einstellung der Zeile und Plätze je Gebäude (0 = Gebäude kann keine aufnehmen) */
  sloopMode: 'auto' | 'full' | 'off';
  sloopSlots: number;
  groups: BuildingGroup[];
  power: number;
  inputs: { item: string; rate: number }[];
  outputs: { item: string; rate: number }[];
}
export interface RawLine {
  item: string; rate: number;
  /** Anzahl Extraktoren je Reinheit (bei 100 % und bei 250 %) */
  extractors: { building: string; purity: Purity; at100: number; at250: number }[];
}
export interface FlowEdge {
  from: string; to: string; item: string; rate: number;
  /** Benötigte Förderband- oder Rohrstufe für die Hauptleitung */
  transport: { id: string; count: number };
}
export interface PlanResult {
  ok: true;
  lines: RecipeLine[];
  raw: RawLine[];
  usedInputs: { item: string; rate: number }[];
  byproducts: { item: string; rate: number; usableIn: string[]; sinkable: boolean }[];
  outputs: { item: string; rate: number }[];
  power: { machines: number; extraction: number; total: number };
  buildings: { building: string; count: number }[];
  buildCost: { item: string; amount: number }[];
  sloopsUsed: number; shardsUsed: number;
  edges: FlowEdge[];
  /** Nur im Modus maximieren: erreichbares Vielfaches */
  scale: number;
}
export interface PlanFailure {
  ok: false;
  reason: 'unreachable' | 'infeasible' | 'empty';
  /** Items, die mit den erlaubten Rezepten nicht herstellbar sind */
  unreachable: string[];
  /** Gesperrte Rezepte, die das Problem lösen würden */
  lockedRecipes: string[];
}

const EPS = 1e-6;
const num = (v: number) => {
  if (!Number.isFinite(v)) throw new Error(`Ungültige Zahl im Modell: ${v}`);
  const s = Number(v.toPrecision(12)).toString();
  return s.includes('e') ? v.toFixed(12) : s;
};

/** Welche Items lassen sich aus Rohstoffen und Vorräten mit den Rezepten herstellen? */
export function reachableItems(recipeIds: string[], inputs: string[], allowRaw = true): Set<string> {
  const have = new Set<string>(inputs);
  if (allowRaw) for (const it of Object.values(GD.items)) if (it.raw) have.add(it.id);
  have.add('Desc_Water_C');
  const recipes = recipeIds.map((id) => GD.recipes[id]).filter(Boolean);
  let changed = true;
  while (changed) {
    changed = false;
    for (const r of recipes) {
      if (r.inputs.every((i) => have.has(i.item))) {
        for (const o of r.outputs) if (!have.has(o.item)) { have.add(o.item); changed = true; }
      }
    }
  }
  return have;
}

/** Ist das ein Konverter-Rezept, das einen Rohstoff aus einem anderen macht? */
export const isOreConversion = (r: Recipe) => r.building === 'Build_Converter_C' && r.outputs.some((o) => GD.items[o.item]?.raw);

/** Rezepte, die der Planer für diese Eingabe verwenden darf */
export function plannerRecipes(input: Pick<PlanInput, 'recipes' | 'allowOreConversion'>): Recipe[] {
  return [...new Set(input.recipes)]
    .map((id) => GD.recipes[id])
    .filter((r): r is Recipe => !!r && !r.plannerExcluded && (input.allowOreConversion || !isOreConversion(r)));
}

export function buildLp(input: PlanInput): { lp: string; vars: VarIndex } {
  const recipes = plannerRecipes(input);
  const vars: VarIndex = { x: [], a: [], raw: [], in: [], ex: [], zero: [] };
  const items = new Set<string>();
  for (const r of recipes) for (const a of [...r.inputs, ...r.outputs]) items.add(a.item);
  for (const t of input.targets) items.add(t.item);
  for (const i of input.inputs) items.add(i.item);

  const terms = new Map<string, string[]>(); // item -> Terme der Bilanzzeile
  const add = (item: string, coef: number, v: string) => {
    if (Math.abs(coef) < 1e-12) return;
    const list = terms.get(item) ?? [];
    list.push(`${coef >= 0 ? '+' : '-'} ${num(Math.abs(coef))} ${v}`);
    terms.set(item, list);
  };

  recipes.forEach((r, k) => {
    const pm = perMinute(r);
    const x = `x${k}`;
    vars.x.push({ name: x, recipe: r.id });
    for (const o of pm.outputs) add(o.item, o.rate, x);
    for (const i of pm.inputs) add(i.item, -i.rate, x);
    const slots = GD.buildings[r.building]?.sloopSlots ?? 0;
    const mode = input.sloopOverrides?.[r.id];
    if (slots > 0 && (mode === 'full' || (input.sloops > 0 && mode !== 'off'))) {
      const a = `a${k}`;
      vars.a.push({ name: a, recipe: r.id, slots, forced: mode === 'full' });
      if (mode === 'full') vars.zero.push(x);
      for (const o of pm.outputs) add(o.item, 2 * o.rate, a);
      for (const i of pm.inputs) add(i.item, -i.rate, a);
    }
  });

  const maximize = input.mode === 'maximize';
  const inputRate = new Map(input.inputs.map((i) => [i.item, i.rate]));
  let k = 0;
  for (const item of items) {
    const it = GD.items[item];
    if (it?.raw && (!maximize || item === 'Desc_Water_C')) {
      const v = `r${k}`; vars.raw.push({ name: v, item }); add(item, 1, v);
    }
    if (inputRate.has(item)) {
      const v = `i${k}`; vars.in.push({ name: v, item, max: inputRate.get(item)! }); add(item, 1, v);
    }
    const v = `e${k}`; vars.ex.push({ name: v, item }); add(item, -1, v);
    k++;
  }

  // Zielfunktion
  const obj: string[] = [];
  const pushObj = (coef: number, v: string) => { if (coef !== 0) obj.push(`${coef >= 0 ? '+' : '-'} ${num(Math.abs(coef))} ${v}`); };
  const rawCost = (item: string) => resourceWeight(item);
  for (const v of vars.raw) {
    const w = rawCost(v.item);
    if (input.objective === 'resources') pushObj(w, v.name);
    else if (input.objective === 'buildings') pushObj(w * 1e-3 + extractorCost(v.item), v.name);
    else pushObj(w * 1e-3 + extractionPowerPerUnit(v.item), v.name);
  }
  for (const v of vars.x) {
    const r = GD.recipes[v.recipe];
    if (input.objective === 'resources') pushObj(1e-3, v.name);
    else if (input.objective === 'buildings') pushObj(1, v.name);
    else pushObj(recipePower(r) + 1e-3, v.name);
  }
  for (const v of vars.a) {
    const r = GD.recipes[v.recipe];
    if (input.objective === 'resources') pushObj(1e-3, v.name);
    else if (input.objective === 'buildings') pushObj(1, v.name);
    else pushObj(powerAt(r, 1, 2) + 1e-3, v.name);
  }
  // Überschüsse leicht bestrafen, damit nichts unnötig produziert wird
  for (const v of vars.ex) pushObj(1e-6, v.name);
  // Vorhandene Überschüsse bevorzugt nutzen
  for (const v of vars.in) pushObj(-1e-7, v.name);
  if (maximize) obj.push('- 1000 s');

  const lines: string[] = ['Minimize', ` obj: ${obj.join(' ') || '0 s'}`, 'Subject To'];
  const demand = new Map<string, number>();
  for (const t of input.targets) demand.set(t.item, (demand.get(t.item) ?? 0) + t.rate);
  let row = 0;
  for (const item of items) {
    const t = terms.get(item) ?? [];
    const d = demand.get(item) ?? 0;
    if (maximize && d > 0) lines.push(` b${row++}: ${t.join(' ')} - ${num(d)} s = 0`);
    else lines.push(` b${row++}: ${t.join(' ') || '0 s'} = ${num(d)}`);
  }
  // Budget gilt nur für die Zeilen, die der Planer selbst bestücken darf
  const budgeted = vars.a.filter((v) => !v.forced);
  if (budgeted.length > 0) {
    lines.push(` sloops: ${budgeted.map((v) => `+ ${v.slots} ${v.name}`).join(' ')} <= ${num(input.sloops)}`);
  }
  lines.push('Bounds');
  for (const v of vars.zero) lines.push(` ${v} = 0`);
  for (const v of vars.in) lines.push(` 0 <= ${v.name} <= ${num(v.max)}`);
  if (maximize) lines.push(' 0 <= s <= 1000000');
  else lines.push(' s = 0');
  lines.push('End');
  return { lp: lines.join('\n'), vars };
}

interface VarIndex {
  x: { name: string; recipe: string }[];
  a: { name: string; recipe: string; slots: number; forced: boolean }[];
  /** Variablen, die 0 sein müssen (Zeilen, die nur mit Somersloops laufen sollen) */
  zero: string[];
  raw: { name: string; item: string }[];
  in: { name: string; item: string; max: number }[];
  ex: { name: string; item: string }[];
}

/** Bestes Extraktionsgebäude für einen Rohstoff (höchste Rate) */
export function bestExtractor(item: string) {
  return Object.values(GD.buildings)
    .filter((b) => (b.kind === 'extractor' || b.kind === 'well') && (b.allowedResources?.includes(item) || (b.allowedResources?.length === 0 && !isFluid(item))))
    .filter((b) => !(item === 'Desc_LiquidOil_C' && b.kind === 'well') && !(item === 'Desc_Water_C' && b.kind === 'well'))
    .sort((a, b) => (b.extractPerMin ?? 0) - (a.extractPerMin ?? 0))[0];
}
const extractorCost = (item: string) => {
  const b = bestExtractor(item);
  return b?.extractPerMin ? 1 / b.extractPerMin : 0;
};
const extractionPowerPerUnit = (item: string) => {
  const b = bestExtractor(item);
  if (!b?.extractPerMin) return 0;
  // Brunnen: 150 MW Druckerzeuger für bis zu 8 Satelliten, grob pro Einheit umgelegt
  const p = b.kind === 'well' ? 150 / 6 : b.power;
  return p / b.extractPerMin;
};

/** Löst den Plan. Liefert Ergebnis oder verständliche Begründung, warum es nicht geht. */
export async function solvePlan(input: PlanInput, solve: LpSolver): Promise<PlanResult | PlanFailure> {
  const targets = input.targets.filter((t) => t.rate > 0);
  if (targets.length === 0) return { ok: false, reason: 'empty', unreachable: [], lockedRecipes: [] };
  const allowedIds = plannerRecipes(input).map((r) => r.id);
  const reach = reachableItems(allowedIds, input.inputs.map((i) => i.item), input.mode !== 'maximize');
  const unreachable = targets.map((t) => t.item).filter((i) => !reach.has(i));
  if (unreachable.length > 0) {
    return { ok: false, reason: 'unreachable', unreachable, lockedRecipes: findLockedHelpers(input, unreachable) };
  }
  const { lp, vars } = buildLp({ ...input, targets });
  const sol = await solve(lp);
  if (sol.status !== 'Optimal') return { ok: false, reason: 'infeasible', unreachable: [], lockedRecipes: [] };
  return interpret(input, vars, sol);
}

function findLockedHelpers(input: PlanInput, unreachable: string[]): string[] {
  const all = Object.values(GD.recipes).filter((r) => !r.plannerExcluded).map((r) => r.id);
  const current = plannerRecipes(input).map((r) => r.id);
  const allowed = new Set(current);
  const helpers: string[] = [];
  for (const id of all) {
    if (allowed.has(id)) continue;
    const reach = reachableItems([...current, id], input.inputs.map((i) => i.item), input.mode !== 'maximize');
    if (unreachable.some((u) => reach.has(u))) helpers.push(id);
  }
  return helpers;
}

function interpret(input: PlanInput, vars: VarIndex, sol: LpSolution): PlanResult {
  const val = (n: string) => Math.max(0, sol.values[n] ?? 0);
  const scale = input.mode === 'maximize' ? val('s') : 1;
  let shardsUsed = 0;
  let sloopsUsed = 0;
  const lines: RecipeLine[] = [];
  const byRecipe = new Map<string, { x: number; a: number; slots: number }>();
  for (const v of vars.x) byRecipe.set(v.recipe, { x: val(v.name), a: 0, slots: 0 });
  for (const v of vars.a) {
    const e = byRecipe.get(v.recipe)!;
    e.a = val(v.name); e.slots = v.slots;
  }
  for (const [id, { x, a, slots }] of byRecipe) {
    if (x < EPS && a < EPS) continue;
    const r = GD.recipes[id];
    const pm = perMinute(r);
    const groups: BuildingGroup[] = [];
    let power = 0;
    const useShards = input.shardOverrides?.[id] ?? input.useShards;
    // Gebäude mit Somersloops: volle Plätze, Rest über Taktrate. Mit Shards lassen sie sich
    // zusätzlich übertakten (wie im Spiel), dann braucht es weniger Gebäude und Somersloops.
    if (a > EPS) {
      for (const grp of splitClock(a, useShards)) {
        groups.push({ ...grp, sloops: slots });
        sloopsUsed += grp.count * slots;
        shardsUsed += grp.count * grp.shards;
        power += grp.count * powerAt(r, grp.clock / 100, 2);
      }
    }
    if (x > EPS) {
      for (const grp of splitClock(x, useShards)) {
        groups.push({ ...grp, sloops: 0 });
        shardsUsed += grp.count * grp.shards;
        power += grp.count * powerAt(r, grp.clock / 100, 1);
      }
    }
    lines.push({
      recipe: id, building: r.building, machines: x + a, plain: x, boosted: a, shards: useShards, groups, power,
      sloopMode: input.sloopOverrides?.[id] ?? 'auto', sloopSlots: GD.buildings[r.building]?.sloopSlots ?? 0,
      inputs: pm.inputs.map((i) => ({ item: i.item, rate: i.rate * (x + a) })),
      outputs: pm.outputs.map((o) => ({ item: o.item, rate: o.rate * (x + 2 * a) })),
    });
  }
  lines.sort((p, q) => depthOf(q.recipe) - depthOf(p.recipe));

  const raw: RawLine[] = vars.raw
    .map((v) => ({ item: v.item, rate: val(v.name) }))
    .filter((r) => r.rate > EPS)
    .map((r) => ({ ...r, extractors: extractorTable(r.item, r.rate) }))
    .sort((p, q) => q.rate - p.rate);
  const usedInputs = vars.in.map((v) => ({ item: v.item, rate: val(v.name) })).filter((r) => r.rate > EPS);

  const targetSet = new Set(input.targets.map((t) => t.item));
  const allowed = new Set(input.recipes);
  const excess = vars.ex.map((v) => ({ item: v.item, rate: val(v.name) })).filter((e) => e.rate > 1e-4);
  const byproducts = excess
    .filter((e) => !targetSet.has(e.item))
    .map((e) => ({
      ...e,
      usableIn: Object.values(GD.recipes).filter((r) => allowed.has(r.id) && r.inputs.some((i) => i.item === e.item)).map((r) => r.id),
      sinkable: (GD.items[e.item]?.sink ?? 0) > 0 && !isFluid(e.item),
    }));
  const outputs = input.targets.map((t) => ({ item: t.item, rate: t.rate * scale + (excess.find((e) => e.item === t.item)?.rate ?? 0) }));

  const machinePower = lines.reduce((s, l) => s + l.power, 0);
  const extractionPower = raw.reduce((s, r) => s + r.rate * extractionPowerPerUnit(r.item), 0);

  const buildingCount = new Map<string, number>();
  for (const l of lines) buildingCount.set(l.building, (buildingCount.get(l.building) ?? 0) + l.groups.reduce((s, g) => s + g.count, 0));
  for (const r of raw) {
    const ex = r.extractors.find((e) => e.purity === 'normal');
    if (ex) buildingCount.set(ex.building, (buildingCount.get(ex.building) ?? 0) + ex.at100);
  }
  const buildings = [...buildingCount].map(([building, count]) => ({ building, count })).sort((p, q) => q.count - p.count);
  const cost = new Map<string, number>();
  for (const { building, count } of buildings) {
    for (const c of GD.buildings[building]?.buildCost ?? []) cost.set(c.item, (cost.get(c.item) ?? 0) + c.amount * count);
  }

  return {
    ok: true, lines, raw, usedInputs, byproducts, outputs,
    power: { machines: machinePower, extraction: extractionPower, total: machinePower + extractionPower },
    buildings,
    buildCost: [...cost].map(([item, amount]) => ({ item, amount })).sort((p, q) => q.amount - p.amount),
    sloopsUsed, shardsUsed, edges: buildEdges(lines, raw, usedInputs, outputs), scale,
  };
}

/**
 * Teilt n Gebäude-Äquivalente in konkrete Gebäude auf.
 * Ohne Shards: so viele wie nötig bei 100 %, eines mit Resttakt.
 * Mit Shards: möglichst wenige Gebäude, alle gleich übertaktet (max. 250 %).
 */
export function splitClock(n: number, useShards: boolean): { count: number; clock: number; shards: number }[] {
  const r4 = (v: number) => Math.round(v * 10000) / 10000; // Spiel erlaubt 4 Nachkommastellen in Prozent
  if (n < EPS) return [];
  if (useShards) {
    const count = Math.ceil(n / MAX_CLOCK - 1e-9);
    const clock = r4((n / count) * 100);
    return [{ count, clock, shards: shardsFor(clock / 100) }];
  }
  const full = Math.floor(n + 1e-9);
  const rest = n - full;
  const out: { count: number; clock: number; shards: number }[] = [];
  if (full > 0) out.push({ count: full, clock: 100, shards: 0 });
  if (rest > 1e-4) out.push({ count: 1, clock: r4(rest * 100), shards: 0 });
  return out;
}
export const shardsFor = (clock: number) => (clock <= 1 + 1e-9 ? 0 : Math.min(3, Math.ceil((clock - 1) / 0.5 - 1e-9)));

export function extractorTable(item: string, rate: number) {
  const b = bestExtractor(item);
  if (!b?.extractPerMin) return [];
  return (['impure', 'normal', 'pure'] as Purity[]).map((purity) => {
    const per = b.extractPerMin! * PURITY_FACTOR[purity];
    return { building: b.id, purity, at100: Math.ceil(rate / per - 1e-9), at250: Math.ceil(rate / (per * MAX_CLOCK) - 1e-9) };
  });
}

/** Grobe Stufe eines Rezepts (Sink-Punkte der Ausgabe) – sortiert Endprodukte nach oben */
function depthOf(recipeId: string): number {
  const r = GD.recipes[recipeId];
  return r ? Math.max(...r.outputs.map((o) => GD.items[o.item]?.sink ?? 0)) : 0;
}

/** Item-Flüsse zwischen Rezepten, proportional aufgeteilt, mit Förderband-/Rohrstufe */
export function buildEdges(
  lines: RecipeLine[], raw: { item: string; rate: number }[], inputs: { item: string; rate: number }[], outputs: { item: string; rate: number }[],
): FlowEdge[] {
  const producers = new Map<string, { node: string; rate: number }[]>();
  const consumers = new Map<string, { node: string; rate: number }[]>();
  const push = (m: typeof producers, item: string, node: string, rate: number) => {
    if (rate < EPS) return;
    const l = m.get(item) ?? []; l.push({ node, rate }); m.set(item, l);
  };
  for (const r of raw) push(producers, r.item, `raw:${r.item}`, r.rate);
  for (const i of inputs) push(producers, i.item, `in:${i.item}`, i.rate);
  for (const l of lines) {
    for (const o of l.outputs) push(producers, o.item, `recipe:${l.recipe}`, o.rate);
    for (const i of l.inputs) push(consumers, i.item, `recipe:${l.recipe}`, i.rate);
  }
  for (const o of outputs) push(consumers, o.item, `out:${o.item}`, o.rate);
  const edges: FlowEdge[] = [];
  for (const [item, cons] of consumers) {
    const prods = producers.get(item) ?? [];
    const total = prods.reduce((s, p) => s + p.rate, 0);
    if (total < EPS) continue;
    for (const p of prods) {
      for (const c of cons) {
        const rate = (p.rate / total) * c.rate;
        if (rate > 1e-3 && p.node !== c.node) edges.push({ from: p.node, to: c.node, item, rate, transport: transportFor(item, rate) });
      }
    }
  }
  return edges;
}

export function transportFor(item: string, rate: number): { id: string; count: number } {
  const list = isFluid(item) ? GD.pipes : GD.belts;
  const best = list.find((t) => t.rate >= rate - 1e-6);
  if (best) return { id: best.id, count: 1 };
  const top = list[list.length - 1];
  return { id: top.id, count: Math.ceil(rate / top.rate - 1e-9) };
}
