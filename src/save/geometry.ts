/**
 * Draufsicht der Welt aus dem Spielstand: Fundamente, Wände, Dächer, Gebäude,
 * Förderbänder, Rohre, Schienen, Stromleitungen. Kompakt als Zahlenlisten,
 * damit die Daten klein bleiben (wird getrennt vom Snapshot gespeichert und nur
 * auf der Kartenseite geladen).
 *
 * Maße der Gebäude sind gerundete Grundflächen (Meter) – für eine Draufsicht reicht das.
 */
import type { MapData, MapLayer } from '../shared/map';
import nodePurity from '../data/node-purity.json';

/* eslint-disable @typescript-eslint/no-explicit-any */
const lastSeg = (p: string) => p.split('.').pop() ?? '';

/** Grundfläche [Breite, Tiefe] in Metern für Gebäude (Entities) */
const FOOTPRINT: [RegExp, number, number, MapLayer][] = [
  [/^Build_ConstructorMk1_C$/, 8, 10, 'production'],
  [/^Build_SmelterMk1_C$/, 6, 9, 'production'],
  [/^Build_FoundryMk1_C$/, 10, 9, 'production'],
  [/^Build_AssemblerMk1_C$/, 10, 15, 'production'],
  [/^Build_ManufacturerMk1_C$/, 18, 20, 'production'],
  [/^Build_OilRefinery_C$/, 10, 20, 'production'],
  [/^Build_Blender_C$/, 18, 16, 'production'],
  [/^Build_Packager_C$/, 8, 8, 'production'],
  [/^Build_HadronCollider_C$/, 24, 38, 'production'],
  [/^Build_Converter_C$/, 16, 16, 'production'],
  [/^Build_QuantumEncoder_C$/, 22, 48, 'production'],
  [/^Build_Miner/, 6, 14, 'extraction'],
  [/^Build_OilPump_C$/, 8, 14, 'extraction'],
  [/^Build_WaterPump_C$/, 20, 20, 'extraction'],
  [/^Build_FrackingExtractor_C$/, 4, 4, 'extraction'],
  [/^Build_FrackingSmasher_C$/, 20, 20, 'extraction'],
  [/^Build_GeneratorCoal_C$/, 10, 26, 'power'],
  [/^Build_GeneratorFuel_C$/, 20, 20, 'power'],
  [/^Build_GeneratorNuclear_C$/, 36, 43, 'power'],
  [/^Build_GeneratorGeoThermal_C$/, 20, 20, 'power'],
  [/^Build_GeneratorBiomass/, 8, 8, 'power'],
  [/^Build_PowerStorageMk1_C$/, 6, 6, 'power'],
  [/^Build_AlienPowerBuilding_C$/, 18, 18, 'power'],
  [/^Build_PowerTower/, 4, 4, 'power'],
  [/^Build_StorageContainerMk[12]_C$/, 5, 10, 'logistics'],
  [/^Build_IndustrialTank_C$/, 6, 6, 'logistics'],
  [/^Build_PipeStorageTank_C$/, 4, 4, 'logistics'],
  [/^Build_CentralStorage_C$/, 5, 5, 'logistics'],
  [/^Build_ResourceSink_C$/, 16, 13, 'logistics'],
  [/^Build_TruckStation_C$/, 13, 20, 'logistics'],
  [/^Build_DroneStation_C$/, 12, 12, 'logistics'],
  [/^Build_TrainStation_C$/, 16, 32, 'logistics'],
  [/^Build_Train(DockingStation|DockingStationLiquid|PlatformEmpty)/, 16, 32, 'logistics'],
  [/^Build_ConveyorAttachment/, 4, 4, 'logistics'],
  [/^Build_ConveyorLift/, 2, 2, 'logistics'],
  [/^Build_PipelineJunction/, 2, 2, 'logistics'],
  [/^Build_PipelinePump/, 2, 2, 'logistics'],
  [/^Build_TradingPost_C$/, 20, 26, 'special'],
  [/^Build_SpaceElevator_C$/, 54, 54, 'special'],
  [/^Build_Mam_C$/, 8, 10, 'special'],
  [/^Build_(WorkBench|Workshop|StoragePlayer|BlueprintDesigner)/, 5, 5, 'special'],
];

