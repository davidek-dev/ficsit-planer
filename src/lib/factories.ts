/**
 * Fabriken aus dem Snapshot: Gebäude werden nach Nähe gruppiert (alles, was weniger als
 * LINK_M Meter voneinander entfernt steht, gehört zusammen). Danach werden die Änderungen
 * der Gruppe angewendet (Namen, Status, Umzuordnungen) und Kennzahlen berechnet.
 */
import { GD, itemName, perMinute, powerAt } from '../calc/gamedata';
import { PURITY_FACTOR } from '../data/resources';
import type { FactoryOverrides } from '../shared/factories';
import type { FactoryStatus } from '../shared/plan';
import type { Extractor, Machine, Snapshot } from '../shared/snapshot';
import { boostOf } from './production';

/** Maximaler Abstand in Metern, damit zwei Gebäude zur selben Fabrik gehören */
export const LINK_M = 40;

export interface FactoryFlow { item: string; rate: number }
export interface Shortage { item: string; missing: number; machines: number }

export interface Factory {
  key: string;
  name: string;
  autoName: string;
  status: FactoryStatus;
  custom: boolean;
  machines: Machine[];
  extractors: Extractor[];
  center: { x: number; y: number };
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  /** Netto-Bilanz je Item innerhalb der Fabrik (Ø letzte 5 Minuten) */
  inputs: FactoryFlow[];
  outputs: FactoryFlow[];
  power: number;
  /** durchschnittliche Produktivität der Maschinen (0..1) */
  utilization: number;
  stopped: { missingInput: number; outputFull: number; other: number };
  shortages: Shortage[];
  planId?: string;
}

type Node = { id: string; x: number; y: number; m?: Machine; e?: Extractor };

/** Gruppierung per Union-Find über ein Raster (schnell auch bei tausenden Gebäuden) */
export function clusterBuildings(snapshot: Snapshot, linkM = LINK_M): Node[][] {
  const nodes: Node[] = [
    ...snapshot.machines.map((m) => ({ id: m.id, x: m.pos.x, y: m.pos.y, m })),
    ...snapshot.extractors.map((e) => ({ id: e.id, x: e.pos.x, y: e.pos.y, e })),
  ];
  const parent = nodes.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a: number, b: number) => { const ra = find(a); const rb = find(b); if (ra !== rb) parent[ra] = rb; };
  const grid = new Map<string, number[]>();
  const cell = (v: number) => Math.floor(v / linkM);
  nodes.forEach((n, i) => {
    const k = `${cell(n.x)},${cell(n.y)}`;
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(i);
  });
  nodes.forEach((n, i) => {
    const cx = cell(n.x);
    const cy = cell(n.y);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const j of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
        if (j <= i) continue;
        const o = nodes[j];
        if ((o.x - n.x) ** 2 + (o.y - n.y) ** 2 <= linkM * linkM) union(i, j);
      }
    }
  });
  const groups = new Map<number, Node[]>();
  nodes.forEach((n, i) => {
    const r = find(i);
    (groups.get(r) ?? groups.set(r, []).get(r)!).push(n);
  });
  return [...groups.values()];
}

/** Stabiler Schlüssel einer automatischen Fabrik: kleinste Gebäude-ID der Gruppe */
const keyOf = (group: Node[]) => `auto:${group.map((n) => n.id).sort()[0]}`;

function nominalFlows(m: Machine) {
  const r = m.recipe ? GD.recipes[m.recipe] : undefined;
  if (!r) return { inputs: [], outputs: [] };
  const pm = perMinute(r);
  const boost = boostOf(m);
  return {
    inputs: pm.inputs.map((i) => ({ item: i.item, rate: i.rate * m.clock })),
    outputs: pm.outputs.map((o) => ({ item: o.item, rate: o.rate * m.clock * boost })),
  };
}

export function buildFactories(snapshot: Snapshot, overrides: FactoryOverrides): Factory[] {
  const groups = clusterBuildings(snapshot);
  // Automatische Zuordnung Gebäude -> Schlüssel, dann Umzuordnungen anwenden
  const memberOf = new Map<string, string>();
  const autoKeys = new Set<string>();
  for (const g of groups) {
    const key = keyOf(g);
    autoKeys.add(key);
    for (const n of g) memberOf.set(n.id, key);
  }
  const customKeys = new Set(overrides.custom.map((c) => c.key));
  for (const [id, key] of Object.entries(overrides.assign)) {
    if (memberOf.has(id) && (autoKeys.has(key) || customKeys.has(key))) memberOf.set(id, key);
  }
  const buckets = new Map<string, { machines: Machine[]; extractors: Extractor[] }>();
  const bucket = (k: string) => buckets.get(k) ?? buckets.set(k, { machines: [], extractors: [] }).get(k)!;
  for (const m of snapshot.machines) bucket(memberOf.get(m.id)!).machines.push(m);
  for (const e of snapshot.extractors) bucket(memberOf.get(e.id)!).extractors.push(e);
  for (const c of overrides.custom) bucket(c.key);

  const factories: Factory[] = [];
  for (const [key, b] of buckets) {
    const custom = customKeys.has(key);
    if (!custom && b.machines.length === 0 && b.extractors.length === 0) continue;
    factories.push(summarize(key, b.machines, b.extractors, overrides, custom));
  }
  factories.sort((a, b) => b.machines.length + b.extractors.length - (a.machines.length + a.extractors.length));
  // Gleiche automatische Namen durchnummerieren
  const seen = new Map<string, number>();
  for (const f of factories) {
    const n = (seen.get(f.autoName) ?? 0) + 1;
    seen.set(f.autoName, n);
    if (n > 1) {
      f.autoName = `${f.autoName} ${n}`;
      if (!overrides.names[f.key] && !f.custom) f.name = f.autoName;
    }
  }
  return factories;
}

