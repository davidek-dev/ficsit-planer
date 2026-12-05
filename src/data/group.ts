/**
 * Gruppenspezifische Vorgaben, solange noch kein Spielstand synchronisiert wurde.
 */

/** Alternativrezepte, die laut Gruppe freigeschaltet sind (aus dem Phase-5-Planungsdokument) */
export const KNOWN_ALTERNATES = [
  'Recipe_Alternate_PureIronIngot_C',
  'Recipe_Alternate_PureQuartzCrystal_C',
  'Recipe_Alternate_PureCopperIngot_C',
  'Recipe_Alternate_PureCateriumIngot_C',
  'Recipe_Alternate_AdheredIronPlate_C',
  'Recipe_Alternate_EncasedIndustrialBeam_C',
];

/** Gesamtplan aus den Dokumenten "Satisfactory Endgame Items/Building Tree" (satisfactory-calculator.com) */
export const PHASE5_IMPORT = {
  name: 'Phase 5 – Gesamtplan aus euren Dokumenten',
  note: 'Importiert aus "Satisfactory Endgame Items" und "Satisfactory Endgame Building Tree". Ziele und Alternativrezepte übernommen, alles andere neu berechnet.',
  targets: [
    { item: 'Desc_SpaceElevatorPart_12_C', rate: 2 },
    { item: 'Desc_SpaceElevatorPart_11_C', rate: 2 },
    { item: 'Desc_SpaceElevatorPart_10_C', rate: 4 },
    { item: 'Desc_SpaceElevatorPart_9_C', rate: 2 },
  ],
  /** Gesamtleistung laut Dokument, zum Vergleich */
  referencePowerMW: 35945,
};