/** Lightweight-Bauteile: Maße nach Name (8x4 = 8 m breit, 4 m hoch -> 8×8 Grundfläche) */
function lightweightShape(type: string): { w: number; h: number; layer: MapLayer } | null {
  if (/Roof/.test(type)) return { w: 8, h: 8, layer: 'roof' };
  if (/Wall|Fence|Railing|Gate/.test(type)) return { w: 8, h: 0.5, layer: 'wall' };
  if (/Pillar/.test(type)) return { w: /Small/.test(type) ? 1 : 2, h: /Small/.test(type) ? 1 : 2, layer: 'foundation' };
  if (/Beam|Catwalk|Walkway|Ladder/.test(type)) return null;
  if (/_4x4|4x1/.test(type)) return { w: 4, h: 4, layer: 'foundation' };
  if (/Foundation|Ramp|Stair|QuarterPipe|Frame|Flat/.test(type)) return { w: 8, h: 8, layer: 'foundation' };
  return null;
}

/** Drehung um die Hochachse in Grad aus einem Quaternion */
const yaw = (q: { x: number; y: number; z: number; w: number } | undefined) =>
  q ? Math.round((Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z)) * 180) / Math.PI) : 0;
/** Dezimeter, damit ganze Zahlen reichen */
const dm = (cm: number) => Math.round(cm / 10);

export function extractMap(save: any): MapData {
  const objects: any[] = Object.values(save.levels as Record<string, { objects: any[] }>).flatMap((l) => l.objects);
  const kinds: MapData['kinds'] = [];
  const kindIndex = new Map<string, number>();
  const kindOf = (name: string, w: number, h: number, layer: MapLayer) => {
    let i = kindIndex.get(name);
    if (i === undefined) { i = kinds.length; kinds.push({ name, w, h, layer }); kindIndex.set(name, i); }
    return i;
  };
  const shapes: number[] = [];
  const lines: MapData['lines'] = { belt: [], pipe: [], rail: [], power: [], hyper: [] };
  const powerPos = new Map<string, [number, number, number]>();

  for (const o of objects) {
    const cls = lastSeg(o.typePath);
    const t = o.transform?.translation;

    if (cls === 'FGLightweightBuildableSubsystem') {
      for (const b of o.specialProperties?.buildables ?? []) {
        const type = lastSeg(b?.typeReference?.pathName ?? '');
        const s = lightweightShape(type);
        if (!s) continue;
        const k = kindOf(type, s.w, s.h, s.layer);
        for (const inst of b.instances ?? []) {
          const tr = inst?.transform;
          if (!tr?.translation) continue;
          shapes.push(k, dm(tr.translation.x), dm(tr.translation.y), yaw(tr.rotation), dm(tr.translation.z ?? 0));
        }
      }
      continue;
    }
    if (!t || !cls.startsWith('Build_')) continue;
    if (powerPos.size < 1e6 && /PowerPole|PowerTower|PowerSwitch|Generator|PowerStorage/.test(cls)) powerPos.set(o.instanceName, [dm(t.x), dm(t.y), dm(t.z ?? 0)]);

    const spline = o.properties?.mSplineData?.values;
    if (Array.isArray(spline) && spline.length >= 2) {
      const layer = /Conveyor/.test(cls) ? 'belt' : /Pipeline|Pipe_/.test(cls) && !/Hyper/.test(cls) ? 'pipe' : /Railroad/.test(cls) ? 'rail' : /Hyper/.test(cls) ? 'hyper' : null;
      if (layer) {
        // Erster Wert: mittlere Höhe der Linie (für die Reihenfolge von unten nach oben)
        const pts: number[] = [0];
        let zs = 0;
        for (const p of spline) {
          const l = p?.properties?.Location?.value;
          if (l) { pts.push(dm(t.x + l.x), dm(t.y + l.y)); zs += (t.z ?? 0) + (l.z ?? 0); }
        }
        pts[0] = dm(zs / Math.max(1, (pts.length - 1) / 2));
        if (pts.length >= 5) lines[layer].push(pts);
        continue;
      }
    }
    if (cls === 'Build_PowerLine_C') {
      const src = o.specialProperties?.source?.pathName;
      const dst = o.specialProperties?.target?.pathName;
      if (src && dst) lines.power.push([src, dst] as unknown as number[]); // wird unten aufgelöst
      continue;
    }
    if (/^Build_(Foundation|Ramp|Wall|Pillar)/.test(cls)) {
      const s = lightweightShape(cls);
      if (s) shapes.push(kindOf(cls, s.w, s.h, s.layer), dm(t.x), dm(t.y), yaw(o.transform.rotation), dm(t.z ?? 0));
      continue;
    }
    const fp = FOOTPRINT.find(([re]) => re.test(cls));
    if (fp) shapes.push(kindOf(cls, fp[1], fp[2], fp[3]), dm(t.x), dm(t.y), yaw(o.transform.rotation), dm(t.z ?? 0));
  }

  // Stromleitungen: Anschlüsse -> Positionen der Masten/Gebäude
  lines.power = (lines.power as unknown as [string, string][])
    .map(([a, b]) => {
      const pa = powerPos.get(a.split('.').slice(0, -1).join('.'));
      const pb = powerPos.get(b.split('.').slice(0, -1).join('.'));
      return pa && pb ? [Math.max(pa[2], pb[2]), pa[0], pa[1], pb[0], pb[1]] : null;
    })
    .filter((x): x is number[] => !!x);

  return { schema: 2, unit: 'dm', kinds, shapes, lines, nodes: extractNodes(objects) };
}

