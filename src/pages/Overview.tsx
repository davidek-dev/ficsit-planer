import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ArrowDownUp, Factory, Hourglass, Rocket, Search, Zap, RefreshCw, AlertTriangle } from 'lucide-react';
import { getLang, itemName } from '../calc/gamedata';
import { PHASES } from '../data/phases';
import { duration, fmt, fmtMW, fmtPct } from '../lib/format';
import { useLatestSnapshot } from '../lib/hooks';
import { elevatorStatus, itemBalances, powerSummary, type ItemBalance } from '../lib/production';
import { Delta, Empty, Freshness, ItemCell, ItemIcon, Notice, Rate } from '../components/ui';
import type { Snapshot } from '../shared/snapshot';

/** Spielminuten als "17:30" für die Punktmatrix-Anzeige */
const hhmm = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h >= 1000 ? `${h}h` : `${h}:${m.toString().padStart(2, '0')}`;
};

export function Overview() {
  const { data: snapshot, isLoading, error } = useLatestSnapshot();
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="title">
            Unsere Fabrik <span className="chip-inline" aria-hidden="true"><Factory /></span><br />
            auf einen <span className="chip-inline lime" aria-hidden="true"><Zap /></span> Blick
          </h1>
        </div>
        <div className="head-actions">
          <Freshness snapshot={snapshot} />
          <Link to="/sync" className="btn primary"><RefreshCw aria-hidden="true" />Jetzt synchronisieren</Link>
        </div>
      </header>
      {error && <Notice kind="bad">{(error as Error).message}</Notice>}
      {isLoading ? (
        <div className="card"><p className="muted">Lade den aktuellen Stand …</p></div>
      ) : !snapshot ? (
        <div className="card">
          <Empty
            title="Noch kein Spielstand da"
            action={<div className="row"><Link to="/sync" className="btn primary">Spielstand synchronisieren</Link><Link to="/anleitung" className="btn">Anleitung für den Host</Link></div>}
          >
            Sobald der Host einmal synchronisiert hat, siehst du hier Produktion, Strom und den Fortschritt am Weltraumaufzug.
          </Empty>
        </div>
      ) : (
        <Dashboard snapshot={snapshot} />
      )}
    </div>
  );
}

