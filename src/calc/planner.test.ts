/**
 * Tests der Rechenlogik gegen bekannte Werte aus dem Spiel.
 * Referenzen:
 *  - Rezeptraten: Ingame-Rezeptanzeige (Docs-Dateien 1.2)
 *  - Smart-Plating-Kette: von Hand nachgerechnet (siehe Kommentar)
 *  - Phase-5-Plan: Planungsdokument der Gruppe (satisfactory-calculator.com, OCR),
 *    nur Werte, die nicht von der Rezeptwahl des Optimierers abhängen
 */
import { describe, expect, it } from 'vitest';
import { GD, defaultRecipeIds, perMinute, powerAt } from './gamedata';
import { solvePlan, splitClock, shardsFor, transportFor, type PlanInput, type PlanResult } from './planner';
import { solveNode } from './solver-node';

const base: Omit<PlanInput, 'targets'> = {
  mode: 'targets', inputs: [], objective: 'resources', recipes: defaultRecipeIds(), sloops: 0, useShards: false,
};
const rawOf = (r: PlanResult, item: string) => r.raw.find((x) => x.item === item)?.rate ?? 0;
const machinesOf = (r: PlanResult, recipe: string) => r.lines.find((l) => l.recipe === recipe)?.machines ?? 0;
async function plan(p: Partial<PlanInput> & Pick<PlanInput, 'targets'>): Promise<PlanResult> {
  const res = await solvePlan({ ...base, ...p }, solveNode);
  if (!res.ok) throw new Error(`Plan nicht lösbar: ${JSON.stringify(res)}`);
  return res;
}

describe('Rezeptraten', () => {
  it('Eisenplatte: 30 Eisenbarren -> 20 Eisenplatten pro Minute', () => {
    const pm = perMinute(GD.recipes.Recipe_IronPlate_C);
    expect(pm.inputs).toEqual([{ item: 'Desc_IronIngot_C', rate: 30 }]);
    expect(pm.outputs).toEqual([{ item: 'Desc_IronPlate_C', rate: 20 }]);
  });
  it('Alternativ Reiner Eisenbarren: 35 Erz + 20 m³ Wasser -> 65 Barren', () => {
    const pm = perMinute(GD.recipes.Recipe_Alternate_PureIronIngot_C);
    expect(pm.inputs).toEqual([{ item: 'Desc_OreIron_C', rate: 35 }, { item: 'Desc_Water_C', rate: 20 }]);
    expect(pm.outputs).toEqual([{ item: 'Desc_IronIngot_C', rate: 65 }]);
  });
  it('Nukleare Pasta: 0,5 pro Minute, Ø 1000 MW', () => {
    const r = GD.recipes.Recipe_SpaceElevatorPart_9_C;
    expect(perMinute(r).outputs[0].rate).toBe(0.5);
    expect(powerAt(r, 1)).toBe(1000);
  });
  it('Stromverbrauch skaliert mit Taktrate^1,321929', () => {
    const r = GD.recipes.Recipe_IronPlate_C; // Konstruktor 4 MW
    expect(powerAt(r, 2.5)).toBeCloseTo(4 * Math.pow(2.5, 1.321929), 6);
    expect(powerAt(r, 1, 2)).toBe(16); // volle Somersloops: 4-facher Strom
  });
  it('Miner Mk.3 fördert 240 pro Minute auf normaler Node', () => {
    expect(GD.buildings.Build_MinerMk3_C.extractPerMin).toBe(240);
    expect(GD.buildings.Build_WaterPump_C.extractPerMin).toBe(120);
  });
});

