/**
 * Kartendaten (Draufsicht). Getrennt vom Snapshot gespeichert, nur die Kartenseite lädt sie.
 * Koordinaten in Dezimetern (Spielkoordinaten / 10).
 */
export type MapLayer = 'foundation' | 'wall' | 'roof' | 'production' | 'extraction' | 'power' | 'logistics' | 'special';

export interface MapData {
  schema: 1;
  unit: 'dm';
  /** Bauteil-Arten mit Grundfläche in Metern */
  kinds: { name: string; w: number; h: number; layer: MapLayer }[];
  /** flach: [Art, x, y, Drehung in Grad] je Bauteil */
  shapes: number[];
  /** Linien als Punktfolgen [x1, y1, x2, y2, ...] */
  lines: { belt: number[][]; pipe: number[][]; rail: number[][]; power: number[][]; hyper: number[][] };
}

export function isMapData(v: unknown): v is MapData {
  if (!v || typeof v !== 'object') return false;
  const m = v as Partial<MapData>;
  return m.schema === 1 && Array.isArray(m.kinds) && Array.isArray(m.shapes) && !!m.lines;
}

/** Bereich der Kartengrafik (public/map) in Spielkoordinaten (cm), wie bei Ficsit Remote Monitoring */
export const MAP_IMAGE_BOUNDS = { minX: -324698.16796875, maxX: 425301.83203125, minY: -375000, maxY: 375000 };
