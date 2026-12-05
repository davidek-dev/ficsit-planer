/**
 * Ergebnis eines Plans: Kennzahlen, Diagramm, Tabelle, Rohstoffe, Nebenprodukte,
 * Baumaterial und Aufgaben.
 */
import { useState } from 'react';
import { Boxes, Gem, Plug, Sparkles, Wrench } from 'lucide-react';
import { GD, buildingName, itemName, recipeName } from '../calc/gamedata';
import type { PlanResult } from '../calc/planner';
import { PURITY_LABEL } from '../data/resources';
import { fmt, fmtMW, fmtPct } from '../lib/format';
import { PLAYERS } from '../lib/settings';
import { Empty, ItemCell, ItemIcon, Rate } from '../components/ui';
import type { ChecklistEntry } from '../shared/plan';
import { Diagram } from './Diagram';
import { PlanVsActual } from './PlanVsActual';
import { PlanTasks } from './PlanTasks';
import type { Factory } from '../lib/factories';
import type { Snapshot } from '../shared/snapshot';

type Tab = 'diagram' | 'table' | 'raw' | 'byproducts' | 'materials' | 'checklist' | 'compare';

export interface AlternateTip { recipe: string; gain: number }

export function PlanResultView({ result, checklist, onChecklist, alternates, objectiveLabel, referencePowerMW, snapshot, factories, planId, locked }: {
  locked?: Set<string>;
  snapshot: Snapshot | null;
  factories: Factory[];
  planId?: string;
  result: PlanResult;
  checklist: Record<string, ChecklistEntry>;
  onChecklist: (recipe: string, entry: ChecklistEntry) => void;
  alternates: AlternateTip[] | null;
  objectiveLabel: string;
  referencePowerMW?: number;
}) {
  const [tab, setTab] = useState<Tab>('diagram');
  const totalBuildings = result.lines.reduce((a, l) => a + l.groups.reduce((b, g) => b + g.count, 0), 0);
  const done = result.lines.filter((l) => checklist[l.recipe]?.done).length;
  const TABS: { id: Tab; label: string; count?: number }[] = [
    { id: 'diagram', label: 'Diagramm' },
    { id: 'table', label: 'Tabelle', count: result.lines.length },
    { id: 'raw', label: 'Rohstoffe', count: result.raw.length },
    { id: 'byproducts', label: 'Nebenprodukte', count: result.byproducts.length },
    { id: 'materials', label: 'Baumaterial' },
    { id: 'checklist', label: 'Aufgaben', ...(planId ? {} : { count: result.lines.length }) },
    { id: 'compare', label: 'Plan vs. Ist' },
  ];

  return (
    <div className="stack">
      <section className="grid kpi-row" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }} aria-label="Kennzahlen des Plans">
        <article className="card lime">
          <div className="label" style={{ color: '#3a4600' }}>Gebäude</div>
          <div className="dot dot-l" style={{ marginTop: 'var(--s-3)' }}>{totalBuildings}</div>
          <div className="muted" style={{ marginTop: 'var(--s-2)' }}>{result.lines.length} Rezepte · ohne Extraktoren</div>
        </article>
        <article className="card">
          <div className="row between"><div className="label">Strom</div><Plug size={18} strokeWidth={1.5} aria-hidden="true" /></div>
          <div className="kpi" style={{ marginTop: 'var(--s-3)' }}>{fmtMW(result.power.total)}</div>
          <div className="muted" style={{ marginTop: 'var(--s-2)', fontSize: 'var(--fs-caption)' }}>
            davon Abbau {fmtMW(result.power.extraction)}
            {referencePowerMW ? <> · euer Dokument: {fmtMW(referencePowerMW)}</> : null}
          </div>
        </article>
        <article className="card">
          <div className="row between"><div className="label">Rohstoffe</div><Gem size={18} strokeWidth={1.5} aria-hidden="true" /></div>
          <div className="kpi" style={{ marginTop: 'var(--s-3)' }}>{fmt(result.raw.filter((r) => r.item !== 'Desc_Water_C').reduce((a, r) => a + r.rate, 0), 0)}<small>/min</small></div>
          <div className="muted" style={{ marginTop: 'var(--s-2)', fontSize: 'var(--fs-caption)' }}>{result.raw.length} Sorten, ohne Wasser</div>
        </article>
        <article className="card">
          <div className="row between"><div className="label">Somersloops · Shards</div><Sparkles size={18} strokeWidth={1.5} aria-hidden="true" /></div>
          <div className="kpi" style={{ marginTop: 'var(--s-3)' }}>{result.sloopsUsed}<small>/</small> {result.shardsUsed}</div>
          <div className="muted" style={{ marginTop: 'var(--s-2)', fontSize: 'var(--fs-caption)' }}>Optimiert auf: {objectiveLabel}{result.scale !== 1 ? ` · ${fmt(result.scale, 2)}× Ziel` : ''}</div>
        </article>
      </section>

      {alternates && alternates.length > 0 && (
        <section className="card" aria-label="Vorschläge für Alternativrezepte">
          <div className="card-head">
            <h3 className="card-title"><span className="tile-icon"><Sparkles aria-hidden="true" /></span>Noch nicht freigeschaltet, würde helfen</h3>
            <span className="badge plan">Vorschlag</span>
          </div>
          <div className="pills">
            {alternates.map((a) => (
              <span key={a.recipe} className="pill" style={{ cursor: 'default' }}>
                <ItemIcon id={GD.recipes[a.recipe].outputs[0].item} size="s" />
                {recipeName(a.recipe).replace(/^Alternativ: /, '')}
                <span className="delta pos">−{fmtPct(a.gain, a.gain < 0.01 ? 1 : 0)}</span>
              </span>
            ))}
          </div>
          <p className="muted" style={{ margin: 'var(--s-3) 0 0', fontSize: 'var(--fs-caption)' }}>
            Ersparnis je Rezept einzeln gerechnet ({objectiveLabel}). Freischalten per Festplatte im M.A.M.
          </p>
        </section>
      )}

      <section className="card">
        <div className="pills" role="tablist" style={{ marginBottom: 'var(--s-4)' }}>
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={`pill ${tab === t.id ? 'on' : ''}`} onClick={() => setTab(t.id)}>
              {t.label}{t.count !== undefined && <span className="count">{t.id === 'checklist' ? `${done}/${t.count}` : t.count}</span>}
            </button>
          ))}
        </div>

        {tab === 'diagram' && <Diagram result={result} locked={locked} />}
        {tab === 'compare' && <PlanVsActual result={result} snapshot={snapshot} factories={factories} planId={planId} />}

        {tab === 'table' && (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Rezept</th><th>Gebäude und Taktrate</th><th>Input</th><th>Output</th><th className="r">Strom</th></tr></thead>
            <tbody>
              {result.lines.map((l) => (
                <tr key={l.recipe}>
                  <td><ItemCell id={GD.recipes[l.recipe].outputs[0].item} sub={<>{GD.recipes[l.recipe].alternate ? <span className="badge plan">Alternativ</span> : buildingName(l.building)}{locked?.has(l.recipe) && <span className="badge bad" style={{ marginLeft: 4 }}>gesperrt</span>}</>} />
                    {GD.recipes[l.recipe].alternate && <div className="muted" style={{ fontSize: 'var(--fs-caption)', marginLeft: 47 }}>{recipeName(l.recipe)} · {buildingName(l.building)}</div>}
                  </td>
                  <td><GroupText line={l} /></td>
                  <td><Flows flows={l.inputs} /></td>
                  <td><Flows flows={l.outputs} /></td>
                  <td className="r">{fmt(l.power, 0)} MW</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}

        {tab === 'raw' && (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Rohstoff</th><th className="r">Bedarf</th><th>Extraktor</th><th className="r">unrein</th><th className="r">normal</th><th className="r">rein</th></tr></thead>
            <tbody>
              {result.raw.map((r) => (
                <tr key={r.item}>
                  <td><ItemCell id={r.item} /></td>
                  <td className="r"><Rate value={r.rate} item={r.item} /></td>
                  <td>{r.extractors[0] ? buildingName(r.extractors[0].building) : '–'}</td>
                  {(['impure', 'normal', 'pure'] as const).map((p) => {
                    const e = r.extractors.find((x) => x.purity === p);
                    return <td key={p} className="r num">{e ? <>{e.at100}<span className="muted"> · {e.at250} bei 250 %</span></> : '–'}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        {tab === 'raw' && <p className="muted" style={{ fontSize: 'var(--fs-caption)' }}>Anzahl Extraktoren je Node-Reinheit ({Object.values(PURITY_LABEL).join(', ')}), jeweils bei 100 % und übertaktet auf 250 %.</p>}

        {tab === 'byproducts' && (result.byproducts.length === 0 ? (
          <Empty title="Keine Nebenprodukte">Alles, was dieser Plan herstellt, wird auch verbraucht.</Empty>
        ) : (
          <table className="table">
            <thead><tr><th>Nebenprodukt</th><th className="r">Überschuss</th><th>Wohin damit?</th></tr></thead>
            <tbody>
              {result.byproducts.map((b) => (
                <tr key={b.item}>
                  <td><ItemCell id={b.item} /></td>
                  <td className="r"><Rate value={b.rate} item={b.item} /></td>
                  <td>
                    <div className="pills">
                      {b.sinkable && <span className="badge ok">AWESOME-Sink</span>}
                      {b.usableIn.slice(0, 4).map((r) => <span key={r} className="badge neutral" title={buildingName(GD.recipes[r].building)}>{recipeName(r)}</span>)}
                      {!b.sinkable && b.usableIn.length === 0 && <span className="badge warn">Lagern oder Plan anpassen</span>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}

        {tab === 'materials' && (
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', alignItems: 'start' }}>
            <div>
              <h4 className="label" style={{ margin: '0 0 var(--s-3)' }}><Wrench size={12} aria-hidden="true" /> Gebäude</h4>
              <table className="table"><tbody>
                {result.buildings.map((b) => (
                  <tr key={b.building}><td><ItemCell id={b.building} /></td><td className="r num">{b.count}×</td></tr>
                ))}
              </tbody></table>
            </div>
            <div>
              <h4 className="label" style={{ margin: '0 0 var(--s-3)' }}><Boxes size={12} aria-hidden="true" /> Baumaterial</h4>
              <table className="table"><tbody>
                {result.buildCost.map((c) => (
                  <tr key={c.item}><td><ItemCell id={c.item} /></td><td className="r num">{fmt(c.amount, 0)}</td></tr>
                ))}
              </tbody></table>
              <p className="muted" style={{ fontSize: 'var(--fs-caption)' }}>Ohne Förderbänder, Rohre, Fundamente und Stromleitungen. Extraktoren auf normalen Nodes bei 100 %.</p>
            </div>
          </div>
        )}

        {tab === 'checklist' && planId && <PlanTasks planId={planId} result={result} checklist={checklist} />}
        {tab === 'checklist' && !planId && <p className="muted">Speichere den Plan, dann kannst du daraus Aufgaben fürs Board anlegen. Bis dahin hilft die einfache Liste:</p>}
        {tab === 'checklist' && !planId && (
          <div className="table-wrap"><table className="table">
            <thead><tr><th style={{ width: 55 }}>Fertig</th><th>Was</th><th>Gebäude</th><th style={{ width: 200 }}>Wer baut das?</th></tr></thead>
            <tbody>
              {result.lines.map((l) => {
                const entry = checklist[l.recipe] ?? { done: false, who: '' };
                return (
                  <tr key={l.recipe} style={entry.done ? { opacity: 0.6 } : undefined}>
                    <td>
                      <label className="switch"><input type="checkbox" checked={entry.done} aria-label={`${recipeName(l.recipe)} fertig`} onChange={(e) => onChecklist(l.recipe, { ...entry, done: e.target.checked })} /></label>
                    </td>
                    <td><ItemCell id={GD.recipes[l.recipe].outputs[0].item} sub={recipeName(l.recipe)} /></td>
                    <td><GroupText line={l} /></td>
                    <td>
                      <select className="input small" value={entry.who} onChange={(e) => onChecklist(l.recipe, { ...entry, who: e.target.value })} aria-label="Wer baut das?" style={{ width: '100%' }}>
                        <option value="">– offen –</option>
                        {PLAYERS.map((p) => <option key={p} value={p}>{p}</option>)}
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        )}
      </section>
    </div>
  );
}

function GroupText({ line }: { line: PlanResult['lines'][number] }) {
  return (
    <span className="stack" style={{ gap: 2 }}>
      {line.groups.map((g, i) => (
        <span key={i} className="num nowrap">
          <strong style={{ fontWeight: 500 }}>{g.count}×</strong> {buildingName(line.building)} bei {fmt(g.clock, 4)} %
          {g.sloops > 0 && <span className="badge ok" style={{ marginLeft: 6 }}>{g.sloops} Somersloops</span>}
          {g.shards > 0 && <span className="badge neutral" style={{ marginLeft: 6 }}>{g.shards} Shards</span>}
        </span>
      ))}
    </span>
  );
}

function Flows({ flows }: { flows: { item: string; rate: number }[] }) {
  return (
    <span className="stack" style={{ gap: 4 }}>
      {flows.map((f) => (
        <span key={f.item} className="row" style={{ gap: 'var(--s-2)', fontSize: 'var(--fs-caption)' }}>
          <ItemIcon id={f.item} size="s" />
          <Rate value={f.rate} item={f.item} />
          <span className="muted">{itemName(f.item)}</span>
        </span>
      ))}
    </span>
  );
}