describe('Taktraten und Transport', () => {
  it('4,625 Gebäude ohne Shards: 4x 100 % und 1x 62,5 %', () => {
    expect(splitClock(4.625, false)).toEqual([
      { count: 4, clock: 100, shards: 0 },
      { count: 1, clock: 62.5, shards: 0 },
    ]);
  });
  it('4,625 Gebäude mit Shards: 2x 231,25 % mit je 3 Shards', () => {
    expect(splitClock(4.625, true)).toEqual([{ count: 2, clock: 231.25, shards: 3 }]);
    expect(shardsFor(1.5)).toBe(1);
    expect(shardsFor(1.5001)).toBe(2);
  });
  it('Förderbandstufe passend zur Menge', () => {
    expect(GD.belts.map((b) => b.rate)).toEqual([60, 120, 270, 480, 780, 1200]);
    expect(transportFor('Desc_IronPlate_C', 250)).toEqual({ id: 'Build_ConveyorBeltMk3_C', count: 1 });
    expect(transportFor('Desc_IronPlate_C', 2000)).toEqual({ id: 'Build_ConveyorBeltMk6_C', count: 2 });
    expect(transportFor('Desc_Water_C', 450)).toEqual({ id: 'Build_PipelineMK2_C', count: 1 });
  });
});

describe('Produktionsketten', () => {
  /*
   * 2 Intelligente Beschichtung/min (Phase-1/2-Teil), nur Standardrezepte:
   *   2 VEP + 2 Rotoren
   *   VEP: 12 Platten (18 Barren) + 24 Schrauben
   *   Rotor: 10 Stangen + 50 Schrauben
   *   74 Schrauben = 18,5 Stangen; Stangen gesamt 28,5 = 28,5 Barren
   *   Barren gesamt 46,5 = 46,5 Eisenerz
   */
  it('Intelligente Beschichtung 2/min braucht 46,5 Eisenerz', async () => {
    const r = await plan({ targets: [{ item: 'Desc_SpaceElevatorPart_1_C', rate: 2 }] });
    expect(rawOf(r, 'Desc_OreIron_C')).toBeCloseTo(46.5, 6);
    expect(machinesOf(r, 'Recipe_SpaceElevatorPart_1_C')).toBeCloseTo(1, 6);
    expect(machinesOf(r, 'Recipe_Screw_C')).toBeCloseTo(1.85, 6);
  });

  it('Somersloop im Konstruktor halbiert den Erzbedarf für Eisenplatten', async () => {
    const ohne = await plan({ targets: [{ item: 'Desc_IronPlate_C', rate: 40 }] });
    const mit = await plan({ targets: [{ item: 'Desc_IronPlate_C', rate: 40 }], sloops: 1 });
    expect(rawOf(ohne, 'Desc_OreIron_C')).toBeCloseTo(60, 6);
    expect(rawOf(mit, 'Desc_OreIron_C')).toBeCloseTo(30, 6);
    expect(mit.sloopsUsed).toBe(1);
  });

  it('Vorhandene Überschüsse werden zuerst genutzt', async () => {
    const r = await plan({ targets: [{ item: 'Desc_IronPlate_C', rate: 20 }], inputs: [{ item: 'Desc_IronIngot_C', rate: 30 }] });
    expect(rawOf(r, 'Desc_OreIron_C')).toBeCloseTo(0, 6);
    expect(r.usedInputs).toEqual([{ item: 'Desc_IronIngot_C', rate: 30 }]);
  });

  it('Maximieren: aus 60 Eisenbarren werden höchstens 40 Eisenplatten', async () => {
    const r = await plan({ mode: 'maximize', targets: [{ item: 'Desc_IronPlate_C', rate: 1 }], inputs: [{ item: 'Desc_IronIngot_C', rate: 60 }] });
    expect(r.scale).toBeCloseTo(40, 6);
  });

  it('Gesperrtes Rezept wird als Grund genannt', async () => {
    const recipes = defaultRecipeIds().filter((id) => id !== 'Recipe_SpaceElevatorPart_9_C');
    const r = await solvePlan({ ...base, recipes, targets: [{ item: 'Desc_SpaceElevatorPart_9_C', rate: 1 }] }, solveNode);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe('unreachable');
      expect(r.lockedRecipes).toContain('Recipe_SpaceElevatorPart_9_C');
    }
  });
});

