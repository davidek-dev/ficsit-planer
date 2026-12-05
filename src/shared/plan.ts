/**
 * Gespeicherte Pläne (geteilt über /api/plans).
 */
import type { PlanInput } from '../calc/planner';

export type FactoryStatus = 'planned' | 'building' | 'done';

export interface ChecklistEntry {
  done: boolean;
  /** Wer baut das? */
  who: string;
}

export interface SavedPlan {
  id: string;
  name: string;
  /** Freitext, z. B. wo gebaut wird */
  note: string;
  status: FactoryStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
  input: PlanInput;
  /** Bau-Checkliste, Schlüssel = Rezept-ID */
  checklist: Record<string, ChecklistEntry>;
  /** Herkunft, z. B. "import:phase5" */
  origin?: string;
}

export interface PlanMeta {
  id: string; name: string; status: FactoryStatus; updatedAt: string; updatedBy: string; origin?: string;
}

export const planMeta = (p: SavedPlan): PlanMeta => ({
  id: p.id, name: p.name, status: p.status, updatedAt: p.updatedAt, updatedBy: p.updatedBy, origin: p.origin,
});

export function isSavedPlan(v: unknown): v is SavedPlan {
  if (!v || typeof v !== 'object') return false;
  const p = v as Partial<SavedPlan>;
  return typeof p.id === 'string' && /^[a-z0-9-]{4,64}$/.test(p.id) && typeof p.name === 'string'
    && !!p.input && Array.isArray(p.input.targets) && typeof p.checklist === 'object';
}
