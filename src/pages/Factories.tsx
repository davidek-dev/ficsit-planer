/**
 * Fabriken: Karte, Liste (bestehende und geplante Fabriken mit denselben Kennzahlen)
 * und Detailansicht mit Inputs, Outputs, Engpässen und stehenden Maschinen.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, Factory as FactoryIcon, Plus, Search } from 'lucide-react';
import { GD, buildingName, itemName, recipeName } from '../calc/gamedata';
import { fmt, fmtMW, fmtPct } from '../lib/format';
import { api, ApiError } from '../lib/api';
import { useFactoryOverrides, useLatestSnapshot, usePlans } from '../lib/hooks';
import { buildFactories, type Factory } from '../lib/factories';
import { needsLogin } from '../lib/settings';
import { solveMany } from '../lib/solver-client';
import { PasswordDialog } from '../components/PasswordDialog';
import { FactoryMap } from '../components/FactoryMap';
import { Empty, Freshness, ItemIcon, Notice, Rate, Segment } from '../components/ui';
import { EMPTY_OVERRIDES, type FactoryOverrides } from '../shared/factories';
import type { FactoryStatus, SavedPlan } from '../shared/plan';
import type { PlanResult } from '../calc/planner';

const STATUS: { value: FactoryStatus; label: string }[] = [
  { value: 'planned', label: 'Geplant' }, { value: 'building', label: 'Im Bau' }, { value: 'done', label: 'Fertig' },
];
const statusBadge = (s: FactoryStatus) => (s === 'done' ? 'ok' : s === 'building' ? 'ink' : 'plan');
type Filter = 'all' | 'issues' | 'planned';

/** Geplante Fabriken: gespeicherte Pläne, die noch nicht fertig sind, mit berechneten Kennzahlen */
function usePlannedFactories() {
  const { data: metas } = usePlans();
  const open = (metas ?? []).filter((m) => m.status !== 'done');
  return useQuery({
    queryKey: ['planned-factories', open.map((m) => `${m.id}:${m.updatedAt}`).join(',')],
    enabled: open.length > 0,
    queryFn: async () => {
      const plans = await Promise.all(open.map((m) => api.plan(m.id).then((r) => r.data)));
      const results = await solveMany(plans.map((p) => p.input));
      return plans.map((plan, i) => ({ plan, result: results[i].ok ? (results[i] as PlanResult) : null }));
    },
  });
}