describe('Phase-5-Plan der Gruppe (Referenz: satisfactory-calculator.com)', () => {
  const alternates = [
    'Recipe_Alternate_PureIronIngot_C', 'Recipe_Alternate_PureQuartzCrystal_C', 'Recipe_Alternate_PureCopperIngot_C',
    'Recipe_Alternate_PureCateriumIngot_C', 'Recipe_Alternate_AdheredIronPlate_C', 'Recipe_Alternate_EncasedIndustrialBeam_C',
  ];
  const targets = [
    { item: 'Desc_SpaceElevatorPart_12_C', rate: 2 }, // KI-Erweiterungsserver
    { item: 'Desc_SpaceElevatorPart_11_C', rate: 2 }, // Ballistischer Warpantrieb
    { item: 'Desc_SpaceElevatorPart_10_C', rate: 4 }, // Biochemischer Modellierer
    { item: 'Desc_SpaceElevatorPart_9_C', rate: 2 }, // Nukleare Pasta
  ];
  it('Rohstoffe und Endstufen stimmen mit dem Plan überein', async () => {
    const r = await plan({ targets, recipes: [...defaultRecipeIds(), ...alternates] });
    // Werte aus "Satisfactory Endgame Items" (Rohstoffe, deren Bedarf nicht von Rezeptvarianten abhängt)
    expect(rawOf(r, 'Desc_Coal_C')).toBeCloseTo(4463.333, 2);
    expect(rawOf(r, 'Desc_OreCopper_C')).toBeCloseTo(2101.067, 2);
    expect(rawOf(r, 'Desc_SAM_C')).toBeCloseTo(1153.333, 2);
    expect(rawOf(r, 'Desc_Stone_C')).toBeCloseTo(1125, 2);
    expect(rawOf(r, 'Desc_OreBauxite_C')).toBeCloseTo(955.667, 2);
    expect(rawOf(r, 'Desc_RawQuartz_C')).toBeCloseTo(732.405, 2);
    expect(rawOf(r, 'Desc_NitrogenGas_C')).toBeCloseTo(475, 2);
    // Gebäude der Endstufen aus "Satisfactory Endgame Building Tree"
    expect(machinesOf(r, 'Recipe_SpaceElevatorPart_9_C')).toBeCloseTo(6, 6); // 6x Teilchenbeschleuniger
    expect(machinesOf(r, 'Recipe_SpaceElevatorPart_10_C')).toBeCloseTo(2, 6); // 2x Mischer
    expect(machinesOf(r, 'Recipe_SpaceElevatorPart_11_C')).toBeCloseTo(2, 6); // 2x Fertiger
    expect(machinesOf(r, 'Recipe_SpaceElevatorPart_12_C')).toBeCloseTo(0.5, 6); // 0,5x Quantenkodierer
  });
});

describe('Power Shards je Zeile', () => {
  it('nur die gewählte Zeile wird übertaktet', async () => {
    // 600 Eisenplatten/min: 30 Konstruktoren bei 100 %
    const plain = await solvePlan({ ...base, targets: [{ item: 'Desc_IronPlate_C', rate: 600 }] }, solveNode);
    const shard = await solvePlan({ ...base, targets: [{ item: 'Desc_IronPlate_C', rate: 600 }], shardOverrides: { Recipe_IronPlate_C: true } }, solveNode);
    if (!plain.ok || !shard.ok) throw new Error('nicht lösbar');
    const plate = shard.lines.find((l) => l.recipe === 'Recipe_IronPlate_C')!;
    expect(plate.shards).toBe(true);
    expect(plate.groups).toEqual([{ count: 12, clock: 250, shards: 3, sloops: 0 }]);
    expect(shard.shardsUsed).toBe(36);
    // Andere Zeilen bleiben unverändert
    const ingot = (r: typeof shard) => r.lines.find((l) => l.recipe === 'Recipe_IngotIron_C')!.groups;
    expect(ingot(shard)).toEqual(ingot(plain));
    expect(shard.lines.find((l) => l.recipe === 'Recipe_IngotIron_C')!.shards).toBe(false);
    // Mehr Strom für dieselbe Menge
    expect(shard.power.machines).toBeGreaterThan(plain.power.machines);
  });
});

