/**
 * Taschenrechner mit Verlauf: rechts stehen alle Rechnungen, jede mit eigenem kleinen Namen.
 * Klick auf ein Ergebnis setzt es in die Eingabe ein und kopiert es. Verlauf bleibt im Browser.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, CornerDownLeft, Sigma, Trash2, X } from 'lucide-react';
import { CalcError, evaluate, plainNumber } from '../lib/calc-expr';
import { fmt } from '../lib/format';

interface Entry { id: string; expr: string; result: number; name: string; at: string }

const KEY = 'ficsit-planer:rechner';
const load = (): Entry[] => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Entry[]; } catch { return []; }
};
const save = (e: Entry[]) => { try { localStorage.setItem(KEY, JSON.stringify(e.slice(0, 300))); } catch { /* voll oder gesperrt */ } };

/** Ergebnis lesbar: deutsches Format, bis zu 6 Nachkommastellen ohne Nullen am Ende */
const pretty = (v: number) => {
  const s = fmt(v, 6);
  return s.includes(',') ? s.replace(/0+$/, '').replace(/,$/, '') : s;
};

const KEYS: { label: string; insert?: string; action?: 'clear' | 'back' | 'eq'; wide?: boolean; kind?: 'op' | 'fn' | 'eq' }[] = [
  { label: 'C', action: 'clear', kind: 'fn' }, { label: '⌫', action: 'back', kind: 'fn' }, { label: '(', insert: '(', kind: 'fn' }, { label: ')', insert: ')', kind: 'fn' }, { label: '÷', insert: '÷', kind: 'op' },
  { label: '7', insert: '7' }, { label: '8', insert: '8' }, { label: '9', insert: '9' }, { label: '×', insert: '×', kind: 'op' }, { label: 'xʸ', insert: '^', kind: 'op' },
  { label: '4', insert: '4' }, { label: '5', insert: '5' }, { label: '6', insert: '6' }, { label: '−', insert: '−', kind: 'op' }, { label: '%', insert: '%', kind: 'op' },
  { label: '1', insert: '1' }, { label: '2', insert: '2' }, { label: '3', insert: '3' }, { label: '+', insert: '+', kind: 'op' }, { label: 'auf', insert: 'auf(', kind: 'fn' },
  { label: '0', insert: '0' }, { label: ',', insert: ',' }, { label: 'ans', insert: 'ans', kind: 'fn' }, { label: '=', action: 'eq', wide: true, kind: 'eq' },
];