/**
 * Rohstoff-Nodes aus dem Spielstand: Position aus dem Level, Rohstoff und Reinheit über den
 * Instanznamen, belegt = ein Extraktor verweist darauf. Brunnen-Satelliten und Geysire inklusive.
 */
function extractNodes(objects: any[]): MapData['nodes'] {
  const table = (nodePurity as unknown as { nodes: Record<string, [string, 'impure' | 'normal' | 'pure']> }).nodes;
  // Welches Gebäude steht auf welcher Node (Miner, Ölpumpe, Brunnen-Extraktor, Geothermie) und mit welchem Takt
  const users: string[] = [];
  const userIdx = new Map<string, number>();
  const occupied = new Map<string, { user: number; clock: number }>();
  for (const o of objects) {
    const p = o.properties?.mExtractableResource?.value?.pathName;
    if (!p) continue;
    const cls = lastSeg(o.typePath);
    let u = userIdx.get(cls);
    if (u === undefined) { u = users.length; users.push(cls); userIdx.set(cls, u); }
    const clock = Number(o.properties?.mCurrentPotential?.value ?? 1);
    occupied.set(p, { user: u, clock: Number.isFinite(clock) ? clock : 1 });
  }
  const items: string[] = [];
  const itemIdx = new Map<string, number>();
  const list: number[] = [];
  for (const o of objects) {
    if (!/BP_ResourceNode|BP_FrackingSatellite/.test(o.typePath ?? '')) continue;
    const key = String(o.instanceName ?? '').split('PersistentLevel.')[1];
    const hit = key ? table[key] : undefined;
    const t = o.transform?.translation;
    if (!hit || !t) continue;
    const item = hit[0] === 'Desc_LiquidOilWell_C' ? 'Desc_LiquidOil_C' : hit[0];
    let i = itemIdx.get(item);
    if (i === undefined) { i = items.length; items.push(item); itemIdx.set(item, i); }
    const kind = /FrackingSatellite/.test(o.typePath) ? 1 : /Geyser/.test(o.typePath) ? 2 : 0;
    const occ = occupied.get(o.instanceName);
    list.push(i, ['impure', 'normal', 'pure'].indexOf(hit[1]), dm(t.x), dm(t.y), occ ? occ.user + 1 : 0, kind, occ ? Math.round(occ.clock * 100) : 0);
  }
  return { items, list, users, stride: 7 };
}