describe('Somersloops je Zeile', () => {
  const t = [{ item: 'Desc_Computer_C', rate: 10 }];
  it('voll bestückte Zeile: doppelte Ausgabe, halber Vorbedarf, 4× Strom je Gebäude', async () => {
    const plain = await solvePlan({ ...base, targets: t }, solveNode);
    const full = await solvePlan({ ...base, targets: t, sloopOverrides: { Recipe_Computer_C: 'full' } }, solveNode);
    if (!plain.ok || !full.ok) throw new Error('nicht lösbar');
    const c0 = plain.lines.find((l) => l.recipe === 'Recipe_Computer_C')!;
    const c1 = full.lines.find((l) => l.recipe === 'Recipe_Computer_C')!;
    expect(c0.groups).toEqual([{ count: 4, clock: 100, shards: 0, sloops: 0 }]);
    expect(c1.groups).toEqual([{ count: 2, clock: 100, shards: 0, sloops: 4 }]); // Manufaktor: 4 Plätze
    expect(c1.sloopMode).toBe('full');
    expect(full.sloopsUsed).toBe(8); // zählt nicht gegen das Budget (hier 0)
    expect(c1.power).toBeCloseTo(c0.power * 2, 6); // halb so viele Gebäude, je 4× Strom
    // Vorprodukte halbiert: Rohstoffbedarf halbiert, Gesamtstrom sinkt trotzdem
    const raw = (r: typeof full) => r.raw.reduce((a, x) => a + x.rate, 0);
    expect(raw(full)).toBeCloseTo(raw(plain) / 2, 3);
    expect(full.power.total).toBeLessThan(plain.power.total);
  });
  it('ausgeschaltete Zeile bekommt auch mit Budget keine', async () => {
    const r = await solvePlan({ ...base, targets: t, sloops: 100, sloopOverrides: { Recipe_Computer_C: 'off' } }, solveNode);
    if (!r.ok) throw new Error('nicht lösbar');
    expect(r.lines.find((l) => l.recipe === 'Recipe_Computer_C')!.groups.every((g) => g.sloops === 0)).toBe(true);
  });
});

describe('Somersloops und Shards zusammen', () => {
  it('bestückte Gebäude lassen sich zusätzlich übertakten: weniger Gebäude und Somersloops', async () => {
    const t = [{ item: 'Desc_Computer_C', rate: 25 }];
    const sl = await solvePlan({ ...base, targets: t, sloopOverrides: { Recipe_Computer_C: 'full' } }, solveNode);
    const both = await solvePlan({ ...base, targets: t, sloopOverrides: { Recipe_Computer_C: 'full' }, shardOverrides: { Recipe_Computer_C: true } }, solveNode);
    if (!sl.ok || !both.ok) throw new Error('nicht lösbar');
    const g1 = sl.lines.find((l) => l.recipe === 'Recipe_Computer_C')!.groups;
    const g2 = both.lines.find((l) => l.recipe === 'Recipe_Computer_C')!.groups;
    // 25/min Computer = 10 Manufaktoren bei 100 %; mit Somersloops 5; zusätzlich 250 %: 2 Gebäude
    expect(g1).toEqual([{ count: 5, clock: 100, shards: 0, sloops: 4 }]);
    expect(g2).toEqual([{ count: 2, clock: 250, shards: 3, sloops: 4 }]);
    expect(both.sloopsUsed).toBe(8);
    expect(both.shardsUsed).toBe(6);
  });
});
