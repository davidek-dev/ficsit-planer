/**
 * Ergebnis eines Plans: Kennzahlen, Diagramm, Tabelle, Rohstoffe, Nebenprodukte,
 * Baumaterial und Aufgaben.
 */
import { Fragment, useState } from 'react';
import { Boxes, Gem, Infinity as Sloop, Plug, Sparkles, Wrench, Zap } from 'lucide-react';
import { GD, buildingName, itemName, perMinute, powerAt, recipeName } from '../calc/gamedata';
import { splitClock, type PlanResult } from '../calc/planner';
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

export function PlanResultView({ result, checklist, onChecklist, alternates, objectiveLabel, referencePowerMW, snapshot, factories, planId, locked, onToggleShards, onSetSloops }: {
  locked?: Set<string>;
  /** Power Shards für eine Rezeptzeile ein- oder ausschalten */
  onToggleShards?: (recipe: string, on: boolean) => void;
  /** Somersloops für eine Rezeptzeile: voll, keine oder automatisch (undefined) */
  onSetSloops?: (recipe: string, mode: 'full' | 'off' | undefined) => void;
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
  /** Aufgeklappte Verwendung: Zeile und Item */
  const [usage, setUsage] = useState<{ recipe: string; item: string } | null>(null);
  const toggleUsage = (recipe: string, item: string) =>
    setUsage((u) => (u?.recipe === recipe && u.item === item ? null : { recipe, item }));
  const jumpTo = (recipe: string, item: string) => {
    setUsage({ recipe, item });
    requestAnimationFrame(() => document.getElementById(`line-${recipe}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  };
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
                <Fragment key={l.recipe}>
                <tr id={`line-${l.recipe}`} className={usage?.recipe === l.recipe ? 'row-open' : undefined}>
                  <td><button type="button" className="cell-btn" aria-expanded={usage?.recipe === l.recipe && usage.item === GD.recipes[l.recipe].outputs[0].item} title="Zeigen, wofür das verwendet wird"
                    onClick={() => toggleUsage(l.recipe, GD.recipes[l.recipe].outputs[0].item)}><ItemCell id={GD.recipes[l.recipe].outputs[0].item} sub={<>{GD.recipes[l.recipe].alternate ? <span className="badge plan">Alternativ</span> : buildingName(l.building)}{locked?.has(l.recipe) && <span className="badge bad" style={{ marginLeft: 4 }}>gesperrt</span>}</>} /></button>
                    {GD.recipes[l.recipe].alternate && <div className="muted" style={{ fontSize: 'var(--fs-caption)', marginLeft: 47 }}>{recipeName(l.recipe)} · {buildingName(l.building)}</div>}
                  </td>
                  <td><GroupText line={l} />{onSetSloops && <SloopToggle line={l} onSet={(m) => onSetSloops(l.recipe, m)} />}{onToggleShards && <ShardToggle line={l} onToggle={(on) => onToggleShards(l.recipe, on)} />}</td>
                  <td><Flows flows={l.inputs} active={usage?.recipe === l.recipe ? usage.item : undefined} onPick={(item) => toggleUsage(l.recipe, item)} /></td>
                  <td><Flows flows={l.outputs} active={usage?.recipe === l.recipe ? usage.item : undefined} onPick={(item) => toggleUsage(l.recipe, item)} /></td>
                  <td className="r nowrap">{fmt(l.power, 0)} MW</td>
                </tr>
                {usage?.recipe === l.recipe && (
                  <tr className="usage-row"><td colSpan={5}><ItemUsage item={usage.item} result={result} onJump={jumpTo} onClose={() => setUsage(null)} /></td></tr>
                )}
                </Fragment>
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
        <span key={i} className="num">
          <span className="nowrap"><strong style={{ fontWeight: 500 }}>{g.count}×</strong> {buildingName(line.building)} bei {fmt(g.clock, 4)} %</span>
          {g.sloops > 0 && <span className="badge ok" style={{ marginLeft: 6 }}>{g.sloops} Somersloops</span>}
          {g.shards > 0 && <span className="badge neutral" style={{ marginLeft: 6 }} title={`${g.shards} Power Shards je Gebäude`}>je {g.shards} Shards</span>}
        </span>
      ))}
    </span>
  );
}

/**
 * Power Shards je Zeile: zeigt vorab, was das Übertakten bringt (weniger Gebäude) und kostet
 * (Shards, Strom). Taktrate und Anzahl rechnet der Planer beim Umschalten selbst aus.
 */
function ShardToggle({ line, onToggle }: { line: PlanResult['lines'][number]; onToggle: (on: boolean) => void }) {
  if (line.plain + line.boosted < 1e-6) return null;
  const r = GD.recipes[line.recipe];
  // Beide Teile der Zeile: ohne Somersloops und mit (die lassen sich genauso übertakten)
  const sum = (withShards: boolean) => {
    const parts = [
      { gs: splitClock(line.plain, withShards), boost: 1, slots: 0 },
      { gs: splitClock(line.boosted, withShards), boost: 2, slots: line.sloopSlots },
    ];
    let count = 0; let shards = 0; let power = 0; let sloops = 0;
    for (const p of parts) {
      for (const g of p.gs) {
        count += g.count; shards += g.count * g.shards; sloops += g.count * p.slots;
        power += g.count * powerAt(r, g.clock / 100, p.boost);
      }
    }
    return { count, shards, power, sloops };
  };
  const off = sum(false);
  const on = sum(true);
  const saves = off.count - on.count;
  const hint = !line.shards && saves <= 0
    ? 'Spart hier kein Gebäude'
    : line.shards
    ? `Ohne: ${off.count} Gebäude, −${fmt(Math.abs(on.power - off.power), 0)} MW`
    : `${on.count} statt ${off.count} Gebäude · ${on.shards} Shards · +${fmt(on.power - off.power, 0)} MW${off.sloops > on.sloops ? ` · ${off.sloops - on.sloops} Somersloops weniger` : ''}`;
  return (
    <div className="shard-toggle">
      <button type="button" className={`flow-btn ${line.shards ? 'on' : ''}`} aria-pressed={line.shards} onClick={() => onToggle(!line.shards)}
        title={line.shards ? 'Power Shards für diese Zeile ausschalten' : 'Diese Zeile mit Power Shards übertakten'}>
        <Zap aria-hidden="true" size={14} />{line.shards ? `Mit Shards · ${on.shards} Stück` : 'Mit Shards übertakten'}
      </button>
      <span className="muted" style={{ fontSize: 'var(--fs-caption)' }}>{hint}</span>
    </div>
  );
}

/**
 * Somersloops je Zeile: doppelte Ausgabe bei gleichem Input. Das Gebäude braucht 4× Strom,
 * dafür halbiert sich alles davor (Vorprodukte, Rohstoffe, deren Strom).
 */
function SloopToggle({ line, onSet }: { line: PlanResult['lines'][number]; onSet: (mode: 'full' | 'off' | undefined) => void }) {
  if (line.sloopSlots === 0) return null;
  const used = line.groups.reduce((a, g) => a + g.count * g.sloops, 0);
  const r = GD.recipes[line.recipe];
  const main = r.outputs[0].item;
  const perMachine = perMinute(r).outputs.find((o) => o.item === main)?.rate ?? 0;
  const rate = line.outputs.find((o) => o.item === main)?.rate ?? 0;
  const need = perMachine > 0 ? splitClock(rate / (2 * perMachine), line.shards).reduce((n, g) => n + g.count, 0) * line.sloopSlots : 0;
  let label: string;
  let hint: string;
  let next: 'full' | 'off' | undefined;
  if (line.sloopMode === 'full') {
    label = `Mit Somersloops · ${used} Stück`; next = undefined;
    hint = 'Doppelte Ausgabe, Vorprodukte halbiert';
  } else if (used > 0) {
    label = `Somersloops automatisch · ${used}`; next = 'off';
    hint = 'Vom Planer verteilt';
  } else {
    label = 'Mit Somersloops verdoppeln'; next = 'full';
    hint = `${need} Stück · doppelte Ausgabe, 4× Strom je Gebäude`;
  }
  return (
    <div className="shard-toggle">
      <button type="button" className={`flow-btn ${used > 0 ? 'on' : ''}`} aria-pressed={used > 0} onClick={() => onSet(next)}
        title={`Somersloops verdoppeln die Ausgabe bei gleichem Input. Das Gebäude braucht 4× Strom, dafür halbiert sich alles davor. ${next === 'full' ? 'Klick: voll bestücken' : next === 'off' ? 'Klick: ohne Somersloops' : 'Klick: zurück auf automatisch'}`}>
        <Sloop aria-hidden="true" size={14} />{label}
      </button>
      <span className="muted" style={{ fontSize: 'var(--fs-caption)' }}>{hint}</span>
    </div>
  );
}

function Flows({ flows, onPick, active }: { flows: { item: string; rate: number }[]; onPick?: (item: string) => void; active?: string }) {
  return (
    <span className="stack" style={{ gap: 4 }}>
      {flows.map((f) => {
        const inner = (
          <>
            <ItemIcon id={f.item} size="s" />
            <Rate value={f.rate} item={f.item} />
            <span className="muted">{itemName(f.item)}</span>
          </>
        );
        return onPick ? (
          <button key={f.item} type="button" className={`flow-btn ${active === f.item ? 'on' : ''}`} aria-expanded={active === f.item}
            title="Zeigen, wofür das verwendet wird" onClick={() => onPick(f.item)}>{inner}</button>
        ) : (
          <span key={f.item} className="row" style={{ gap: 'var(--s-2)', fontSize: 'var(--fs-caption)' }}>{inner}</span>
        );
      })}
    </span>
  );
}

/**
 * Woher kommt ein Item und wofür wird es verwendet? Summen je Rezeptzeile, dazu Rohstoffe,
 * vorhandene Inputs, Ziele des Plans und Überschuss.
 */
function ItemUsage({ item, result, onJump, onClose }: {
  item: string; result: PlanResult; onJump: (recipe: string, item: string) => void; onClose: () => void;
}) {
  const sources: { key: string; label: string; sub: string; rate: number; recipe?: string }[] = [];
  const uses: typeof sources = [];
  for (const r of result.raw) if (r.item === item) sources.push({ key: 'raw', label: 'Abbau', sub: 'Rohstoff', rate: r.rate });
  for (const i of result.usedInputs) if (i.item === item) sources.push({ key: 'in', label: 'Vorhandener Überschuss', sub: 'aus euren Fabriken', rate: i.rate });
  for (const l of result.lines) {
    const out = l.outputs.find((o) => o.item === item);
    const main = GD.recipes[l.recipe].outputs[0].item;
    const count = l.groups.reduce((a, g) => a + g.count, 0);
    if (out) sources.push({ key: l.recipe, recipe: l.recipe, label: recipeName(l.recipe), sub: `${count}× ${buildingName(l.building)}${main !== item ? ' · Nebenprodukt' : ''}`, rate: out.rate });
    const inp = l.inputs.find((i) => i.item === item);
    if (inp) uses.push({ key: l.recipe, recipe: l.recipe, label: `${itemName(main)}`, sub: `${recipeName(l.recipe)} · ${count}× ${buildingName(l.building)}`, rate: inp.rate });
  }
  for (const o of result.outputs) if (o.item === item) uses.push({ key: 'out', label: 'Ziel des Plans', sub: 'geht raus, z. B. an den Weltraumaufzug', rate: o.rate });
  const made = sources.reduce((a, x) => a + x.rate, 0);
  const used = uses.reduce((a, x) => a + x.rate, 0);
  if (made - used > 0.01) uses.push({ key: 'rest', label: 'Überschuss', sub: 'wird nicht verbraucht', rate: made - used });
  uses.sort((a, b) => b.rate - a.rate);
  sources.sort((a, b) => b.rate - a.rate);
  const total = Math.max(made, used, 1e-9);

  const List = ({ rows, empty, title }: { rows: typeof sources; empty: string; title: string }) => (
    <div>
      <div className="label" style={{ marginBottom: 'var(--s-2)' }}>{title}</div>
      {rows.length === 0 && <div className="muted" style={{ fontSize: 'var(--fs-caption)' }}>{empty}</div>}
      <div className="stack" style={{ gap: 6 }}>
        {rows.map((r) => {
          const body = (
            <>
              <span className="usage-bar" style={{ width: `${(r.rate / total) * 100}%` }} aria-hidden="true" />
              <span className="num usage-rate"><Rate value={r.rate} item={item} /></span>
              <span style={{ minWidth: 0, flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={`${r.label} · ${r.sub}`}>
                <span style={{ fontWeight: 500 }}>{r.label}</span>
                <span className="muted" style={{ fontSize: 'var(--fs-caption)', marginLeft: 8 }}>{r.sub}</span>
              </span>
              <span className="num muted nowrap" style={{ marginLeft: 'auto', fontSize: 'var(--fs-caption)' }}>{fmt((r.rate / total) * 100, 0)} %</span>
            </>
          );
          return r.recipe ? (
            <button key={r.key} type="button" className="usage-item" onClick={() => onJump(r.recipe!, item)} title="Zu dieser Zeile springen">{body}</button>
          ) : (
            <div key={r.key} className="usage-item static">{body}</div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="usage">
      <div className="row between" style={{ marginBottom: 'var(--s-3)' }}>
        <span className="row" style={{ gap: 'var(--s-2)' }}>
          <ItemIcon id={item} size="s" />
          <strong style={{ fontWeight: 500 }}>{itemName(item)}</strong>
          <span className="muted num">insgesamt <Rate value={made} item={item} /></span>
        </span>
        <button type="button" className="btn small ghost" onClick={onClose}>Schließen</button>
      </div>
      <div className="grid" style={{ gridTemplateColumns: '1fr 1.4fr', gap: 'var(--s-5)' }}>
        <List rows={sources} title="Kommt von" empty="Wird in diesem Plan nicht hergestellt." />
        <List rows={uses} title="Wird verwendet für" empty="Wird in diesem Plan nicht weiterverarbeitet." />
      </div>
    </div>
  );
}
