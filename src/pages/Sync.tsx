/**
 * Spielstand synchronisieren: Datei wählen oder Ordner hineinziehen, der neueste
 * Spielstand wird automatisch genommen, im Browser ausgewertet und hochgeladen.
 */
import { useRef, useState, type DragEvent } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FolderDown, HelpCircle, RefreshCw } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { dateTime, fmt } from '../lib/format';
import { useLatestSnapshot } from '../lib/hooks';
import { getSettings, needsLogin } from '../lib/settings';
import { PasswordDialog } from '../components/PasswordDialog';
import { Freshness, Notice } from '../components/ui';
import type { Snapshot } from '../shared/snapshot';
import type { MapData } from '../shared/map';

type State =
  | { kind: 'idle' }
  | { kind: 'working'; progress: number; step: string; file: string }
  | { kind: 'done'; snapshot: Snapshot }
  | { kind: 'error'; message: string };

const SAVE_PATH = '%LOCALAPPDATA%\\FactoryGame\\Saved\\SaveGames';

/** Neueste .sav-Datei aus einer Auswahl (nach Änderungsdatum) */
const newest = (files: File[]) => files.filter((f) => /\.sav$/i.test(f.name)).sort((a, b) => b.lastModified - a.lastModified)[0];

/** Alle Dateien aus hineingezogenen Ordnern einsammeln */
async function filesFromDrop(e: DragEvent): Promise<File[]> {
  const items = [...e.dataTransfer.items];
  const entries = items.map((i) => i.webkitGetAsEntry?.()).filter((x): x is FileSystemEntry => !!x);
  if (entries.length === 0) return [...e.dataTransfer.files];
  const out: File[] = [];
  const walk = async (entry: FileSystemEntry, depth: number): Promise<void> => {
    if (entry.isFile) {
      out.push(await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej)));
    } else if (entry.isDirectory && depth < 3) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      let batch: FileSystemEntry[];
      do {
        batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
        for (const b of batch) await walk(b, depth + 1);
      } while (batch.length > 0);
    }
  };
  for (const entry of entries) await walk(entry, 0);
  return out;
}

