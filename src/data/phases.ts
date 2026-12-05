/**
 * Kosten der Weltraumaufzug-Phasen (Project Assembly).
 * Diese Werte stehen nicht in den Docs-Dateien des Spiels.
 * Quelle: https://satisfactory.wiki.gg/wiki/Project_Assembly (Stand Spielversion 1.2)
 */
export interface Phase {
  phase: number;
  name: { de: string; en: string };
  cost: { item: string; amount: number }[];
}

export const PHASES: Phase[] = [
  { phase: 1, name: { de: 'Verteilerplattform', en: 'Distribution Platform' }, cost: [{ item: 'Desc_SpaceElevatorPart_1_C', amount: 50 }] },
  {
    phase: 2, name: { de: 'Konstruktionsdock', en: 'Construction Dock' },
    cost: [
      { item: 'Desc_SpaceElevatorPart_1_C', amount: 1000 },
      { item: 'Desc_SpaceElevatorPart_2_C', amount: 1000 },
      { item: 'Desc_SpaceElevatorPart_3_C', amount: 100 },
    ],
  },
  {
    phase: 3, name: { de: 'Hauptkörper', en: 'Main Body' },
    cost: [
      { item: 'Desc_SpaceElevatorPart_2_C', amount: 2500 },
      { item: 'Desc_SpaceElevatorPart_4_C', amount: 500 },
      { item: 'Desc_SpaceElevatorPart_5_C', amount: 100 },
    ],
  },
  {
    phase: 4, name: { de: 'Antrieb', en: 'Propulsion' },
    cost: [
      { item: 'Desc_SpaceElevatorPart_7_C', amount: 500 }, // Assembly Director System
      { item: 'Desc_SpaceElevatorPart_6_C', amount: 500 }, // Magnetic Field Generator
      { item: 'Desc_SpaceElevatorPart_8_C', amount: 250 }, // Thermal Propulsion Rocket
      { item: 'Desc_SpaceElevatorPart_9_C', amount: 100 }, // Nuclear Pasta
    ],
  },
  {
    phase: 5, name: { de: 'Montage', en: 'Assembly' },
    cost: [
      { item: 'Desc_SpaceElevatorPart_9_C', amount: 1000 }, // Nuclear Pasta
      { item: 'Desc_SpaceElevatorPart_10_C', amount: 1000 }, // Biochemical Sculptor
      { item: 'Desc_SpaceElevatorPart_12_C', amount: 256 }, // AI Expansion Server
      { item: 'Desc_SpaceElevatorPart_11_C', amount: 200 }, // Ballistic Warp Drive
    ],
  },
];

/** Aktuelle Phase, solange kein Spielstand synchronisiert wurde. */
export const DEFAULT_CURRENT_PHASE = 4;
