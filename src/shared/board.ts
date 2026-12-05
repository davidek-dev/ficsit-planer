/**
 * Kanban-Board der Gruppe (über /api/board geteilt).
 * Epic = Plan (eine Fabrik, die gebaut werden soll). Der Meilenstein wird aus dem Plan
 * abgeleitet (Weltraumaufzug-Phase), siehe src/lib/milestones.ts.
 */
export type Column = 'todo' | 'doing' | 'done';

export interface Card {
  id: string;
  title: string;
  note: string;
  column: Column;
  /** Wer kümmert sich? Leer = offen */
  who: string;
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

export function isBoard(v: unknown): v is Board {
  return !!v && typeof v === 'object' && Array.isArray((v as Board).cards)
    && (v as Board).cards.every((c) => typeof c.id === 'string' && typeof c.title === 'string' && ['todo', 'doing', 'done'].includes(c.column));
}
