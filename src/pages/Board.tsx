/**
 * Aufgaben als Kanban-Board: Offen, In Arbeit, Fertig.
 * Epic = Plan (die Fabrik, die gebaut wird), Meilenstein = Aufzugphase (automatisch aus dem Plan).
 * Bedienung: Karte ziehen oder Pfeile nutzen, Klick öffnet die Karte, oben schnell hinzufügen.
 */
import { useMemo, useState, type DragEvent } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, ArrowRight, ChevronRight, KanbanSquare, Plus, Trash2, X } from 'lucide-react';
import { DEFAULT_CURRENT_PHASE } from '../data/phases';
import { ApiError } from '../lib/api';
import { milestoneOf, newCard, useBoard, useMutateBoard } from '../lib/board';
import { useFullPlans, useLatestSnapshot } from '../lib/hooks';
import { PLAYERS, getSettings, needsLogin } from '../lib/settings';
import { PasswordDialog } from '../components/PasswordDialog';
import { Notice } from '../components/ui';
import type { Card, Column } from '../shared/board';
import type { SavedPlan } from '../shared/plan';

const COLUMNS: { id: Column; label: string }[] = [
  { id: 'todo', label: 'Offen' }, { id: 'doing', label: 'In Arbeit' }, { id: 'done', label: 'Fertig' },
];
const NEXT: Record<Column, Column | null> = { todo: 'doing', doing: 'done', done: null };
const PREV: Record<Column, Column | null> = { todo: null, doing: 'todo', done: 'doing' };

