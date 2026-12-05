/**
 * Zugriff auf das Kanban-Board: Änderungen werden als Funktion übergeben und bei
 * gleichzeitigen Änderungen anderer automatisch auf den neuesten Stand neu angewendet.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { buildingName, GD, itemName, recipeName } from '../calc/gamedata';
import type { PlanResult } from '../calc/planner';
import { PHASES } from '../data/phases';
import { fmt } from './format';
import { api, ApiError } from './api';
import { getSettings } from './settings';
import { EMPTY_BOARD, type Card, type Subtask } from '../shared/board';
import type { SavedPlan } from '../shared/plan';

type BoardRes = Awaited<ReturnType<typeof api.board>>;

export const useBoard = () => useQuery({ queryKey: ['board'], queryFn: api.board, refetchInterval: () => (pending.length ? false : 30_000) });

/**
 * Änderungen laufen nacheinander und setzen jeweils auf dem frischen Serverstand auf.
 * Noch nicht gespeicherte Änderungen werden sofort angezeigt (über dem letzten Serverstand).
 */
type Op = (cards: Card[]) => Card[];
let queue: Promise<unknown> = Promise.resolve();
const pending: Op[] = [];

export function useMutateBoard() {
  const qc = useQueryClient();
  const show = (base: BoardRes) => qc.setQueryData<BoardRes>(['board'], { ...base, data: { cards: pending.reduce((cs, op) => op(cs), base.data?.cards ?? []) } });
  const apply = async (op: Op) => {
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        const cur = await api.board();
        try {
          const res = await api.saveBoard({ cards: op(cur.data?.cards ?? EMPTY_BOARD.cards) }, cur.etag || null);
          pending.splice(pending.indexOf(op), 1);
          show(res);
          return;
        } catch (e) {
          if (e instanceof ApiError && e.status === 409) continue;
          throw e;
        }
      }
      throw new Error('Das Board wird gerade von jemand anderem geändert. Versuche es gleich noch einmal.');
    } catch (e) {
      const i = pending.indexOf(op);
      if (i >= 0) pending.splice(i, 1);
      const fresh = await api.board().catch(() => null);
      if (fresh) show(fresh);
      throw e;
    }
  };
  return (op: Op) => {
    const cached = qc.getQueryData<BoardRes>(['board']);
    pending.push(op);
    if (cached) qc.setQueryData<BoardRes>(['board'], { ...cached, data: { cards: op(cached.data?.cards ?? []) } });
    const job = queue.then(() => apply(op));
    queue = job.catch(() => undefined);
    return job;
  };
}

export const newCardId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const newSubtask = (title: string, who: string[] = []): Subtask => ({ id: newCardId(), title, who, done: false });

export function newCard(patch: Partial<Card>): Card {
  const now = new Date().toISOString();
  return { id: newCardId(), title: '', note: '', column: 'todo', who: [], subtasks: [], planId: '', order: Date.now(), createdBy: getSettings().userName || 'Unbekannt', createdAt: now, updatedAt: now, ...patch };
}

/** Aufgaben aus einem Plan: eine je Rezeptzeile, dazu Rohstoffe und Strom */
export function tasksFromPlan(planId: string, result: PlanResult): Card[] {
  const cards: Card[] = result.lines.map((l) => {
    const count = l.groups.reduce((a, g) => a + g.count, 0);
    const out = GD.recipes[l.recipe]?.outputs[0];
    const rate = l.outputs.find((o) => o.item === out?.item)?.rate ?? 0;
    return newCard({
      planId, recipe: l.recipe,
      title: `${count}× ${buildingName(l.building)}: ${recipeName(l.recipe)}`,
      note: `${l.groups.map((g) => `${g.count}× bei ${fmt(g.clock, 4)} %${g.sloops ? `, ${g.sloops} Somersloops` : ''}${g.shards ? `, ${g.shards} Shards` : ''}`).join('; ')} · ${fmt(rate, 2)}/min · ${fmt(l.power, 0)} MW`,
    });
  });
  if (result.raw.length > 0) {
    // Eine Unteraufgabe je Rohstoff, damit sich mehrere Leute die Erschließung teilen können
    cards.push(newCard({
      planId, title: 'Rohstoffe erschließen',
      note: `${result.raw.length} Rohstoffe. Extraktoren je Node-Reinheit stehen im Planer unter „Rohstoffe“.`,
      subtasks: result.raw.map((r) => {
        const n = r.extractors.find((e) => e.purity === 'normal');
        return newSubtask(`${itemName(r.item)}: ${fmt(r.rate, 1)}/min${n ? ` (${n.at100}× ${buildingName(n.building)}, normal)` : ''}`);
      }),
    }));
  }
  cards.push(newCard({ planId, title: `Strom bereitstellen: ${fmt(result.power.total, 0)} MW`, note: 'Inklusive Abbau. Reserve für Spitzenlast einplanen.' }));
  return cards;
}

/**
 * Meilenstein eines Plans: die erste Aufzugphase (ab der aktuellen), für die der Plan
 * etwas herstellt – direkt oder als Vorprodukt. Sonst "Ohne Meilenstein".
 */
export function milestoneOf(plan: Pick<SavedPlan, 'input'> | undefined, currentPhase: number): string {
  if (!plan) return 'Ohne Epic';
  const targets = new Set(plan.input.targets.map((t) => t.item));
  for (const ph of PHASES.filter((p) => p.phase >= currentPhase)) {
    if (ph.cost.some((c) => targets.has(c.item))) return `Phase ${ph.phase}`;
  }
  for (const ph of PHASES.filter((p) => p.phase >= currentPhase)) {
    const closure = ingredientClosure(ph.cost.map((c) => c.item));
    if ([...targets].some((t) => closure.has(t))) return `Phase ${ph.phase}`;
  }
  return 'Ohne Meilenstein';
}

const closureCache = new Map<string, Set<string>>();
function ingredientClosure(items: string[]): Set<string> {
  const key = items.join(',');
  const hit = closureCache.get(key);
  if (hit) return hit;
  const seen = new Set<string>();
  const stack = [...items];
  while (stack.length) {
    const it = stack.pop()!;
    if (seen.has(it)) continue;
    seen.add(it);
    // Nur Standardrezepte, sonst hängt über Alternativen fast alles an allem
    for (const r of Object.values(GD.recipes)) {
      if (r.alternate || r.plannerExcluded || !r.outputs.some((o) => o.item === it)) continue;
      for (const i of r.inputs) if (!seen.has(i.item)) stack.push(i.item);
    }
  }
  closureCache.set(key, seen);
  return seen;
}