function Dashboard({ snapshot }: { snapshot: Snapshot }) {
  const balances = useMemo(() => itemBalances(snapshot), [snapshot]);
  const elevator = useMemo(() => elevatorStatus(snapshot, balances), [snapshot, balances]);
  const power = useMemo(() => powerSummary(snapshot), [snapshot]);
  const phase = PHASES.find((p) => p.phase === elevator.phase);
  const missing = snapshot.machines.filter((m) => m.status === 'missingInput').length;
  const full = snapshot.machines.filter((m) => m.status === 'outputFull').length;
  const running = snapshot.machines.filter((m) => m.status === 'running').length;

  return (
    <>
      <section className="grid" style={{ gridTemplateColumns: 'repeat(12, 1fr)' }} aria-label="Kennzahlen">
        {/* Weltraumaufzug */}
        <article className="card lime" style={{ gridColumn: 'span 5' }}>
          <div className="card-head">
            <h2 className="card-title"><span className="tile-icon"><Rocket aria-hidden="true" /></span>Weltraumaufzug</h2>
            <span className="badge ink">{elevator.done ? 'Abgeschlossen' : `Phase ${elevator.phase}${phase ? ` · ${phase.name[getLang()]}` : ''}`}</span>
          </div>
          <div className="row" style={{ alignItems: 'flex-end', gap: 'var(--s-4)', marginBottom: 'var(--s-4)' }}>
            <span className="dot dot-xl num" aria-label={`${Math.round(elevator.progress * 100)} Prozent`}>{Math.floor(elevator.progress * 100)}<span style={{ fontSize: '0.45em' }}>%</span></span>
            <span className="muted" style={{ paddingBottom: 8 }}>geliefert oder<br />im Lager</span>
          </div>
          <ul className="list-plain" style={{ gap: 'var(--s-3)' }}>
            {elevator.parts.map((p) => (
              <li key={p.item} className="row" style={{ gap: 'var(--s-3)' }}>
                <ItemIcon id={p.item} size="s" />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span className="row between" style={{ fontSize: 'var(--fs-caption)' }}>
                    <span>{itemName(p.item)}</span>
                    <span className="num">{fmt(Math.min(p.required, p.delivered + p.stock), 0)} / {fmt(p.required, 0)}</span>
                  </span>
                  <span className="bar"><i style={{ width: `${Math.min(100, ((p.delivered + p.stock) / p.required) * 100)}%` }} /></span>
                </span>
              </li>
            ))}
          </ul>
        </article>

        {/* Restzeit */}
        <article className="card ink" style={{ gridColumn: 'span 3', display: 'flex', flexDirection: 'column' }}>
          <div className="card-head">
            <h2 className="card-title"><span className="tile-icon"><Hourglass aria-hidden="true" /></span>Restzeit</h2>
          </div>
          <span className="dot dot-l nowrap" style={{ marginTop: 'auto' }}>{Number.isFinite(elevator.minutes) ? hhmm(elevator.minutes) : '∞'}</span>
          {Number.isFinite(elevator.minutes) && <span className="label" style={{ color: 'rgb(238 240 235 / 62%)', marginTop: 'var(--s-2)' }}>Stunden : Minuten · {duration(elevator.minutes)}</span>}
          <p className="muted" style={{ margin: 'var(--s-3) 0 0' }}>
            {Number.isFinite(elevator.minutes)
              ? 'Spielzeit bei der aktuellen Produktion, bis alle Teile dieser Phase da sind.'
              : `${itemName(elevator.parts.find((p) => !Number.isFinite(p.minutes))?.item ?? '')} wird gerade nicht produziert.`}
          </p>
          <Link to="/planer?vorlage=aufzug" className="btn lime small" style={{ marginTop: 'var(--s-4)', alignSelf: 'flex-start' }}>Fabrik dafür planen</Link>
        </article>

        {/* Strom */}
        <article className="card" style={{ gridColumn: 'span 4' }}>
          <div className="card-head">
            <h2 className="card-title"><span className="tile-icon"><Zap aria-hidden="true" /></span>Strom</h2>
            <span className="muted" style={{ fontSize: 'var(--fs-caption)' }}>{power.grids.length} {power.grids.length === 1 ? 'Netz' : 'Netze'}</span>
          </div>
          <div className="row" style={{ gap: 'var(--s-5)', alignItems: 'flex-start' }}>
            <div><div className="label">Kapazität</div><div className="kpi" style={{ fontSize: 'var(--fs-h2)' }}>{fmtMW(power.production)}</div></div>
            <div><div className="label">Verbrauch</div><div className="kpi" style={{ fontSize: 'var(--fs-h2)' }}>{fmtMW(power.consumption)}</div></div>
          </div>
          <div className="stack" style={{ gap: 'var(--s-2)', marginTop: 'var(--s-4)' }}>
            {power.grids.slice(0, 4).map((g) => (
              <div key={g.id}>
                <div className="row between" style={{ fontSize: 'var(--fs-caption)' }}>
                  <span>Netz {g.id} {g.fuseTripped && <span className="badge bad">Sicherung raus</span>}</span>
                  <span className="num muted">{fmtMW(g.consumption)} von {fmtMW(g.production)} · {g.production > 0 ? fmtPct(g.consumption / g.production) : '–'} Last</span>
                </div>
                <div className="bar"><i style={{ width: `${g.production > 0 ? Math.min(100, (g.consumption / g.production) * 100) : 0}%` }} /></div>
              </div>
            ))}
          </div>
          {(power.capacity > 0 || power.boost > 0) && (
            <p className="muted" style={{ margin: 'var(--s-3) 0 0', fontSize: 'var(--fs-caption)' }}>
              {[power.boost > 0 && `inkl. Strom-Boost ${fmtMW(power.boost)}`, power.capacity > 0 && `Batteriekapazität ${fmt(power.capacity, 0)} MWh`].filter(Boolean).join(' · ')}
            </p>
          )}
          <p className="muted" style={{ margin: 'var(--s-2) 0 0', fontSize: 'var(--fs-caption)' }}>Verbrauch zum Zeitpunkt des Speicherns, Netze getrennt wie im Spiel.</p>
        </article>
      </section>

      <Notice kind={missing > 0 ? 'warn' : 'info'}>
        <strong>{fmt(running, 0)} von {fmt(snapshot.machines.length, 0)} Maschinen laufen.</strong>
        {missing > 0 && <> {fmt(missing, 0)} fehlt Input (<Link to="/karte">auf der Karte zeigen</Link>).</>}
        {full > 0 && <> {fmt(full, 0)} stehen, weil ihr Ausgang voll ist (es wird mehr produziert als abgenommen).</>}
        {' '}Produktion und Verbrauch unten sind der Durchschnitt der letzten 5 Minuten vor dem Speichern.
      </Notice>
      {snapshot.warnings.length > 0 && <Notice>{snapshot.warnings.join(' ')}</Notice>}

      <ItemTable balances={balances} />
    </>
  );
}

