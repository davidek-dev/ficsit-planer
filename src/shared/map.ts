/**
 * Kartendaten (Draufsicht). Getrennt vom Snapshot gespeichert, nur die Kartenseite lädt sie.
 * Koordinaten in Dezimetern (Spielkoordinaten / 10).
 */
export type MapLayer = 'foundation' | 'wall' | 'roof' | 'production' | 'extraction' | 'power' | 'logistics' | 'special';

export interface MapData {
  /** 1: shapes [Art, x, y, Grad], Linien ohne Höhe; 2: mit Höhe (siehe unten) */
  schema: 1 | 2;
  unit: 'dm';
  /** Bauteil-Arten mit Grundfläche in Metern */
  kinds: { name: string; w: number; h: number; layer: MapLayer }[];
  /** flach: [Art, x, y, Drehung in Grad, Höhe] je Bauteil (Schema 1 ohne Höhe) */
  shapes: number[];
  /** Linien als Punktfolgen [Höhe, x1, y1, x2, y2, ...] (Schema 1 ohne Höhe) */
  lines: { belt: number[][]; pipe: number[][]; rail: number[][]; power: number[][]; hyper: number[][] };
  /**
   * Rohstoff-Nodes (ab Sync mit Node-Daten): items = Item-IDs; list flach je Node
   * [Item-Index, Reinheit 0 unrein/1 normal/2 rein, x, y, belegt, Art 0 Node/1 Brunnen-Satellit/2 Geysir, Takt in %].
   * belegt: 0 = frei, sonst Index+1 in users (Gebäude-Klasse). Ohne stride (alte Daten): 6 Werte, belegt 0/1, kein Takt.
   */
  nodes?: { items: string[]; list: number[]; users?: string[]; stride?: number };
}

export function isMapData(v: unknown): v is MapData {
  if (!v || typeof v !== 'object') return false;
  const m = v as Partial<MapData>;
  return (m.schema === 1 || m.schema === 2) && Array.isArray(m.kinds) && Array.isArray(m.shapes) && !!m.lines;
}

/** Bereich der Kartengrafik (public/map) in Spielkoordinaten (cm), wie bei Ficsit Remote Monitoring */
export const MAP_IMAGE_BOUNDS = { minX: -324698.16796875, maxX: 425301.83203125, minY: -375000, maxY: 375000 };

/** Einheitlicher Zugriff unabhängig vom Schema */
export const shapeStride = (m: MapData) => (m.schema === 2 ? 5 : 4);
export const lineOffset = (m: MapData) => (m.schema === 2 ? 1 : 0);
