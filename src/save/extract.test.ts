/**
 * Tests der Spielstand-Auswertung. Die Objekte haben dieselbe Form wie im echten
 * 1.2-Spielstand der Gruppe (Parser 4.x), sind aber auf das Nötigste gekürzt.
 */
import { describe, expect, it } from 'vitest';
import nodeData from '../data/resource-nodes.json';
import { extractSnapshot, lookupNode } from './extract';

const L = 'Persistent_Level:PersistentLevel.';
const objRef = (pathName: string) => ({ type: 'ObjectProperty', value: { levelName: 'Persistent_Level', pathName } });
const float = (value: number) => ({ type: 'FloatProperty', value });
const stacks = (...items: [string, number][]) => ({
  mInventoryStacks: {
    type: 'ArrayProperty',
    values: items.map(([path, n]) => ({ type: 'InventoryStack', properties: { Item: { value: { itemReference: { pathName: path } } }, NumItems: { value: n } } })),
  },
});
const at = (x: number, y: number) => ({ translation: { x, y, z: 0 } });

/** Spielkoordinaten (cm) einer Node aus der Knotenliste */
const nodePos = (lng: number, lat: number) => ({ x: (lng - 71.41522) * 5859.37, y: -(lat + 80) * 5859.37 });

describe('Spielstand-Auswertung', () => {
  const [, , lng, lat] = (nodeData as unknown as { nodes: [string, string, number, number][] }).nodes.find((n) => n[0] === 'Desc_OreIron_C' && n[1] === 'pure')!;
  const np = nodePos(lng, lat);

  const save = {
    header: { sessionName: 'Test', saveDateTime: '1796494605504', playDurationSeconds: 100, buildVersion: 523335 },
    levels: {
      Persistent_Level: {
        objects: [
          {
            typePath: '/Game/FactoryGame/Buildable/Factory/ConstructorMk1/Build_ConstructorMk1.Build_ConstructorMk1_C',
            instanceName: `${L}Build_ConstructorMk1_C_1`, transform: at(1000, 2000),
            properties: {
              mCurrentRecipe: objRef('/Game/FactoryGame/Recipes/Constructor/Recipe_IronPlate.Recipe_IronPlate_C'),
              mCurrentPotential: float(1.5), mCurrentProductionBoost: float(2),
              mInventoryPotential: objRef(`${L}Build_ConstructorMk1_C_1.InventoryPotential`),
              mInputInventory: objRef(`${L}Build_ConstructorMk1_C_1.InputInventory`),
              mLastProductivityMeasurementProduceDuration: float(270), mLastProductivityMeasurementDuration: float(300),
            },
          },
          { typePath: '/Script/FactoryGame.FGInventoryComponent', instanceName: `${L}Build_ConstructorMk1_C_1.InventoryPotential`, properties: stacks(['/Game/x/Desc_CrystalShard.Desc_CrystalShard_C', 1]) },
          {
            typePath: '/Game/FactoryGame/Buildable/Factory/ConstructorMk1/Build_ConstructorMk1.Build_ConstructorMk1_C',
            instanceName: `${L}Build_ConstructorMk1_C_2`, transform: at(0, 0),
            properties: {
              mCurrentRecipe: objRef('/Game/FactoryGame/Recipes/Constructor/Recipe_IronPlate.Recipe_IronPlate_C'),
              mInputInventory: objRef(`${L}Build_ConstructorMk1_C_2.InputInventory`),
              mLastProductivityMeasurementProduceDuration: float(0), mLastProductivityMeasurementDuration: float(300),
            },
          },
          { typePath: '/Script/FactoryGame.FGInventoryComponent', instanceName: `${L}Build_ConstructorMk1_C_2.InputInventory`, properties: stacks(['/Game/x/Desc_IronIngot.Desc_IronIngot_C', 1]) },
          {
            typePath: '/Game/FactoryGame/Buildable/Factory/MinerMK3/Build_MinerMk3.Build_MinerMk3_C', instanceName: `${L}Build_MinerMk3_C_1`, transform: at(np.x, np.y),
            properties: { mExtractableResource: objRef(`${L}BP_ResourceNode1`), mCurrentPotential: float(2.5), mLastProductivityMeasurementProduceDuration: float(300), mLastProductivityMeasurementDuration: float(300) },
          },
          { typePath: '/Game/FactoryGame/Resource/BP_ResourceNode.BP_ResourceNode_C', instanceName: `${L}BP_ResourceNode1`, transform: at(np.x, np.y), properties: {} },
          {
            typePath: '/Script/FactoryGame.FGPowerCircuit', instanceName: `${L}CircuitSubsystem.FGPowerCircuit_1`,
            properties: { mCircuitID: { value: 7 }, mComponents: { values: [{ pathName: `${L}Build_ConstructorMk1_C_1.PowerInput` }, { pathName: `${L}Build_ConstructorMk1_C_2.PowerInput` }, { pathName: `${L}Build_MinerMk3_C_1.PowerConnection` }] } },
          },
          {
            typePath: '/Game/FactoryGame/Schematics/Progression/BP_GamePhaseManager.BP_GamePhaseManager_C', instanceName: `${L}GamePhaseManager`,
            properties: {
              mCurrentGamePhase: objRef('/Game/FactoryGame/GamePhases/GP_Project_Assembly_Phase_3.GP_Project_Assembly_Phase_3'),
              mTargetGamePhase: objRef('/Game/FactoryGame/GamePhases/GP_Project_Assembly_Phase_4.GP_Project_Assembly_Phase_4'),
            },
          },
          {
            typePath: '/Script/FactoryGame.FGRecipeManager', instanceName: `${L}recipeManager`,
            properties: { mAvailableRecipes: { values: [{ pathName: '/Game/FactoryGame/Recipes/Constructor/Recipe_IronPlate.Recipe_IronPlate_C' }] } },
          },
          {
            typePath: '/Script/FactoryGame.FGCentralStorageSubsystem', instanceName: `${L}central`,
            properties: { mStoredItems: { values: [{ properties: { ItemClass: { value: { pathName: '/Game/x/Desc_WAT1.Desc_WAT1_C' } }, Amount: { value: 250 } } }] } },
          },
        ],
      },
    },
  };

  const snap = extractSnapshot(save, { fileName: 'test.sav', uploadedBy: 'Waldemar' });

  it('liest Maschinen mit Rezept, Takt, Somersloops, Shards und Status', () => {
    const [a, b] = snap.machines;
    expect(a).toMatchObject({ building: 'Build_ConstructorMk1_C', recipe: 'Recipe_IronPlate_C', clock: 1.5, sloops: 1, shards: 1, status: 'running', circuit: 7 });
    expect(a.productivity).toBeCloseTo(0.9, 6);
    expect(b.status).toBe('missingInput'); // 1 Barren reicht nicht für 3 pro Durchlauf
    expect(b.clock).toBe(1);
  });

  it('bestimmt Rohstoff und Reinheit einer Node über die Position', () => {
    expect(lookupNode({ typePath: '', instanceName: '', properties: {}, transform: at(np.x, np.y) })).toEqual({ item: 'Desc_OreIron_C', purity: 'pure' });
    expect(snap.extractors[0]).toMatchObject({ item: 'Desc_OreIron_C', purity: 'pure', purityKnown: true, clock: 2.5 });
  });

  it('liest Aufzugphase, Rezepte, Dimensionsdepot und Speicherdatum', () => {
    expect(snap.elevator.phase).toBe(4);
    expect(snap.unlockedRecipes).toEqual(['Recipe_IronPlate_C']);
    expect(snap.depot).toEqual([{ item: 'Desc_WAT1_C', amount: 250 }]);
    expect(snap.storage).toEqual([{ item: 'Desc_WAT1_C', amount: 250 }]);
    expect(snap.save.savedAt).toBe('2026-12-05T18:16:45.504Z');
  });

  it('rechnet den Stromverbrauch des Netzes', () => {
    // Konstruktor: 4 MW × 1,5^1,321929 × 2² (Somersloop) × 0,9 Produktivität; Miner Mk.3: 45 MW × 2,5^1,321929
    const expected = 4 * 1.5 ** 1.321929 * 4 * 0.9 + 45 * 2.5 ** 1.321929;
    expect(snap.circuits[0].consumption).toBeCloseTo(expected, 3);
  });

  it('nimmt echte Stromwerte aus dem Spielstand, inklusive Pumpen und Strom-Boost', () => {
    const P = '/Script/FactoryGame.FGPowerInfoComponent';
    const save2 = {
      header: save.header,
      levels: { Persistent_Level: { objects: [
        { typePath: '/Game/x/Build_GeneratorFuel.Build_GeneratorFuel_C', instanceName: `${L}Build_GeneratorFuel_C_1`, transform: at(0, 0), properties: { mCurrentPotential: float(2.5) } },
        { typePath: P, instanceName: `${L}Build_GeneratorFuel_C_1.powerInfo`, parentEntityName: `${L}Build_GeneratorFuel_C_1`, properties: { mDynamicProductionCapacity: float(625) } },
        { typePath: '/Game/x/Build_AlienPowerBuilding.Build_AlienPowerBuilding_C', instanceName: `${L}Build_AlienPowerBuilding_C_1`, transform: at(0, 0), properties: {} },
        { typePath: P, instanceName: `${L}Build_AlienPowerBuilding_C_1.powerInfo`, parentEntityName: `${L}Build_AlienPowerBuilding_C_1`, properties: { mBaseProduction: float(500) } },
        { typePath: '/Game/x/Build_PipelinePumpMk2.Build_PipelinePumpMk2_C', instanceName: `${L}Build_PipelinePumpMk2_C_1`, transform: at(0, 0), properties: {} },
        { typePath: P, instanceName: `${L}Build_PipelinePumpMk2_C_1.powerInfo`, parentEntityName: `${L}Build_PipelinePumpMk2_C_1`, properties: { mTargetConsumption: float(8) } },
        { typePath: '/Script/FactoryGame.FGPowerCircuit', instanceName: `${L}CircuitSubsystem.FGPowerCircuit_1`, properties: { mCircuitID: { value: 1 }, mComponents: { values: [
          { pathName: `${L}Build_GeneratorFuel_C_1.PowerConnection` }, { pathName: `${L}Build_AlienPowerBuilding_C_1.PowerConnection` }, { pathName: `${L}Build_PipelinePumpMk2_C_1.PowerConnection` },
        ] } } },
      ] } },
    };
    const s2 = extractSnapshot(save2, { fileName: 'test.sav', uploadedBy: 'Waldemar' });
    const c = s2.circuits[0];
    expect(c.production).toBeCloseTo(1125, 6); // 625 MW Generator bei 250 % (linear) + 500 MW Augmenter
    expect(c.boost).toBeCloseTo(112.5, 6); // 10 % Boost ohne Alien Power Matrix
    expect(c.consumption).toBeCloseTo(8, 6); // Pumpe zählt mit
    expect(s2.generators[0].power).toBeCloseTo(625, 6);
  });

  it('kennt die Reinheit aller Nodes über den Instanznamen, auch Brunnen-Satelliten', () => {
    expect(lookupNode({ instanceName: 'Persistent_Level:PersistentLevel.BP_FrackingSatellite33' } as never)).toEqual({ item: 'Desc_NitrogenGas_C', purity: 'pure' });
    expect(lookupNode({ instanceName: 'Persistent_Level:PersistentLevel.BP_ResourceNode620' } as never)).toEqual({ item: 'Desc_Coal_C', purity: 'impure' });
  });
});