function summarize(key: string, machines: Machine[], extractors: Extractor[], ov: FactoryOverrides, custom: boolean): Factory {
  const net = new Map<string, number>();
  const add = (item: string, v: number) => net.set(item, (net.get(item) ?? 0) + v);
  // Soll-Bilanz (alle Maschinen bei voller Produktivität) – bestimmt den Namen der Fabrik
  const nominal = new Map<string, number>();
  const addNominal = (item: string, v: number) => nominal.set(item, (nominal.get(item) ?? 0) + v);
  let power = 0;
  let prodSum = 0;
  let prodCount = 0;
  const stopped = { missingInput: 0, outputFull: 0, other: 0 };
  const shortage = new Map<string, Shortage>();
  for (const m of machines) {
    const p = m.status === 'paused' || m.status === 'noRecipe' ? 0 : m.productivity ?? 1;
    const f = nominalFlows(m);
    for (const i of f.inputs) { add(i.item, -i.rate * p); addNominal(i.item, -i.rate); }
    for (const o of f.outputs) { add(o.item, o.rate * p); addNominal(o.item, o.rate); }
    const r = m.recipe ? GD.recipes[m.recipe] : undefined;
    if (r) power += powerAt(r, m.clock, boostOf(m)) * p;
    if (m.productivity !== undefined) { prodSum += m.productivity; prodCount++; }
    if (m.status === 'missingInput') {
      stopped.missingInput++;
      // Was fehlt: Solldurchsatz minus tatsächlicher Durchsatz der hungrigen Maschine
      for (const i of f.inputs) {
        const s = shortage.get(i.item) ?? { item: i.item, missing: 0, machines: 0 };
        s.missing += i.rate * (1 - p);
        s.machines++;
        shortage.set(i.item, s);
      }
    } else if (m.status === 'outputFull') stopped.outputFull++;
    else if (m.status !== 'running' && m.status !== 'unknown') stopped.other++;
  }
  for (const e of extractors) {
    if (!e.item) continue;
    const b = GD.buildings[e.building];
    add(e.item, (b?.extractPerMin ?? 0) * PURITY_FACTOR[e.purity] * e.clock * (e.productivity ?? 1));
    if (b?.kind !== 'well') power += (b?.power ?? 0) * Math.pow(e.clock, b?.powerExponent ?? 1.321929) * (e.productivity ?? 1);
  }
  const flows = [...net].map(([item, rate]) => ({ item, rate })).filter((f) => Math.abs(f.rate) > 0.05 && GD.items[f.item]);
  const outputs = flows.filter((f) => f.rate > 0).sort((a, b) => (GD.items[b.item].sink * b.rate) - (GD.items[a.item].sink * a.rate));
  const inputs = flows.filter((f) => f.rate < 0).map((f) => ({ item: f.item, rate: -f.rate })).sort((a, b) => b.rate - a.rate);
  const pts = [...machines.map((m) => m.pos), ...extractors.map((e) => e.pos)];
  const bounds = pts.length
    ? { minX: Math.min(...pts.map((p) => p.x)), minY: Math.min(...pts.map((p) => p.y)), maxX: Math.max(...pts.map((p) => p.x)), maxY: Math.max(...pts.map((p) => p.y)) }
    : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  const center = pts.length ? { x: pts.reduce((a, p) => a + p.x, 0) / pts.length, y: pts.reduce((a, p) => a + p.y, 0) / pts.length } : { x: 0, y: 0 };
  const nominalOut = [...nominal].filter(([item, r]) => r > 0.05 && GD.items[item])
    .map(([item, rate]) => ({ item, rate })).sort((a, b) => GD.items[b.item].sink * b.rate - GD.items[a.item].sink * a.rate);
  const autoName = autoNameOf(machines, extractors, nominalOut);
  const customName = ov.custom.find((c) => c.key === key)?.name;
  return {
    key, name: ov.names[key] ?? customName ?? autoName, autoName, status: ov.status[key] ?? 'done', custom,
    machines, extractors, center, bounds, inputs, outputs, power,
    utilization: prodCount ? prodSum / prodCount : 0, stopped,
    shortages: [...shortage.values()].filter((s) => s.missing > 0.05).sort((a, b) => b.missing - a.missing),
    planId: ov.plans[key],
  };
}

/** Name nach dem wertvollsten Produkt, z. B. "Computer-Fabrik" oder "Eisenerz-Abbau" */
function autoNameOf(machines: Machine[], extractors: Extractor[], outputs: FactoryFlow[]): string {
  if (machines.length === 0 && extractors.length > 0) {
    const item = extractors.find((e) => e.item)?.item;
    return item ? `${itemName(item)}-Abbau` : 'Abbau';
  }
  const top = outputs[0]?.item
    ?? machines.map((m) => (m.recipe ? GD.recipes[m.recipe]?.outputs[0]?.item : undefined)).find(Boolean);
  return top ? `${itemName(top)}-Fabrik` : 'Fabrik';
}
