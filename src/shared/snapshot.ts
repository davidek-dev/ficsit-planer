/**
 * Schema des Spielstand-Snapshots. Wird im Browser aus der .sav erzeugt,
 * an /api/snapshots geschickt und von allen Clients gelesen.
 * Bei Änderungen am Format SNAPSHOT_SCHEMA erhöhen.
 */
export const SNAPSHOT_SCHEMA = 1;

export type MachineStatus = 'running' | 'missingInput' | 'outputFull' | 'noPower' | 'paused' | 'noRecipe' | 'unknown';
export type Purity = 'impure' | 'normal' | 'pure';

/** Position in Metern (Spielkoordinaten / 100) */
export interface Pos { x: number; y: number; z: number }

export interface Machine {
  /** kurze, stabile ID aus dem Instanznamen */
  id: string;
  building: string;
  recipe: string | null;
  /** Taktrate, 1 = 100 % */
  clock: number;
  /** eingesetzte Somersloops */
  sloops: number;
  /** eingesetzte Power Shards */
  shards: number;
  status: MachineStatus;
  /** Produktivität der letzten Messung (0..1), falls im Spielstand vorhanden */
  productivity?: number;
  /** Bei fehlendem Input: welche Zutaten fehlen */
  missing?: string[];
  circuit?: number;
  pos: Pos;
}

export interface Extractor {
  id: string;
  building: string;
  item: string | null;
  purity: Purity;
  /** false, wenn die Reinheit nicht bekannt ist und "normal" angenommen wurde */
  purityKnown: boolean;
  clock: number;
  shards: number;
  status: MachineStatus;
  productivity?: number;
  circuit?: number;
  pos: Pos;
}

export interface Generator {
  id: string;
  building: string;
  fuel: string | null;
  clock: number;
  /** Leistung in MW bei aktueller Taktrate, falls bestimmbar */
  power: number;
  circuit?: number;
  pos: Pos;
}

export interface Circuit {
  id: number;
  /** MW: Leistung der laufenden Generatoren (inkl. Alien Power Augmenter), ohne Boost */
  production: number;
  /** MW: aktueller Verbrauch aller Gebäude im Netz zum Zeitpunkt des Speicherns */
  consumption: number;
  /** MW: zusätzliche Leistung durch Strom-Boost (Alien Power Augmenter) */
  boost?: number;
  /** Batterien und maximale Kapazität */
  batteryCapacity: number;
  fuseTripped: boolean;
}

export interface Snapshot {
  schema: number;
  id: string;
  createdAt: string;
  uploadedBy: string;
  source: 'save' | 'live';
  save: {
    fileName: string;
    sessionName: string;
    /** Zeitpunkt, zu dem das Spiel gespeichert hat (ISO) */
    savedAt: string | null;
    playtimeSeconds: number | null;
    buildVersion: number | null;
  };
  elevator: {
    /** aktuelle Phase, deren Teile gerade geliefert werden (1..5), 6 = fertig */
    phase: number;
    /** bereits gelieferte Mengen für die aktuelle Phase */
    delivered: { item: string; amount: number }[];
  };
  unlockedRecipes: string[];
  machines: Machine[];
  extractors: Extractor[];
  generators: Generator[];
  circuits: Circuit[];
  /** Lagerbestand über alle Container, Lager und das Dimensionsdepot */
  storage: { item: string; amount: number }[];
  /** Dimensionsdepot (Teil von storage) */
  depot: { item: string; amount: number }[];
  /** Belegte Rasterzellen (8 m) von Fundamenten, für die Kartenansicht */
  foundations: { cell: number; cells: [number, number][] };
  /** Hinweise der Auswertung, z. B. unbekannte Gebäude */
  warnings: string[];
}

export interface SnapshotMeta {
  id: string;
  createdAt: string;
  uploadedBy: string;
  source: Snapshot['source'];
  fileName: string;
  savedAt: string | null;
  machines: number;
  /** Zu diesem Stand gibt es Kartendaten */
  hasMap?: boolean;
}

export const metaOf = (s: Snapshot): SnapshotMeta => ({
  id: s.id, createdAt: s.createdAt, uploadedBy: s.uploadedBy, source: s.source,
  fileName: s.save.fileName, savedAt: s.save.savedAt, machines: s.machines.length,
});

/** Grobe Prüfung, damit keine kaputten Daten gespeichert werden */
export function isSnapshot(v: unknown): v is Snapshot {
  if (!v || typeof v !== 'object') return false;
  const s = v as Partial<Snapshot>;
  return s.schema === SNAPSHOT_SCHEMA && typeof s.id === 'string' && Array.isArray(s.machines)
    && Array.isArray(s.extractors) && Array.isArray(s.storage) && typeof s.elevator?.phase === 'number';
}