export function BoardPage() {
  const { data: boardRes, isLoading } = useBoard();
  const { data: plans } = useFullPlans();
  const { data: snapshot } = useLatestSnapshot();
  const mutate = useMutateBoard();
  const phase = snapshot?.elevator.phase ?? DEFAULT_CURRENT_PHASE;
  const [who, setWho] = useState<string>('alle');
  const [epic, setEpic] = useState<string>('alle');
  const [milestone, setMilestone] = useState<string>('alle');
  const [title, setTitle] = useState('');
  const [open, setOpen] = useState<Card | null>(null);
  const [error, setError] = useState('');
  const [login, setLogin] = useState<null | (() => void)>(null);
  const [dragOver, setDragOver] = useState<Column | null>(null);
  const [folded, setFolded] = useState<Record<string, boolean>>({});

  const planById = useMemo(() => new Map((plans ?? []).map((p) => [p.id, p])), [plans]);
  const milestoneOfCard = (c: Card) => (c.planId ? milestoneOf(planById.get(c.planId), phase) : 'Ohne Epic');
  const cards = boardRes?.data.cards ?? [];
  const milestones = [...new Set(cards.map(milestoneOfCard))].sort();
  const visible = cards.filter((c) =>
    (who === 'alle' || (who === 'offen' ? !c.who : c.who === who))
    && (epic === 'alle' || c.planId === (epic === 'ohne' ? '' : epic))
    && (milestone === 'alle' || milestoneOfCard(c) === milestone));

  const run = (op: (cards: Card[]) => Card[]) => {
    const go = () => mutate(op).catch((e) => {
      setError(e instanceof ApiError ? e.message : (e as Error).message);
      if (e instanceof ApiError && e.status === 401) setLogin(() => () => void mutate(op));
    });
    if (needsLogin()) setLogin(() => () => void go()); else void go();
  };
  const update = (id: string, patch: Partial<Card>) =>
    run((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch, updatedAt: new Date().toISOString() } : c)));
  const add = () => {
    if (!title.trim()) return;
    const card = newCard({ title: title.trim(), planId: epic !== 'alle' && epic !== 'ohne' ? epic : '', who: who !== 'alle' && who !== 'offen' ? who : '' });
    run((cs) => [...cs, card]);
    setTitle('');
  };
  const onDrop = (e: DragEvent, col: Column) => {
    e.preventDefault();
    setDragOver(null);
    const id = e.dataTransfer.getData('text/plain');
    if (id) update(id, { column: col, order: Date.now() });
  };
  const me = getSettings().userName;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="title">Aufgaben <span className="chip-inline lime" aria-hidden="true"><KanbanSquare /></span><br />wer baut was</h1>
          <p className="subtitle">Jeder Plan ist ein Epic. Im Planer erzeugt „Aufgaben anlegen“ die Karten, hier verteilt ihr sie und schiebt sie weiter.</p>
        </div>
      </header>

      <section className="card" style={{ padding: 'var(--s-4)' }}>
        <div className="row wrap" style={{ gap: 'var(--s-3)' }}>
          <form className="row" style={{ flex: 1, minWidth: 377 }} onSubmit={(e) => { e.preventDefault(); add(); }}>
            <input className="input" style={{ flex: 1 }} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Neue Aufgabe, z. B. Fundamente für die Kupferfabrik legen" aria-label="Neue Aufgabe" />
            <button className="btn primary" type="submit"><Plus aria-hidden="true" />Hinzufügen</button>
          </form>
          <select className="input small" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Person">
            <option value="alle">Alle Personen</option>
            {me && <option value={me}>Nur meine</option>}
            <option value="offen">Ohne Person</option>
            {PLAYERS.filter((p) => p !== me).map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <select className="input small" value={epic} onChange={(e) => setEpic(e.target.value)} aria-label="Epic" style={{ maxWidth: 260 }}>
            <option value="alle">Alle Epics</option>
            {(plans ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            <option value="ohne">Ohne Epic</option>
          </select>
          <select className="input small" value={milestone} onChange={(e) => setMilestone(e.target.value)} aria-label="Meilenstein">
            <option value="alle">Alle Meilensteine</option>
            {milestones.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>
      </section>
      {error && <Notice kind="bad">{error}</Notice>}
      {!isLoading && cards.length === 0 && (
        <Notice>Noch keine Aufgaben. Öffne einen Plan im <Link to="/planer">Planer</Link> und klicke im Tab „Aufgaben“ auf „Aufgaben anlegen“ – oder schreib oben eine eigene.</Notice>
      )}

      <div className="grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', alignItems: 'start' }}>
        {COLUMNS.map((col) => {
          const list = visible.filter((c) => c.column === col.id).sort((a, b) => a.order - b.order);
          return (
            <section key={col.id} className={`kanban-col ${dragOver === col.id ? 'over' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDragOver(col.id); }} onDragLeave={() => setDragOver(null)} onDrop={(e) => onDrop(e, col.id)}
              aria-label={col.label}>
              <div className="row between" style={{ padding: '0 var(--s-2) var(--s-3)' }}>
                <h2 className="card-title">{col.label}</h2>
                <span className="dot" style={{ fontSize: 'var(--fs-h3)' }}>{list.length}</span>
              </div>
              <div className="stack" style={{ gap: 'var(--s-2)' }}>
                {groupByEpic(list).map(([planId, group]) => {
                  const plan = planById.get(planId);
                  const key = `${col.id}:${planId}`;
                  const collapsed = folded[key] ?? group.length > 6;
                  return (
                    <div key={planId} className="kanban-group">
                      <button className="kanban-group-head" aria-expanded={!collapsed} onClick={() => setFolded((f) => ({ ...f, [key]: !collapsed }))}>
                        <ChevronRight aria-hidden="true" size={16} style={{ transform: collapsed ? 'none' : 'rotate(90deg)', transition: 'transform var(--dur)', flex: 'none' }} />
                        <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left' }} title={plan?.name}>{plan?.name ?? 'Ohne Epic'}</span>
                        <span className="badge plan">{planId ? milestoneOf(plan, phase) : 'Ohne Epic'}</span>
                        <span className="num muted">{group.length}</span>
                      </button>
                      {!collapsed && group.map((c) => (
                        <article key={c.id} className="kanban-card" draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', c.id)} onClick={() => setOpen(c)}>
                          <div style={{ fontWeight: 500, lineHeight: 1.35 }}>{c.title}</div>
                          {c.note && <div className="muted" style={{ fontSize: 'var(--fs-caption)', marginTop: 4, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{c.note}</div>}
                          <div className="row between" style={{ marginTop: 'var(--s-3)' }}>
                            <select className="input small" value={c.who} onClick={(e) => e.stopPropagation()} onChange={(e) => update(c.id, { who: e.target.value })} aria-label="Wer baut das?" style={{ height: 30, width: 140 }}>
                              <option value="">– offen –</option>
                              {PLAYERS.map((p) => <option key={p} value={p}>{p}</option>)}
                            </select>
                            <span className="row" style={{ gap: 4 }}>
                              {PREV[c.column] && <button className="btn icon small ghost" style={{ width: 30, height: 30 }} aria-label="Zurück" onClick={(e) => { e.stopPropagation(); update(c.id, { column: PREV[c.column]! }); }}><ArrowLeft /></button>}
                              {NEXT[c.column] && <button className="btn icon small" style={{ width: 30, height: 30 }} aria-label="Weiter" onClick={(e) => { e.stopPropagation(); update(c.id, { column: NEXT[c.column]! }); }}><ArrowRight /></button>}
                            </span>
                          </div>
                        </article>
                      ))}
                    </div>
                  );
                })}
                {list.length === 0 && <div className="kanban-empty">Hierher ziehen</div>}
              </div>
            </section>
          );
        })}
      </div>

      {open && <CardDialog card={open} plans={plans ?? []} onClose={() => setOpen(null)}
        onSave={(patch) => { update(open.id, patch); setOpen(null); }}
        onDelete={() => { if (window.confirm('Aufgabe löschen?')) { run((cs) => cs.filter((c) => c.id !== open.id)); setOpen(null); } }} />}
      {login && <PasswordDialog onCancel={() => setLogin(null)} onDone={() => { const a = login; setLogin(null); a(); }} />}
    </div>
  );
}

/** Karten einer Spalte nach Epic gruppiert; Epics mit der ältesten Karte zuerst, ohne Epic zuletzt */
function groupByEpic(list: Card[]): [string, Card[]][] {
  const m = new Map<string, Card[]>();
  for (const c of list) m.set(c.planId, [...(m.get(c.planId) ?? []), c]);
  return [...m.entries()].sort((a, b) => (a[0] === '' ? 1 : b[0] === '' ? -1 : a[1][0].order - b[1][0].order));
}

function CardDialog({ card, plans, onClose, onSave, onDelete }: {
  card: Card; plans: SavedPlan[]; onClose: () => void; onSave: (p: Partial<Card>) => void; onDelete: () => void;
}) {
  const [title, setTitle] = useState(card.title);
  const [note, setNote] = useState(card.note);
  const [who, setWho] = useState(card.who);
  const [planId, setPlanId] = useState(card.planId);
  const [column, setColumn] = useState(card.column);
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Aufgabe bearbeiten" onClick={onClose} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <form className="dialog" style={{ width: 560 }} onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); onSave({ title, note, who, planId, column }); }}>
        <div className="row between"><h2>Aufgabe</h2><button type="button" className="btn icon small ghost" onClick={onClose} aria-label="Schließen"><X /></button></div>
        <label className="field"><span>Titel</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus /></label>
        <label className="field"><span>Notiz</span><textarea className="input" style={{ height: 89, padding: 'var(--s-3) var(--s-4)', borderRadius: 'var(--r-l)', resize: 'vertical' }} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <label className="field"><span>Wer baut das?</span>
            <select className="input small" value={who} onChange={(e) => setWho(e.target.value)}><option value="">– offen –</option>{PLAYERS.map((p) => <option key={p} value={p}>{p}</option>)}</select>
          </label>
          <label className="field"><span>Epic (Plan)</span>
            <select className="input small" value={planId} onChange={(e) => setPlanId(e.target.value)}><option value="">Ohne Epic</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          </label>
        </div>
        <div className="segment" role="radiogroup" aria-label="Spalte" style={{ alignSelf: 'flex-start' }}>
          {COLUMNS.map((c) => <button key={c.id} type="button" role="radio" aria-checked={column === c.id} className={column === c.id ? 'on' : ''} onClick={() => setColumn(c.id)}>{c.label}</button>)}
        </div>
        <div className="row between">
          <button type="button" className="btn ghost" onClick={onDelete}><Trash2 aria-hidden="true" />Löschen</button>
          <div className="row">{card.planId && <Link to={`/planer/${card.planId}`} className="btn">Zum Plan</Link>}<button type="submit" className="btn primary">Speichern</button></div>
        </div>
      </form>
    </div>
  );
}
