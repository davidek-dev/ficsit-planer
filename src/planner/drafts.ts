/**
 * Erzeugen neuer Pläne und Vorlagen.
 */
import { defaultRecipeIds, GD } from '../calc/gamedata';
import type { PlanInput, PlanResult } from '../calc/planner';
import { KNOWN_ALTERNATES, PHASE5_IMPORT } from '../data/group';
import { DEFAULT_CURRENT_PHASE, PHASES } from '../data/phases';
import { resourceWeight } from '../data/resources';
import type { ItemBalance } from '../lib/production';
import type { SavedPlan } from '../shared/plan';
import type { Snapshot } from '../shared/snapshot';

export const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Freigeschaltete Rezepte: aus dem Spielstand, sonst Standardrezepte plus bekannte Alternativen */
export function unlockedRecipes(snapshot: Snapshot | null | undefined): string[] {
  if (snapshot && snapshot.unlockedRecipes.length > 0) {
    return snapshot.unlockedRecipes.filter((id) => GD.recipes[id] && !GD.recipes[id].plannerExcluded);
  }
  return [...defaultRecipeIds(), ...KNOWN_ALTERNATES];
}

export const defaultInput = (recipes: string[]): PlanInput => ({
  targets: [], mode: 'targets', inputs: [], objective: 'resources', recipes, sloops: 0, useShards: false, allowOreConversion: false,
});

export function emptyPlan(recipes: string[], createdBy: string): SavedPlan {
  const now = new Date().toISOString();
  return {
    id: newId(), name: 'Neuer Plan', note: '', status: 'planned', createdBy, createdAt: now, updatedAt: now, updatedBy: createdBy,
    input: defaultInput(recipes), checklist: {},
  };
}

/** Was fehlt noch für die aktuelle Aufzugphase (nach Lieferung und Lagerbestand)? */
export function phaseRemaining(snapshot: Snapshot | null | undefined, balances: ItemBalance[], phaseNo?: number) {
  const phase = PHASES.find((p) => p.phase === (phaseNo ?? snapshot?.elevator.phase ?? DEFAULT_CURRENT_PHASE)) ?? PHASES[PHASES.length - 1];
  return {
    phase,
    parts: phase.cost.map((c) => {
      const delivered = snapshot && snapshot.elevator.phase === phase.phase ? snapshot.elevator.delivered.find((d) => d.item === c.item)?.amount ?? 0 : 0;
      const stock = balances.find((b) => b.item === c.item)?.stock ?? 0;
      return { item: c.item, required: c.amount, remaining: Math.max(0, c.amount - delivered - stock) };
    }),
  };
}

/** Vorlage "Nächste Weltraumaufzug-Phase": Raten so, dass alles in `hours` Spielstunden fertig ist */
export function elevatorPlan(recipes: string[], createdBy: string, snapshot: Snapshot | null | undefined, balances: ItemBalance[], hours: number, phaseNo?: number): SavedPlan {
  const { phase, parts } = phaseRemaining(snapshot, balances, phaseNo);
  const plan = emptyPlan(recipes, createdBy);
  plan.name = `Weltraumaufzug Phase ${phase.phase} – ${phase.name.de}`;
  plan.origin = `elevator:${phase.phase}:${hours}`;
  plan.input.includeLockedStandard = true;
  plan.input.targets = parts.filter((p) => p.remaining > 0).map((p) => ({ item: p.item, rate: roundRate(p.remaining / (hours * 60)) }));
  return plan;
}

export function phase5ImportPlan(createdBy: string): SavedPlan {
  const plan = emptyPlan([...defaultRecipeIds(), ...KNOWN_ALTERNATES], createdBy);
  plan.name = PHASE5_IMPORT.name;
  plan.note = PHASE5_IMPORT.note;
  plan.origin = 'import:phase5';
  plan.input.includeLockedStandard = true;
  plan.input.targets = PHASE5_IMPORT.targets.map((t) => ({ ...t }));
  return plan;
}

/** Auf 4 Nachkommastellen runden (reicht für /min) */
export const roundRate = (v: number) => Math.ceil(v * 10000) / 10000;

/** Vergleichbare Kennzahl eines Ergebnisses je nach Ziel */
export function scoreOf(r: PlanResult, objective: PlanInput['objective']): number {
  if (objective === 'buildings') return r.buildings.reduce((a, b) => a + b.count, 0);
  if (objective === 'power') return r.power.total;
  return r.raw.reduce((a, x) => a + x.rate * resourceWeight(x.item), 0);
}
