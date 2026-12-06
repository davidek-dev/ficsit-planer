/**
 * Leitet aus einem Snapshot Produktion, Verbrauch und Bestand pro Item ab.
 * Grundlage: Nennrate des Rezepts × Taktrate × Somersloop-Verstärkung × Produktivität
 * der letzten 5 Minuten (aus dem Spielstand). Pausierte Maschinen zählen nicht.
 */
import { GD, perMinute } from '../calc/gamedata';
import { PURITY_FACTOR } from '../data/resources';
import { PHASES } from '../data/phases';
import type { Machine, Snapshot } from '../shared/snapshot';

export interface ItemBalance { item: string; produced: number; consumed: number; net: number; stock: number }

const ACTIVE = new Set(['running', 'missingInput', 'outputFull', 'unknown']);

/** Somersloop-Verstärkung: 1 + eingesetzte / mögliche Plätze */
export function boostOf(m: Pick<Machine, 'building' | 'sloops'>): number {
  const slots = GD.buildings[m.building]?.sloopSlots ?? 0;
  return slots > 0 ? 1 + Math.min(m.sloops, slots) / slots : 1;
}

export function machineFlows(m: Machine) {
  const r = m.recipe ? GD.recipes[m.recipe] : undefined;
  if (!r) return { inputs: [], outputs: [] };
  const pm = perMinute(r);
  const boost = boostOf(m);
  return {
    inputs: pm.inputs.map((i) => ({ item: i.item, rate: i.rate * m.clock })),
    outputs: pm.outputs.map((o) => ({ item: o.item, rate: o.rate * m.clock * boost })),
  };
}

export function itemBalances(s: Snapshot): ItemBalance[] {
  const map = new Map<string, ItemBalance>();
  const get = (item: string) => {
    let b = map.get(item);
    if (!b) { b = { item, produced: 0, consumed: 0, net: 0, stock: 0 }; map.set(item, b); }
    return b;
  };
  for (const m of s.machines) {
    if (!ACTIVE.has(m.status)) continue;
    const f = machineFlows(m);
    // Ohne Messwert hat die Maschine in den letzten Minuten nichts hergestellt
    const p = m.productivity ?? 0;
    for (const i of f.inputs) get(i.item).consumed += i.rate * p;
    for (const o of f.outputs) get(o.item).produced += o.rate * p;
  }
  for (const e of s.extractors) {
    if (!e.item || !ACTIVE.has(e.status)) continue;
    const per = GD.buildings[e.building]?.extractPerMin ?? 0;
    get(e.item).produced += per * PURITY_FACTOR[e.purity ?? 'normal'] * e.clock * (e.productivity ?? 0);
  }
  // Generatoren verbrennen nur so viel, wie das Netz gerade abnimmt: Brennstoff mit der Auslastung gewichten
  const load = new Map(s.circuits.map((c) => { const cap = c.production + (c.boost ?? 0); return [c.id, cap > 0 ? Math.min(1, c.consumption / cap) : 0]; }));
  for (const g of s.generators) {
    if (!g.fuel) continue;
    const factor = g.circuit !== undefined ? load.get(g.circuit) ?? 1 : 1;
    const energy = GD.items[g.fuel]?.energy ?? 0; // MJ pro Stück, bei Flüssigkeiten pro Liter
    const isFluid = GD.items[g.fuel]?.form !== 'solid';
    if (energy > 0 && g.power > 0) get(g.fuel).consumed += ((g.power * 60) / (isFluid ? energy * 1000 : energy)) * factor;
  }
  for (const st of s.storage) get(st.item).stock += st.amount;
  for (const b of map.values()) b.net = b.produced - b.consumed;
  return [...map.values()].filter((b) => GD.items[b.item]);
}

export interface ElevatorStatus {
  phase: number;
  done: boolean;
  parts: { item: string; required: number; delivered: number; stock: number; rate: number; remaining: number; minutes: number }[];
  progress: number;
  /** Restzeit in Spielminuten bis alle Teile vorhanden sind (Infinity, wenn ein Teil nicht produziert wird) */
  minutes: number;
}

export function elevatorStatus(s: Snapshot, balances: ItemBalance[]): ElevatorStatus {
  const phase = PHASES.find((p) => p.phase === s.elevator.phase);
  if (!phase) return { phase: s.elevator.phase, done: true, parts: [], progress: 1, minutes: 0 };
  const parts = phase.cost.map((c) => {
    const delivered = s.elevator.delivered.find((d) => d.item === c.item)?.amount ?? 0;
    const bal = balances.find((b) => b.item === c.item);
    const stock = bal?.stock ?? 0;
    const rate = Math.max(0, bal?.net ?? 0);
    const remaining = Math.max(0, c.amount - delivered - stock);
    return { item: c.item, required: c.amount, delivered, stock, rate, remaining, minutes: remaining === 0 ? 0 : rate > 0 ? remaining / rate : Infinity };
  });
  const progress = parts.reduce((a, p) => a + Math.min(p.required, p.delivered + p.stock) / p.required, 0) / parts.length;
  return { phase: phase.phase, done: false, parts, progress, minutes: Math.max(...parts.map((p) => p.minutes)) };
}

export interface GridSummary { id: number; production: number; boost: number; consumption: number; capacity: number; fuseTripped: boolean }
export function powerSummary(s: Snapshot) {
  const grids: GridSummary[] = s.circuits
    .filter((c) => c.production > 0 || c.consumption > 0)
    .map((c) => ({ id: c.id, production: c.production + (c.boost ?? 0), boost: c.boost ?? 0, consumption: c.consumption, capacity: c.batteryCapacity, fuseTripped: c.fuseTripped }))
    .sort((a, b) => b.consumption - a.consumption);
  return {
    production: grids.reduce((a, g) => a + g.production, 0),
    consumption: grids.reduce((a, g) => a + g.consumption, 0),
    capacity: grids.reduce((a, g) => a + g.capacity, 0),
    boost: grids.reduce((a, g) => a + g.boost, 0),
    grids,
  };
}
