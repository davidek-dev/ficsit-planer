/**
 * Kanban-Board der Gruppe (über /api/board geteilt).
 * Epic = Plan (eine Fabrik, die gebaut werden soll). Der Meilenstein wird aus dem Plan
 * abgeleitet (Weltraumaufzug-Phase), siehe src/lib/board.ts.
 */
export type Column = 'todo' | 'doing' | 'done';

export interface Subtask {
  id: string;
  title: string;
  /** Zugewiesene Personen; leer = übernimmt, wer die Aufgabe hat */
  who: string[];
  done: boolean;
}

export interface Card {
  id: string;
  title: string;
  note: string;
  column: Column;
  /** Wer kümmert sich? Mehrere möglich, leer = offen */
  who: string[];
  subtasks: Subtask[];
  /** ID des Plans, zu dem die Aufgabe gehört (Epic); leer = ohne Epic */
  planId: string;
  /** Rezeptzeile im Plan, aus der die Aufgabe erzeugt wurde */
  recipe?: string;
  order: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface Board { cards: Card[] }

export const EMPTY_BOARD: Board = { cards: [] };

const isWho = (v: unknown) => v === undefined || typeof v === 'string' || (Array.isArray(v) && v.every((x) => typeof x === 'string'));

export function isBoard(v: unknown): v is Board {
  return !!v && typeof v === 'object' && Array.isArray((v as Board).cards)
    && (v as Board).cards.every((c) => typeof c.id === 'string' && typeof c.title === 'string' && ['todo', 'doing', 'done'].includes(c.column)
      && isWho(c.who) && (c.subtasks === undefined || (Array.isArray(c.subtasks) && c.subtasks.every((s) => typeof s.id === 'string' && typeof s.title === 'string' && isWho(s.who)))));
}

const toList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : typeof v === 'string' && v ? [v] : []);

/** Ältere Karten (eine Person als Text, keine Unteraufgaben) auf das aktuelle Format bringen */
export function normalizeBoard(b: Board | undefined | null): Board {
  if (!b?.cards) return EMPTY_BOARD;
  return {
    cards: b.cards.map((c) => ({
      ...c,
      who: toList(c.who),
      subtasks: (c.subtasks ?? []).map((s) => ({ ...s, who: toList(s.who), done: !!s.done })),
    })),
  };
}

/** Alle Personen einer Karte, auch die nur bei Unteraufgaben eingetragenen */
export const peopleOf = (c: Card) => new Set([...c.who, ...c.subtasks.flatMap((s) => s.who)]);
