/**
 * Gewichtung der Rohstoffe für das Ziel "Rohstoffe minimieren".
 * Gewicht = Gesamtmenge Eisenerz auf der Karte / Gesamtmenge des Rohstoffs,
 * seltene Rohstoffe zählen also mehr. Wasser ist unbegrenzt und kostet nichts.
 * Kartenmengen (pro Minute, alle Nodes mit Miner Mk.3 bei 250 %) nach
 * SatisfactoryTools (Stand 1.0, für 1.2 unverändert).
 */
export const RESOURCE_AMOUNTS: Record<string, number> = {
  Desc_OreIron_C: 92100,
  Desc_OreCopper_C: 36900,
  Desc_Stone_C: 69900,
  Desc_Coal_C: 42300,
  Desc_OreGold_C: 15000,
  Desc_LiquidOil_C: 12600,
  Desc_RawQuartz_C: 13500,
  Desc_Sulfur_C: 10800,
  Desc_OreBauxite_C: 12300,
  Desc_OreUranium_C: 2100,
  Desc_NitrogenGas_C: 12000,
  Desc_SAM_C: 10200,
  Desc_Water_C: Infinity,
};

export const resourceWeight = (item: string): number => {
  const amount = RESOURCE_AMOUNTS[item];
  if (amount === undefined) return 1;
  if (!Number.isFinite(amount)) return 0;
  return RESOURCE_AMOUNTS.Desc_OreIron_C / amount;
};

/** Reinheit einer Rohstoff-Node */
export type Purity = 'impure' | 'normal' | 'pure';
export const PURITY_FACTOR: Record<Purity, number> = { impure: 0.5, normal: 1, pure: 2 };
export const PURITY_LABEL: Record<Purity, string> = { impure: 'unrein', normal: 'normal', pure: 'rein' };

/** Maximale Taktrate mit drei Power Shards */
export const MAX_CLOCK = 2.5;