export function CalculatorPage() {
  const [expr, setExpr] = useState('');
  const [history, setHistory] = useState<Entry[]>(load);
  const [copied, setCopied] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const ans = history[0]?.result ?? 0;
  useEffect(() => save(history), [history]);

  const preview = useMemo(() => {
    if (!expr.trim()) return { ok: false as const, msg: '' };
    try { return { ok: true as const, v: evaluate(expr, ans) }; } catch (e) { return { ok: false as const, msg: e instanceof CalcError ? e.message : 'Fehler' }; }
  }, [expr, ans]);

  /** Text an der Cursorposition einfügen und den Cursor dahinter setzen */
  const insert = (text: string) => {
    const el = input.current;
    const a = el?.selectionStart ?? expr.length;
    const b = el?.selectionEnd ?? expr.length;
    const next = expr.slice(0, a) + text + expr.slice(b);
    setExpr(next);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(a + text.length, a + text.length); });
  };
  const backspace = () => {
    const el = input.current;
    const a = el?.selectionStart ?? expr.length;
    const b = el?.selectionEnd ?? expr.length;
    if (a !== b) { setExpr(expr.slice(0, a) + expr.slice(b)); requestAnimationFrame(() => el?.setSelectionRange(a, a)); return; }
    if (a === 0) return;
    setExpr(expr.slice(0, a - 1) + expr.slice(a));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(a - 1, a - 1); });
  };
  const commit = () => {
    if (!preview.ok) return;
    const e: Entry = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, expr: expr.trim(), result: preview.v, name: '', at: new Date().toISOString() };
    setHistory((h) => [e, ...h]);
    setExpr('');
    input.current?.focus();
  };
  const copy = async (e: Entry) => {
    try { await navigator.clipboard.writeText(plainNumber(e.result)); } catch { /* Zwischenablage gesperrt */ }
    setCopied(e.id);
    window.setTimeout(() => setCopied((c) => (c === e.id ? null : c)), 1200);
  };
  const rename = (id: string, name: string) => setHistory((h) => h.map((x) => (x.id === id ? { ...x, name } : x)));

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="title">Rechner <span className="chip-inline lime" aria-hidden="true"><Sigma /></span></h1>
          <p className="subtitle">Rechnen mit Verlauf. Klick auf ein Ergebnis rechts setzt es in die Eingabe ein und kopiert es. Komma oder Punkt als Dezimalzeichen.</p>
        </div>
      </header>
      <div className="calc-layout">
        <section className="card calc-main">
          <label className="sr-only" htmlFor="calc-input">Rechnung</label>
          <input
            id="calc-input" ref={input} className="calc-input" value={expr} autoFocus autoComplete="off" spellCheck={false}
            placeholder="z. B. 812,4 / 120 oder auf(240 × 2,5 / 60)"
            onChange={(e) => setExpr(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); commit(); }
              if (e.key === 'Escape') { e.preventDefault(); setExpr(''); }
            }}
          />
          <div className="calc-preview" aria-live="polite">
            {preview.ok ? <span><span className="muted" style={{ fontSize: 'var(--fs-h3)', marginRight: 12 }}>=</span><span className="dot">{pretty(preview.v)}</span></span> : <span className="muted">{preview.msg || 'Ergebnis erscheint hier'}</span>}
          </div>
          <div className="calc-keys">
            {KEYS.map((k) => (
              <button key={k.label} type="button" className={`calc-key ${k.kind ?? ''} ${k.wide ? 'wide' : ''}`}
                onClick={() => (k.action === 'clear' ? setExpr('') : k.action === 'back' ? backspace() : k.action === 'eq' ? commit() : insert(k.insert!))}
                aria-label={k.action === 'back' ? 'Zeichen löschen' : k.action === 'clear' ? 'Eingabe löschen' : k.action === 'eq' ? 'Ausrechnen' : undefined}>
                {k.label}
              </button>
            ))}
          </div>
          <p className="muted" style={{ fontSize: 'var(--fs-caption)', margin: 0 }}>
            Enter rechnet, Esc löscht. <code>ans</code> ist das letzte Ergebnis, <code>auf(…)</code> rundet auf (z. B. Gebäudeanzahl),
            außerdem <code>ab(…)</code>, <code>rund(…)</code>, <code>wurzel(…)</code>, <code>min(a; b)</code>, <code>max(a; b)</code>.
          </p>
        </section>

        <aside className="card calc-history" aria-label="Verlauf">
          <div className="row between" style={{ marginBottom: 'var(--s-3)' }}>
            <h2 className="card-title">Verlauf</h2>
            {history.length > 0 && (
              <button type="button" className="btn small ghost" onClick={() => { if (window.confirm('Ganzen Verlauf löschen?')) setHistory([]); }}>
                <Trash2 aria-hidden="true" />Leeren
              </button>
            )}
          </div>
          {history.length === 0 && <p className="muted" style={{ fontSize: 'var(--fs-caption)' }}>Noch keine Rechnungen. Jede Rechnung, die du mit Enter abschließt, landet hier.</p>}
          <ol className="calc-list">
            {history.map((e) => (
              <li key={e.id} className="calc-entry">
                <input className="calc-name" value={e.name} onChange={(ev) => rename(e.id, ev.target.value)} placeholder="Name …" aria-label="Name der Rechnung" />
                <button type="button" className="calc-expr" onClick={() => { setExpr(e.expr); input.current?.focus(); }} title="Rechnung wieder in die Eingabe holen">{e.expr}</button>
                <div className="row between">
                  <button type="button" className="calc-result dot" onClick={() => { insert(plainNumber(e.result)); void copy(e); }} title="In die Eingabe einsetzen und kopieren">
                    {pretty(e.result)}
                  </button>
                  <span className="row" style={{ gap: 2 }}>
                    {copied === e.id && <span className="muted" style={{ fontSize: 'var(--fs-caption)', marginRight: 4 }}>kopiert</span>}
                    <button type="button" className="btn icon small ghost" onClick={() => void copy(e)} aria-label="Ergebnis kopieren" title="Kopieren"><Copy /></button>
                    <button type="button" className="btn icon small ghost" onClick={() => insert(plainNumber(e.result))} aria-label="Ergebnis einsetzen" title="In die Eingabe einsetzen"><CornerDownLeft /></button>
                    <button type="button" className="btn icon small ghost" onClick={() => setHistory((h) => h.filter((x) => x.id !== e.id))} aria-label="Eintrag löschen" title="Löschen"><X /></button>
                  </span>
                </div>
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </div>
  );
}