type Filter = 'all' | 'deficit' | 'surplus' | 'stock';
type SortKey = 'name' | 'produced' | 'consumed' | 'net' | 'stock';

function ItemTable({ balances }: { balances: ItemBalance[] }) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'produced', dir: -1 });
  const counts = {
    all: balances.length,
    deficit: balances.filter((b) => b.net < -0.05).length,
    surplus: balances.filter((b) => b.net > 0.05).length,
    stock: balances.filter((b) => b.stock > 0).length,
  };
  const rows = useMemo(() => {
    const n = q.trim().toLowerCase();
    return balances
      .filter((b) => !n || itemName(b.item).toLowerCase().includes(n))
      .filter((b) => filter === 'all' || (filter === 'deficit' ? b.net < -0.05 : filter === 'surplus' ? b.net > 0.05 : b.stock > 0))
      .sort((a, b) => {
        const v = sort.key === 'name' ? itemName(a.item).localeCompare(itemName(b.item), 'de') : a[sort.key] - b[sort.key];
        return v * sort.dir;
      });
  }, [balances, q, filter, sort]);
  const th = (key: SortKey, label: string, right = true) => (
    <th className={`sortable ${right ? 'r' : ''}`} aria-sort={sort.key === key ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'}
      onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === 'name' ? 1 : -1 }))}>
      {label} {sort.key === key && <ArrowDownUp size={12} aria-hidden="true" />}
    </th>
  );
  const FILTERS: { id: Filter; label: string }[] = [
    { id: 'all', label: 'Alle' }, { id: 'deficit', label: 'Defizit' }, { id: 'surplus', label: 'Überschuss' }, { id: 'stock', label: 'Im Lager' },
  ];
  return (
    <section className="card flush" aria-label="Items">
      <div className="row between" style={{ padding: 'var(--s-5) var(--s-5) var(--s-4)' }}>
        <h2 className="card-title" style={{ fontSize: 'var(--fs-h3)', fontWeight: 'var(--fw-thin)' }}>Produktion pro Item</h2>
        <div className="row">
          <div className="pills" role="tablist">
            {FILTERS.map((f) => (
              <button key={f.id} role="tab" aria-selected={filter === f.id} className={`pill ${filter === f.id ? 'on' : ''}`} onClick={() => setFilter(f.id)}>
                {f.label} <span className="count">{counts[f.id]}</span>
              </button>
            ))}
          </div>
          <div className="search" style={{ width: 280 }}>
            <Search aria-hidden="true" />
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Item suchen" aria-label="Item suchen" />
          </div>
        </div>
      </div>
      <div style={{ maxHeight: 720, overflow: 'auto' }}>
        <table className="table">
          <thead>
            <tr>
              {th('name', 'Item', false)}
              {th('produced', 'Produziert')}
              {th('consumed', 'Verbraucht')}
              {th('net', 'Netto')}
              {th('stock', 'Lager')}
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.item}>
                <td><ItemCell id={b.item} /></td>
                <td className="r"><Rate value={b.produced} item={b.item} /></td>
                <td className="r"><Rate value={b.consumed} item={b.item} /></td>
                <td className="r"><Delta value={b.net} /></td>
                <td className="r num">{b.stock > 0 ? fmt(b.stock, 0) : <span className="muted">–</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <Empty title="Nichts gefunden">
            {q ? <>Kein Item passt zu „{q}“. Prüfe die Schreibweise oder suche auf Englisch.</> : <>In dieser Ansicht gibt es gerade keine Items.</>}
          </Empty>
        )}
      </div>
      {counts.deficit > 0 && filter !== 'deficit' && (
        <div style={{ padding: 'var(--s-3) var(--s-5)', borderTop: '1px solid var(--line)' }} className="row">
          <AlertTriangle size={16} aria-hidden="true" />
          <span className="muted">{counts.deficit} Items werden schneller verbraucht als produziert.</span>
          <button className="btn small ghost" onClick={() => setFilter('deficit')}>Anzeigen</button>
        </div>
      )}
    </section>
  );
}
