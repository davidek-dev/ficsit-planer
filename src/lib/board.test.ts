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
