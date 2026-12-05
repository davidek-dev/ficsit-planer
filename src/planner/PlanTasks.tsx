/**
 * Aufgaben eines gespeicherten Plans auf dem Kanban-Board: anlegen, verteilen, Status setzen.
 */
import { useState } from 'react';
import { Link } from 'react-router';
import { KanbanSquare, Plus } from 'lucide-react';
import type { PlanResult } from '../calc/planner';
import { ApiError } from '../lib/api';
import { tasksFromPlan, useBoard, useMutateBoard } from '../lib/board';
import { needsLogin } from '../lib/settings';
import { PeoplePicker } from '../components/PeoplePicker';
import { PasswordDialog } from '../components/PasswordDialog';
import { Notice } from '../components/ui';
import type { Card, Column } from '../shared/board';
import type { ChecklistEntry } from '../shared/plan';

const RAW_TITLE = 'Rohstoffe erschließen';
const COLS: { id: Column; label: string }[] = [{ id: 'todo', label: 'Offen' }, { id: 'doing', label: 'In Arbeit' }, { id: 'done', label: 'Fertig' }];

export function PlanTasks({ planId, result, checklist }: { planId: string; result: PlanResult; checklist: Record<string, ChecklistEntry> }) {
  const { data, isLoading } = useBoard();
  const mutate = useMutateBoard();
  const [error, setError] = useState('');
  const [login, setLogin] = useState<null | (() => void)>(null);
  const cards = (data?.data.cards ?? []).filter((c) => c.planId === planId).sort((a, b) => a.order - b.order);

  const run = (op: (cs: Card[]) => Card[]) => {
    const go = () => mutate(op).then(() => setError('')).catch((e) => {
      setError((e as Error).message);
      if (e instanceof ApiError && e.status === 401) setLogin(() => () => void go());
    });
    if (needsLogin()) setLogin(() => () => void go()); else void go();
  };
  const update = (id: string, patch: Partial<Card>) =>
    run((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch, updatedAt: new Date().toISOString() } : c)));
  const create = () => {
    // Bisherige Checkliste übernehmen (wer, fertig), damit nichts verloren geht
    const fresh = tasksFromPlan(planId, result).map((c, i) => {
      const e = c.recipe ? checklist[c.recipe] : undefined;
      return { ...c, order: Date.now() + i, who: e?.who ? [e.who] : [], column: (e?.done ? 'done' : 'todo') as Column };
    });
    run((cs) => {
      const have = new Set(cs.filter((c) => c.planId === planId).map((c) => c.recipe ?? c.title));
      // Ältere Karte „Rohstoffe erschließen“ ohne Unteraufgaben bekommt sie nachgereicht
      const subs = fresh.find((c) => c.title === RAW_TITLE)?.subtasks ?? [];
      const upgraded = cs.map((c) => (c.planId === planId && c.title === RAW_TITLE && c.subtasks.length === 0 ? { ...c, subtasks: subs } : c));
      return [...upgraded, ...fresh.filter((c) => !have.has(c.recipe ?? c.title))];
    });
  };
  const missing = result.lines.filter((l) => !cards.some((c) => c.recipe === l.recipe)).length
    + (cards.some((c) => c.title === RAW_TITLE && c.subtasks.length === 0) && result.raw.length > 0 ? 1 : 0);

  return (
    <div className="stack">
      {error && <Notice kind="bad">{error}</Notice>}
      <div className="row between">
        <span className="muted">{cards.length === 0 ? 'Für diesen Plan gibt es noch keine Aufgaben.' : `${cards.filter((c) => c.column === 'done').length} von ${cards.length} Aufgaben fertig`}</span>
        <span className="row">
          {(cards.length === 0 || missing > 0) && !isLoading && (
            <button className="btn primary" onClick={create}><Plus aria-hidden="true" />{cards.length === 0 ? 'Aufgaben anlegen' : 'Aufgaben ergänzen'}</button>
          )}
          <Link to="/aufgaben" className="btn"><KanbanSquare aria-hidden="true" />Zum Board</Link>
        </span>
      </div>
      {cards.length > 0 && (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Aufgabe</th><th style={{ width: 300 }}>Status</th><th style={{ width: 140 }}>Wer baut das?</th></tr></thead>
          <tbody>
            {cards.map((c) => (
              <tr key={c.id} style={c.column === 'done' ? { opacity: 0.6 } : undefined}>
                <td><div style={{ fontWeight: 500 }}>{c.title}</div>{c.note && <div className="muted" style={{ fontSize: 'var(--fs-caption)' }}>{c.note}</div>}
                  {c.subtasks.length > 0 && <div className="muted" style={{ fontSize: 'var(--fs-caption)' }}>{c.subtasks.filter((t) => t.done).length}/{c.subtasks.length} Unteraufgaben · im <Link to="/aufgaben">Board</Link> verteilen</div>}</td>
                <td>
                  <div className="segment" role="radiogroup" aria-label={`Status ${c.title}`}>
                    {COLS.map((col) => <button key={col.id} role="radio" aria-checked={c.column === col.id} className={c.column === col.id ? 'on' : ''} onClick={() => update(c.id, { column: col.id })}>{col.label}</button>)}
                  </div>
                </td>
                <td>
                  <PeoplePicker value={c.who} onChange={(w) => update(c.id, { who: w })} />
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {login && <PasswordDialog onCancel={() => setLogin(null)} onDone={() => { const a = login; setLogin(null); a(); }} />}
    </div>
  );
}