export function SyncPage() {
  const { data: latest } = useLatestSnapshot();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [over, setOver] = useState(false);
  const [login, setLogin] = useState<null | (() => void)>(null);

  const start = () => (needsLogin() ? setLogin(() => () => input.current?.click()) : input.current?.click());

  const run = (files: File[]) => {
    const file = newest(files);
    if (!file) {
      setState({ kind: 'error', message: 'Da war keine Spielstand-Datei dabei. Spielstände enden auf .sav – schau in die Hilfe unten.' });
      return;
    }
    if (needsLogin()) { setLogin(() => () => run(files)); return; }
    setState({ kind: 'working', progress: 0, step: 'Spielstand wird gelesen', file: file.name });
    const worker = new Worker(new URL('../workers/save.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = async (e: MessageEvent) => {
      const msg = e.data as { type: string; value?: number; step?: string; snapshot?: Snapshot; map?: MapData; message?: string };
      if (msg.type === 'progress') setState({ kind: 'working', progress: msg.value!, step: msg.step!, file: file.name });
      if (msg.type === 'error') {
        worker.terminate();
        console.error('Spielstand-Auswertung:', msg.message);
        setState({ kind: 'error', message: 'Der Spielstand ließ sich nicht auswerten. Speichere im Spiel einmal neu (Esc → Speichern) und versuche es dann noch einmal.' });
      }
      if (msg.type === 'done') {
        worker.terminate();
        setState({ kind: 'working', progress: 0.96, step: 'Wird hochgeladen', file: file.name });
        try {
          await api.uploadSnapshot({ ...msg.snapshot!, map: msg.map } as Snapshot);
          await qc.invalidateQueries({ queryKey: ['snapshot'] });
          setState({ kind: 'done', snapshot: msg.snapshot! });
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) { setState({ kind: 'idle' }); setLogin(() => () => run(files)); return; }
          setState({ kind: 'error', message: err instanceof Error ? err.message : 'Hochladen hat nicht geklappt.' });
        }
      }
    };
    worker.postMessage({ file, uploadedBy: getSettings().userName });
  };

  const working = state.kind === 'working';
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="title">Spielstand <span className="chip-inline lime" aria-hidden="true"><RefreshCw /></span><br />synchronisieren</h1>
          <p className="subtitle">Für den Host. Dein Spielstand bleibt auf deinem PC, hochgeladen wird nur eine kleine Zusammenfassung.</p>
        </div>
        <div className="head-actions"><Freshness snapshot={latest} /></div>
      </header>

      <section
        className="card"
        style={{ padding: 'var(--s-6)', border: over ? '2px dashed var(--accent-edge)' : undefined, textAlign: 'center' }}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={async (e) => { e.preventDefault(); setOver(false); run(await filesFromDrop(e)); }}
        aria-label="Spielstand hier ablegen"
      >
        {working ? (
          <div className="stack" style={{ alignItems: 'center', gap: 'var(--s-4)' }}>
            <span className="dot dot-xl num" aria-live="polite">{Math.round(state.progress * 100)}<span style={{ fontSize: '0.45em' }}>%</span></span>
            <div className="bar" style={{ width: 377 }}><i style={{ width: `${state.progress * 100}%`, transition: 'width 200ms' }} /></div>
            <p className="muted" style={{ margin: 0 }}>{state.step} · {state.file}</p>
          </div>
        ) : (
          <div className="stack" style={{ alignItems: 'center', gap: 'var(--s-4)' }}>
            <button className="btn primary" style={{ height: 89, padding: '0 var(--s-6)', fontSize: 'var(--fs-h3)', fontWeight: 300, gap: 'var(--s-3)' }} onClick={start}>
              <RefreshCw style={{ width: 28, height: 28 }} aria-hidden="true" />Jetzt synchronisieren
            </button>
            <p className="muted" style={{ margin: 0, maxWidth: '52ch' }}>
              Im Fenster den Spielstand-Ordner öffnen, alle Dateien markieren (<span className="kbd">Strg</span> + <span className="kbd">A</span>) und auf „Öffnen“ klicken. Die App nimmt automatisch den neuesten Spielstand.
            </p>
            <p className="muted row" style={{ margin: 0 }}><FolderDown size={18} aria-hidden="true" />Oder den Ordner einfach hierher ziehen.</p>
          </div>
        )}
        <input ref={input} type="file" accept=".sav" multiple hidden onChange={(e) => { run([...(e.target.files ?? [])]); e.target.value = ''; }} />
      </section>

      {state.kind === 'error' && <Notice kind="bad">{state.message}</Notice>}
      {state.kind === 'done' && (
        <Notice kind="ok">
          <strong>Fertig.</strong> Spielstand „{state.snapshot.save.sessionName || state.snapshot.save.fileName}“ vom {dateTime(state.snapshot.save.savedAt)} ist synchronisiert:
          {' '}{fmt(state.snapshot.machines.length, 0)} Maschinen, {fmt(state.snapshot.extractors.length, 0)} Extraktoren, {fmt(state.snapshot.generators.length, 0)} Generatoren.
          {' '}<Link to="/">Zur Übersicht</Link>
          {state.snapshot.warnings.length > 0 && <div className="muted" style={{ fontSize: 'var(--fs-caption)' }}>Hinweis: {state.snapshot.warnings.join(' ')}</div>}
        </Notice>
      )}

      <section className="card">
        <div className="card-head"><h2 className="card-title"><span className="tile-icon"><HelpCircle aria-hidden="true" /></span>Wo finde ich meinen Spielstand?</h2></div>
        <ol className="stack" style={{ margin: 0, paddingLeft: 'var(--s-4)', gap: 'var(--s-3)', fontSize: 'var(--fs-lead)', fontWeight: 300 }}>
          <li>Drücke <span className="kbd">Windows</span> + <span className="kbd">R</span>.</li>
          <li>
            Füge das hier ein und drücke <span className="kbd">Enter</span>:
            <div className="row" style={{ marginTop: 'var(--s-2)' }}>
              <code style={{ background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 'var(--r-pill)', padding: '8px 16px', fontSize: 'var(--fs-body)' }}>{SAVE_PATH}</code>
              <button className="btn small" onClick={() => void navigator.clipboard?.writeText(SAVE_PATH)}>Kopieren</button>
            </div>
          </li>
          <li>Öffne den Ordner mit der langen Nummer. Darin liegen deine Spielstände (Dateien mit <code>.sav</code>).</li>
        </ol>
        <p className="muted" style={{ marginBottom: 0 }}>Ausführlich mit Bildern: <Link to="/anleitung">Anleitung für den Host</Link>. Beim nächsten Mal öffnet sich das Fenster meist direkt im richtigen Ordner.</p>
      </section>

      {login && <PasswordDialog onCancel={() => setLogin(null)} onDone={() => { const a = login; setLogin(null); a(); }} />}
      {state.kind === 'done' && <span className="sr-only" role="status"><CheckCircle2 /> Synchronisiert</span>}
    </div>
  );
}