export function FactoriesPage() {
  const qc = useQueryClient();
  const { data: snapshot, isLoading } = useLatestSnapshot();
  const { data: ovRes } = useFactoryOverrides();
  const { data: planned } = usePlannedFactories();
  const { data: planMetas } = usePlans();
  const overrides = ovRes?.data ?? EMPTY_OVERRIDES;
  const factories = useMemo(() => (snapshot ? buildFactories(snapshot, overrides) : []), [snapshot, overrides]);
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [login, setLogin] = useState<null | (() => void)>(null);
  const [error, setError] = useState('');
  const [showMines, setShowMines] = useState(false);

  const saveOverrides = (next: FactoryOverrides) => {
    const run = async () => {
      setError('');
      qc.setQueryData(['factories'], { data: next, etag: ovRes?.etag ?? null, status: 200 });
      try {
        const res = await api.saveFactories(next, ovRes?.etag || null);
        qc.setQueryData(['factories'], res);
      } catch (e) {
        setError(e instanceof ApiError ? e.message : 'Speichern hat nicht geklappt.');
        await qc.invalidateQueries({ queryKey: ['factories'] });
        if (e instanceof ApiError && e.status === 401) setLogin(() => () => saveOverrides(next));
      }
    };
    if (needsLogin()) setLogin(() => () => void run()); else void run();
  };

  const rows = factories
    .filter((f) => !q || f.name.toLowerCase().includes(q.toLowerCase()) || f.outputs.some((o) => itemName(o.item).toLowerCase().includes(q.toLowerCase())))
    .filter((f) => filter === 'all' || (filter === 'issues' ? f.shortages.length > 0 || f.stopped.missingInput > 0 : f.status !== 'done'));
  const isMine = (f: Factory) => f.machines.length === 0 && !f.custom;
  const mines = rows.filter(isMine);
  const visible = rows.filter((f) => !isMine(f) || showMines || f.key === selected);
  const sel = factories.find((f) => f.key === selected) ?? null;
  const issues = factories.filter((f) => f.shortages.length > 0 || f.stopped.missingInput > 0).length;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="title">Fabriken <span className="chip-inline lime" aria-hidden="true"><FactoryIcon /></span><br />und wo sie stehen</h1>
          <p className="subtitle">Gebäude, die näher als 40 m beieinander stehen, bilden automatisch eine Fabrik. Namen, Status und Zuordnung könnt ihr ändern.</p>
        </div>
        <div className="head-actions"><Freshness snapshot={snapshot} /></div>
      </header>
      {error && <Notice kind="bad">{error}</Notice>}
      {isLoading ? <div className="card"><p className="muted">Lade …</p></div> : !snapshot ? (
        <div className="card"><Empty title="Noch kein Spielstand da" action={<Link to="/sync" className="btn primary">Spielstand synchronisieren</Link>}>Die Fabriken werden aus dem Spielstand berechnet.</Empty></div>
      ) : (
        <>
          <section className="card flush"><FactoryMap snapshot={snapshot} factories={factories} selected={selected} onSelect={setSelected} /></section>

          {sel && <FactoryDetail f={sel} factories={factories} overrides={overrides} planMetas={planMetas ?? []} onSave={saveOverrides} onClose={() => setSelected(null)} />}

          <section className="card flush" aria-label="Fabrikliste">
            <div className="row between" style={{ padding: 'var(--s-5) var(--s-5) var(--s-4)' }}>
              <h2 className="card-title" style={{ fontSize: 'var(--fs-h3)', fontWeight: 300 }}>{factories.length} Fabriken{planned?.length ? ` · ${planned.length} geplant` : ''}</h2>
              <div className="row">
                <div className="pills" role="tablist">
                  {([['all', 'Alle'], ['issues', `Mit Engpass ${issues}`], ['planned', 'Geplant und im Bau']] as [Filter, string][]).map(([id, label]) => (
                    <button key={id} role="tab" aria-selected={filter === id} className={`pill ${filter === id ? 'on' : ''}`} onClick={() => setFilter(id)}>{label}</button>
                  ))}
                </div>
                <div className="search" style={{ width: 233 }}><Search aria-hidden="true" /><input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Fabrik oder Produkt" aria-label="Fabrik suchen" /></div>
                <button className="btn" onClick={() => {
                  const key = `custom:${Date.now().toString(36)}`;
                  saveOverrides({ ...overrides, custom: [...overrides.custom, { key, name: 'Neue Fabrik' }], status: { ...overrides.status, [key]: 'planned' } });
                  setSelected(key);
                }}><Plus aria-hidden="true" />Fabrik anlegen</button>
              </div>
            </div>
            <div className="table-wrap" style={{ margin: 0, padding: 0 }}>
              <table className="table">
                <thead><tr><th>Fabrik</th><th>Status</th><th className="r">Gebäude</th><th className="r">Strom</th><th>Auslastung</th><th>Produziert vor allem</th><th>Engpass</th></tr></thead>
                <tbody>
                  {(filter !== 'issues' ? planned ?? [] : []).map(({ plan, result }) => <PlannedRow key={plan.id} plan={plan} result={result} />)}
                  {visible.map((f) => (
                    <tr key={f.key} className={`factory-row ${f.key === selected ? 'on' : ''}`} onClick={() => setSelected(f.key === selected ? null : f.key)}>
                      <td style={{ minWidth: 233 }}><span style={{ fontWeight: 500 }}>{f.name}</span>{f.planId && <div className="muted" style={{ fontSize: 'var(--fs-caption)' }}>mit Plan verknüpft</div>}</td>
                      <td><span className={`badge ${statusBadge(f.status)}`}>{STATUS.find((s) => s.value === f.status)?.label}</span></td>
                      <td className="r num">{f.machines.length}{f.extractors.length > 0 && <span className="muted"> + {f.extractors.length}</span>}</td>
                      <td className="r num nowrap">{fmtMW(f.power)}</td>
                      <td><span className="util"><span className="bar"><i style={{ width: `${f.utilization * 100}%` }} /></span><span className="num muted">{fmtPct(f.utilization)}</span></span></td>
                      <td><span className="row" style={{ gap: 4 }}>{f.outputs.slice(0, 3).map((o) => <ItemIcon key={o.item} id={o.item} size="s" />)}<span className="muted" style={{ fontSize: 'var(--fs-caption)', marginLeft: 4 }}>{f.outputs[0] ? itemName(f.outputs[0].item) : '–'}</span></span></td>
                      <td>{f.shortages[0] ? <span className="badge warn">{itemName(f.shortages[0].item)} fehlt {fmt(f.shortages[0].missing, 0)}/min</span> : f.stopped.missingInput > 0 ? <span className="badge warn">{f.stopped.missingInput} ohne Input</span> : <span className="muted">–</span>}</td>
                    </tr>
                  ))}
                  {mines.length > 0 && (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center' }}>
                        <button className="btn small ghost" onClick={() => setShowMines((v) => !v)}>
                          {showMines ? 'Abbaustellen ausblenden' : `${mines.length} Abbaustellen ohne Maschinen anzeigen (nur Extraktoren)`}
                        </button>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
      {login && <PasswordDialog onCancel={() => setLogin(null)} onDone={() => { const a = login; setLogin(null); a(); }} />}
    </div>
  );
}

function PlannedRow({ plan, result }: { plan: SavedPlan; result: PlanResult | null }) {
  const buildings = result ? result.lines.reduce((a, l) => a + l.groups.reduce((b, g) => b + g.count, 0), 0) : 0;
  return (
    <tr>
      <td><Link to={`/planer/${plan.id}`} style={{ fontWeight: 500 }}>{plan.name}</Link><div className="muted" style={{ fontSize: 'var(--fs-caption)' }}>Plan, Werte aus der Planung</div></td>
      <td><span className={`badge ${statusBadge(plan.status)}`}>{STATUS.find((s) => s.value === plan.status)?.label}</span></td>
      <td className="r num">{result ? buildings : '–'}</td>
      <td className="r num nowrap">{result ? fmtMW(result.power.total) : '–'}</td>
      <td><span className="muted">geplant</span></td>
      <td><span className="row" style={{ gap: 4 }}>{plan.input.targets.slice(0, 3).map((t) => <ItemIcon key={t.item} id={t.item} size="s" />)}<span className="muted" style={{ fontSize: 'var(--fs-caption)', marginLeft: 4 }}>{plan.input.targets[0] ? itemName(plan.input.targets[0].item) : '–'}</span></span></td>
      <td>{result ? <span className="muted">{fmt(result.raw.filter((r) => r.item !== 'Desc_Water_C').reduce((a, r) => a + r.rate, 0), 0)} Rohstoffe/min</span> : <span className="badge warn">Plan geht nicht auf</span>}</td>
    </tr>
  );
}

function FactoryDetail({ f, factories, overrides, planMetas, onSave, onClose }: {
  f: Factory; factories: Factory[]; overrides: FactoryOverrides; planMetas: { id: string; name: string }[];
  onSave: (o: FactoryOverrides) => void; onClose: () => void;
}) {
  const [name, setName] = useState(f.name);
  // Maschinen nach Rezept gruppieren
  const groups = useMemo(() => {
    const m = new Map<string, { recipe: string | null; building: string; ids: string[]; clocks: number[]; status: Record<string, number> }>();
    for (const x of f.machines) {
      const k = `${x.building}|${x.recipe}`;
      const g = m.get(k) ?? { recipe: x.recipe, building: x.building, ids: [], clocks: [], status: {} };
      g.ids.push(x.id); g.clocks.push(x.clock); g.status[x.status] = (g.status[x.status] ?? 0) + 1;
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.ids.length - a.ids.length);
  }, [f]);
  const move = (ids: string[], target: string) => {
    if (!target) return;
    const assign = { ...overrides.assign };
    for (const id of ids) assign[id] = target;
    onSave({ ...overrides, assign });
  };
  const others = factories.filter((x) => x.key !== f.key);

  return (
    <section className="card" aria-label={`Details ${f.name}`}>
      <div className="row between" style={{ alignItems: 'flex-start', marginBottom: 'var(--s-4)' }}>
        <div style={{ flex: 1 }}>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} aria-label="Name der Fabrik"
            onBlur={() => name.trim() && name !== f.name && onSave({ ...overrides, names: { ...overrides.names, [f.key]: name.trim() } })}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            style={{ border: 0, background: 'transparent', padding: 0, height: 'auto', fontSize: 'var(--fs-h2)', fontWeight: 300, width: '100%', boxShadow: 'none' }} />
          <div className="muted" style={{ fontSize: 'var(--fs-caption)', marginTop: 'var(--s-2)' }}>
            {f.machines.length} Maschinen, {f.extractors.length} Extraktoren · {fmtMW(f.power)} · Auslastung {fmtPct(f.utilization)}
            {name !== f.autoName && <> · automatischer Name: {f.autoName}</>}
          </div>
        </div>
        <div className="row">
          <Segment label="Status" value={f.status} options={STATUS} onChange={(v) => onSave({ ...overrides, status: { ...overrides.status, [f.key]: v } })} />
          <select className="input small" value={f.planId ?? ''} aria-label="Plan verknüpfen" style={{ width: 233 }}
            onChange={(e) => onSave({ ...overrides, plans: { ...overrides.plans, [f.key]: e.target.value } })}>
            <option value="">Kein Plan verknüpft</option>
            {planMetas.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button className="btn ghost" onClick={onClose}>Schließen</button>
        </div>
      </div>

      {f.shortages.length > 0 && (
        <Notice kind="warn">
          <strong>Engpässe:</strong>{' '}
          {f.shortages.slice(0, 4).map((s, i) => <span key={s.item}>{i > 0 && ', '}{itemName(s.item)} fehlen {fmt(s.missing, 1)}/min ({s.machines} {s.machines === 1 ? 'Maschine wartet' : 'Maschinen warten'})</span>)}
        </Notice>
      )}

      <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 'var(--s-4)', gap: 'var(--s-5)' }}>
        <FlowList title="Kommt rein" flows={f.inputs} empty="Diese Fabrik braucht nichts von außen." />
        <FlowList title="Geht raus" flows={f.outputs} empty="Diese Fabrik gibt gerade nichts ab." />
      </div>

      <h3 className="label" style={{ margin: 'var(--s-5) 0 var(--s-3)' }}>Maschinen</h3>
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Rezept</th><th className="r">Anzahl</th><th>Taktrate</th><th>Zustand</th><th style={{ width: 260 }}>In andere Fabrik verschieben</th></tr></thead>
        <tbody>
          {groups.map((g) => (
            <tr key={`${g.building}|${g.recipe}`}>
              <td><span className="item-cell"><ItemIcon id={g.recipe ? GD.recipes[g.recipe]?.outputs[0]?.item ?? g.building : g.building} />
                <span>{g.recipe ? recipeName(g.recipe) : 'Kein Rezept'}<div className="muted" style={{ fontSize: 'var(--fs-caption)' }}>{buildingName(g.building)}</div></span></span></td>
              <td className="r num">{g.ids.length}</td>
              <td className="num nowrap">{[...new Set(g.clocks.map((c) => fmt(c * 100, 2)))].slice(0, 3).join(' / ')} %</td>
              <td><span className="row wrap" style={{ gap: 4 }}>
                {g.status.running && <span className="badge ok">{g.status.running} läuft</span>}
                {g.status.missingInput && <span className="badge warn">{g.status.missingInput} Input fehlt</span>}
                {g.status.outputFull && <span className="badge neutral">{g.status.outputFull} Ausgang voll</span>}
                {g.status.paused && <span className="badge neutral">{g.status.paused} pausiert</span>}
              </span></td>
              <td>
                <select className="input small" defaultValue="" aria-label="Zielfabrik" style={{ width: '100%' }} onChange={(e) => move(g.ids, e.target.value)}>
                  <option value="">Fabrik wählen …</option>
                  {others.map((o) => <option key={o.key} value={o.key}>{o.name}</option>)}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table></div>
      {f.extractors.length > 0 && (
        <p className="muted" style={{ fontSize: 'var(--fs-caption)' }}>
          Extraktoren: {Object.entries(f.extractors.reduce<Record<string, number>>((a, e) => { const k = e.item ? itemName(e.item) : 'unbekannt'; a[k] = (a[k] ?? 0) + 1; return a; }, {})).map(([k, n]) => `${n}× ${k}`).join(', ')}
          {f.extractors.some((e) => !e.purityKnown) && ' (Reinheit teils unbekannt)'}
        </p>
      )}
      {f.planId && <Link to={`/planer/${f.planId}`} className="btn small" style={{ marginTop: 'var(--s-3)' }}>Plan vs. Ist ansehen <ArrowRight aria-hidden="true" /></Link>}
      {f.stopped.outputFull > 0 && (
        <p className="muted row" style={{ fontSize: 'var(--fs-caption)' }}><AlertTriangle size={14} aria-hidden="true" />{f.stopped.outputFull} Maschinen stehen, weil ihr Ausgang voll ist – hier wird mehr produziert als abgenommen.</p>
      )}
    </section>
  );
}

function FlowList({ title, flows, empty }: { title: string; flows: { item: string; rate: number }[]; empty: string }) {
  return (
    <div>
      <h3 className="label" style={{ margin: '0 0 var(--s-3)' }}>{title}</h3>
      {flows.length === 0 ? <p className="muted" style={{ margin: 0 }}>{empty}</p> : (
        <ul className="list-plain">
          {flows.slice(0, 10).map((f) => (
            <li key={f.item} className="row between" style={{ borderBottom: '1px solid var(--line)', paddingBottom: 'var(--s-2)' }}>
              <span className="item-cell"><ItemIcon id={f.item} size="s" />{itemName(f.item)}</span>
              <Rate value={f.rate} item={f.item} />
            </li>
          ))}
          {flows.length > 10 && <li className="muted" style={{ fontSize: 'var(--fs-caption)' }}>und {flows.length - 10} weitere</li>}
        </ul>
      )}
    </div>
  );
}
