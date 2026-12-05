/**
 * Von der Gruppe gepflegte Angaben zu Fabriken (über /api/factories geteilt).
 * Die Gruppierung selbst wird aus den Gebäudepositionen berechnet; hier stehen nur
 * die Änderungen der Spieler: Namen, Status, eigene Fabriken und Umzuordnungen.
 */
import type { FactoryStatus } from './plan';

export interface FactoryOverrides {
  /** Name je Fabrik-Schlüssel */
  names: Record<string, string>;
  status: Record<string, FactoryStatus>;
  /** Gebäude-ID -> Fabrik-Schlüssel (überschreibt die automatische Gruppierung) */
  assign: Record<string, string>;
  /** Von Hand angelegte Fabriken */
  custom: { key: string; name: string }[];
  /** Verknüpfter Plan je Fabrik */
  plans: Record<string, string>;
}

export const EMPTY_OVERRIDES: FactoryOverrides = { names: {}, status: {}, assign: {}, custom: [], plans: {} };

export function isOverrides(v: unknown): v is FactoryOverrides {
  if (!v || typeof v !== 'object') return false;
  const o = v as Partial<FactoryOverrides>;
  return typeof o.names === 'object' && typeof o.status === 'object' && typeof o.assign === 'object' && Array.isArray(o.custom) && typeof o.plans === 'object';
}
