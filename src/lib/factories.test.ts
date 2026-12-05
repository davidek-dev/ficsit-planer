import { describe, expect, it } from 'vitest';
import { buildFactories, clusterBuildings } from './factories';
import { comparePlan } from '../planner/compare';
import { solvePlan } from '../calc/planner';
import { solveNode } from '../calc/solver-node';
import { defaultRecipeIds } from '../calc/gamedata';
import { EMPTY_OVERRIDES } from '../shared/factories';
import type { Machine, Snapshot } from '../shared/snapshot';

const machine = (id: string, x: number, recipe: string, building: string, extra: Partial<Machine> = {}): Machine => ({
  id, building, recipe, clock: 1, sloops: 0, shards: 0, status: 'running', productivity: 1, pos: { x, y: 0, z: 0 }, ...extra,
});

const snap = (machines: Machine[]): Snapshot => ({
  schema: 1, id: 'x', createdAt: '', uploadedBy: '', source: 'save',
  save: { fileName: '', sessionName: '', savedAt: null, playtimeSeconds: null, buildVersion: null },
  elevator: { phase: 4, delivered: [] }, unlockedRecipes: [], machines, extractors: [], generators: [], circuits: [],
  storage: [], depot: [], foundations: { cell: 8, cells: [] }, warnings: [],
});

describe('Fabriken', () => {
  const s = snap([
    machine('a', 0, 'Recipe_IronPlate_C', 'Build_ConstructorMk1_C'),
    machine('b', 30, 'Recipe_IronPlate_C', 'Build_ConstructorMk1_C', { status: 'missingInput', productivity: 0.25 }),
    machine('c', 1000, 'Recipe_IronRod_C', 'Build_ConstructorMk1_C'),
  ]);

  it('gruppiert nahe Gebäude zu einer Fabrik', () => {
    expect(clusterBuildings(s).map((g) => g.length).sort()).toEqual([1, 2]);
  });

  it('berechnet Inputs, Outputs und Engpässe', () => {
    const f = buildFactories(s, EMPTY_OVERRIDES).find((x) => x.machines.length === 2)!;
    expect(f.name).toBe('Eisenplatte-Fabrik');
    // 30 Barren/min bei 100 % + 30 × 0,25
    expect(f.inputs[0]).toEqual({ item: 'Desc_IronIngot_C', rate: 37.5 });
    expect(f.outputs[0]).toEqual({ item: 'Desc_IronPlate_C', rate: 25 });
    expect(f.shortages[0]).toEqual({ item: 'Desc_IronIngot_C', missing: 22.5, machines: 1 });
  });

  it('wendet Umbenennen und Umzuordnen an', () => {
    const fs = buildFactories(s, { ...EMPTY_OVERRIDES, names: { 'auto:a': 'Platten' }, assign: { c: 'auto:a' } });
    expect(fs).toHaveLength(1);
    expect(fs[0].name).toBe('Platten');
    expect(fs[0].machines).toHaveLength(3);
  });
});

describe('Plan vs. Ist', () => {
  it('erkennt fehlende, teilweise und gebaute Rezepte', async () => {
    const res = await solvePlan({ mode: 'targets', inputs: [], objective: 'resources', recipes: defaultRecipeIds(), sloops: 0, useShards: false, targets: [{ item: 'Desc_IronPlate_C', rate: 40 }] }, solveNode);
    if (!res.ok) throw new Error('Plan nicht lösbar');
    // Plan: 2 Konstruktoren Eisenplatte, 2 Schmelzöfen Eisenbarren. Gebaut: 2 Konstruktoren, 1 Schmelzofen
    const cmp = comparePlan(res, [
      machine('p1', 0, 'Recipe_IronPlate_C', 'Build_ConstructorMk1_C'),
      machine('p2', 0, 'Recipe_IronPlate_C', 'Build_ConstructorMk1_C', { productivity: 0.5 }),
      machine('s1', 0, 'Recipe_IngotIron_C', 'Build_SmelterMk1_C'),
    ]);
    const state = Object.fromEntries(cmp.lines.map((l) => [l.recipe, l.state]));
    expect(state.Recipe_IronPlate_C).toBe('underperforming'); // Nennleistung 40, tatsächlich 30 (75 %)
    expect(state.Recipe_IngotIron_C).toBe('partial');
    expect(cmp.targets[0].actual).toBeCloseTo(30, 6);
  });
});
