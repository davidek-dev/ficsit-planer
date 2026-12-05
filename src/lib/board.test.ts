import { describe, expect, it } from 'vitest';
import { defaultRecipeIds } from '../calc/gamedata';
import { solvePlan } from '../calc/planner';
import { solveNode } from '../calc/solver-node';
import { milestoneOf, tasksFromPlan } from './board';

const input = (item: string) => ({ targets: [{ item, rate: 1 }] });

describe('Meilenstein aus dem Plan', () => {
  it('Aufzugteil der Phase 4 gehört zu Phase 4', () => {
    expect(milestoneOf({ input: input('Desc_SpaceElevatorPart_9_C') } as never, 4)).toBe('Phase 4');
  });
  it('Vorprodukt wird der ersten offenen Phase zugeordnet, die es braucht', () => {
    // Supercomputer steckt im Assembly Director System (Phase 4)
    expect(milestoneOf({ input: input('Desc_ComputerSuper_C') } as never, 4)).toBe('Phase 4');
  });
  it('Phase-5-Teil bleibt Phase 5, auch wenn Phase 4 läuft', () => {
    expect(milestoneOf({ input: input('Desc_SpaceElevatorPart_12_C') } as never, 4)).toBe('Phase 5');
  });
  it('ohne Plan kein Epic', () => {
    expect(milestoneOf(undefined, 4)).toBe('Ohne Epic');
  });
});

describe('Aufgaben aus dem Plan', () => {
  it('eine Karte je Rezeptzeile plus Rohstoffe und Strom', async () => {
    const res = await solvePlan({ mode: 'targets', inputs: [], objective: 'resources', recipes: defaultRecipeIds(), sloops: 0, useShards: false, targets: [{ item: 'Desc_ModularFrame_C', rate: 10 }] }, solveNode);
    if (!res.ok) throw new Error('nicht lösbar');
    const cards = tasksFromPlan('p1', res);
    expect(cards).toHaveLength(res.lines.length + 2);
    expect(cards.every((c) => c.planId === 'p1' && c.column === 'todo')).toBe(true);
    expect(new Set(cards.map((c) => c.id)).size).toBe(cards.length);
    expect(cards[0].title).toMatch(/^\d+× /);
  });
});

describe('Board-Format', () => {
  it('ältere Karten mit einer Person als Text werden zur Liste', async () => {
    const { normalizeBoard } = await import('../shared/board');
    const b = normalizeBoard({ cards: [{ id: 'a', title: 'x', note: '', column: 'todo', who: 'David' as never, planId: '', order: 1, createdBy: '', createdAt: '', updatedAt: '' } as never, { id: 'b', title: 'y', note: '', column: 'done', who: '' as never, planId: '', order: 2, createdBy: '', createdAt: '', updatedAt: '' } as never] });
    expect(b.cards[0].who).toEqual(['David']);
    expect(b.cards[1].who).toEqual([]);
    expect(b.cards[0].subtasks).toEqual([]);
  });
  it('Rohstoffe erschließen hat eine Unteraufgabe je Rohstoff', async () => {
    const res = await solvePlan({ mode: 'targets', inputs: [], objective: 'resources', recipes: defaultRecipeIds(), sloops: 0, useShards: false, targets: [{ item: 'Desc_ModularFrame_C', rate: 10 }] }, solveNode);
    if (!res.ok) throw new Error('nicht lösbar');
    const raw = tasksFromPlan('p1', res).find((c) => c.title === 'Rohstoffe erschließen')!;
    expect(raw.subtasks).toHaveLength(res.raw.length);
    expect(raw.subtasks.every((t) => t.who.length === 0 && !t.done)).toBe(true);
  });
});
