/**
 * Plan vs. Ist: vergleicht die Rezeptzeilen eines Plans mit den Maschinen im Spielstand.
 */
import { GD, perMinute } from '../calc/gamedata';
import type { PlanResult } from '../calc/planner';
import { boostOf } from '../lib/production';
import type { Machine } from '../shared/snapshot';

export type CompareState = 'missing' | 'partial' | 'built' | 'underperforming';

export interface CompareLine {
  recipe: string;
  item: string;
  planned: { buildings: number; rate: number };
  /** Nennleistung der gebauten Maschinen und tatsächliche Leistung (Ø 5 Minuten) */
  actual: { buildings: number; rate: number; effective: number };
  state: CompareState;
  /** Andere Rezepte für dasselbe Item, die tatsächlich laufen */
  alternatives: { recipe: string; buildings: number; rate: number }[];
}

export interface CompareResult {
  lines: CompareLine[];
  targets: { item: string; planned: number; actual: number }[];
  builtShare: number;
  plannedBuildings: number;
  actualBuildings: number;
}

const mainOutput = (recipe: string) => GD.recipes[recipe]?.outputs[0]?.item ?? '';

export function comparePlan(result: PlanResult, machines: Machine[]): CompareResult {
  // Ist-Werte je Rezept
  const byRecipe = new Map<string, { buildings: number; rate: number; effective: number }>();
  for (const m of machines) {
    if (!m.recipe || !GD.recipes[m.recipe]) continue;
    const item = mainOutput(m.recipe);
    const out = perMinute(GD.recipes[m.recipe]).outputs.find((o) => o.item === item)?.rate ?? 0;
    const nominal = out * m.clock * boostOf(m);
    const e = byRecipe.get(m.recipe) ?? { buildings: 0, rate: 0, effective: 0 };
    e.buildings++;
    e.rate += nominal;
    e.effective += m.status === 'paused' ? 0 : nominal * (m.productivity ?? 1);
    byRecipe.set(m.recipe, e);
  }
  const planned = new Set(result.lines.map((l) => l.recipe));

  const lines: CompareLine[] = result.lines.map((l) => {
    const item = mainOutput(l.recipe);
    const pRate = l.outputs.find((o) => o.item === item)?.rate ?? 0;
    const a = byRecipe.get(l.recipe) ?? { buildings: 0, rate: 0, effective: 0 };
    let state: CompareState = 'missing';
    if (a.buildings > 0) state = a.rate >= pRate * 0.95 ? (a.effective >= pRate * 0.8 ? 'built' : 'underperforming') : 'partial';
    const alternatives = [...byRecipe]
      .filter(([r]) => r !== l.recipe && !planned.has(r) && mainOutput(r) === item)
      .map(([recipe, v]) => ({ recipe, buildings: v.buildings, rate: v.rate }));
    return {
      recipe: l.recipe, item,
      planned: { buildings: l.groups.reduce((s, g) => s + g.count, 0), rate: pRate },
      actual: a, state, alternatives,
    };
  });

  // Zielraten: tatsächlich produzierte Menge der Zielitems
  const targets = result.outputs.map((o) => {
    let actual = 0;
    for (const m of machines) {
      if (!m.recipe || m.status === 'paused') continue;
      const r = GD.recipes[m.recipe];
      const out = r ? perMinute(r).outputs.find((x) => x.item === o.item) : undefined;
      if (out) actual += out.rate * m.clock * boostOf(m) * (m.productivity ?? 1);
    }
    return { item: o.item, planned: o.rate, actual };
  });

  const plannedBuildings = lines.reduce((s, l) => s + l.planned.buildings, 0);
  const actualBuildings = lines.reduce((s, l) => s + Math.min(l.actual.buildings, l.planned.buildings), 0);
  const builtShare = lines.reduce((s, l) => s + Math.min(1, l.planned.rate > 0 ? l.actual.rate / l.planned.rate : 1), 0) / Math.max(1, lines.length);
  return { lines, targets, builtShare, plannedBuildings, actualBuildings };
}
