/**
 * Geräte-Einstellungen im localStorage (Passwort, Name, Farbschema).
 * localStorage kann in manchen Umgebungen fehlen oder werfen – deshalb immer mit try/catch.
 */
import { useSyncExternalStore } from 'react';
import { setLang, type Lang } from '../calc/gamedata';

export type ThemePref = 'system' | 'light' | 'dark';
export interface Settings { password: string; userName: string; theme: ThemePref; lang: Lang }

const KEY = 'ficsit-planer:settings';
const DEFAULTS: Settings = { password: '', userName: '', theme: 'system', lang: 'de' };
let memory: Settings = load();
setLang(memory.lang);
const listeners = new Set<() => void>();

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

export function getSettings(): Settings { return memory; }

export function updateSettings(patch: Partial<Settings>) {
  memory = { ...memory, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(memory)); } catch { /* nur im Speicher */ }
  setLang(memory.lang);
  listeners.forEach((l) => l());
  applyTheme();
}

export function useSettings(): Settings {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => memory);
}

/** Setzt data-theme auf <html> passend zur Einstellung bzw. Systemvorgabe */
export function applyTheme() {
  const pref = memory.theme;
  const dark = pref === 'dark' || (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

export const PLAYERS = ['David', 'Waldemar', 'Gianluca'];

/** Muss sich dieses Gerät erst anmelden, bevor es schreiben darf? */
export function needsLogin(): boolean {
  return !memory.password || !memory.userName;
}
