/**
 * Typisierter Zugriff auf src/data/gamedata.json (erzeugt von scripts/build-gamedata.ts).
 */
import raw from '../data/gamedata.json';

export type Form = 'solid' | 'liquid' | 'gas';
export interface Name { en: string; de: string }
export interface Item { id: string; name: Name; form: Form; raw: boolean; sink: number; energy: number; icon: string | null }
export interface Amount { item: string; amount: number }
export interface Recipe {
  id: string; name: Name; building: string; duration: number; alternate: boolean;
  inputs: Amount[]; outputs: Amount[];
  variablePower?: { min: number; max: number };
  plannerExcluded?: boolean;
}
export interface Building {
  id: string; name: Name; kind: 'manufacturer' | 'extractor' | 'generator' | 'well' | 'pressurizer';
  power: number; powerExponent: number; boostPowerExponent: number; sloopSlots: number;
  extractPerMin?: number; allowedResources?: string[]; powerProduction?: number;
  buildCost: Amount[]; icon: string | null;
}
export interface Transport { id: string; name: Name; rate: number }
export interface GameData {
  gameVersion: string; generatedAt: string;
  items: Record<string, Item>; recipes: Record<string, Recipe>; buildings: Record<string, Building>;
  belts: Transport[]; pipes: Transport[]; recipeSchematic: Record<string, string>;
}

export const GD = raw as unknown as GameData;

export type Lang = 'de' | 'en';
let lang: Lang = 'de';
export const setLang = (l: Lang) => { lang = l; };
export const getLang = () => lang;

/** Gebäude zu einer ID, egal ob Build_X_C oder Desc_X_C übergeben wird */
export const buildingOf = (id: string) => GD.buildings[id] ?? GD.buildings[id.replace(/^Desc_/, 'Build_')];
export const itemName = (id: string) => GD.items[id]?.name[lang] ?? buildingOf(id)?.name[lang] ?? id;
/** Icon-Pfad für Items und Gebäude */
export const iconOf = (id: string): string | null => GD.items[id]?.icon ?? buildingOf(id)?.icon ?? null;
export const recipeName = (id: string) => GD.recipes[id]?.name[lang] ?? id;
export const buildingName = (id: string) => buildingOf(id)?.name[lang] ?? id;
export const isFluid = (id: string) => GD.items[id]?.form !== 'solid' && GD.items[id] !== undefined;
export const unit = (id: string) => (isFluid(id) ? 'm³/min' : '/min');

/** Ein- und Ausgaben eines Rezepts pro Minute bei 100 % Taktrate */
export function perMinute(recipe: Recipe) {
  const f = 60 / recipe.duration;
  return {
    inputs: recipe.inputs.map((a) => ({ item: a.item, rate: a.amount * f })),
    outputs: recipe.outputs.map((a) => ({ item: a.item, rate: a.amount * f })),
  };
}

/** Durchschnittlicher Stromverbrauch eines Gebäudes mit diesem Rezept bei 100 % (MW) */
export function recipePower(recipe: Recipe): number {
  if (recipe.variablePower) return (recipe.variablePower.min + recipe.variablePower.max) / 2;
  return GD.buildings[recipe.building]?.power ?? 0;
}

/** Stromverbrauch bei Taktrate `clock` (1 = 100 %) und Somersloop-Verstärkung `boost` (1 = ohne, 2 = voll) */
export function powerAt(recipe: Recipe, clock: number, boost = 1): number {
  const b = GD.buildings[recipe.building];
  const exp = b?.powerExponent ?? 1.321929;
  const bexp = b?.boostPowerExponent ?? 2;
  return recipePower(recipe) * Math.pow(clock, exp) * Math.pow(boost, bexp);
}

/** Standardrezepte (keine Alternativrezepte), die der Planer nutzen darf */
export const defaultRecipeIds = () =>
  Object.values(GD.recipes).filter((r) => !r.alternate && !r.plannerExcluded).map((r) => r.id);

export const alternateRecipeIds = () => Object.values(GD.recipes).filter((r) => r.alternate).map((r) => r.id);

/** Rezepte, die ein Item herstellen */
export const recipesFor = (item: string) => Object.values(GD.recipes).filter((r) => r.outputs.some((o) => o.item === item));
/** Rezepte, die ein Item verbrauchen */
export const recipesUsing = (item: string) => Object.values(GD.recipes).filter((r) => r.inputs.some((o) => o.item === item));
