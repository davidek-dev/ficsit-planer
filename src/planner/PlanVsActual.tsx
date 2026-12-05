/**
 * Tab "Plan vs. Ist": was vom Plan schon gebaut ist, was fehlt und wo die Realität abweicht.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { GD, buildingName, recipeName } from '../calc/gamedata';
import type { PlanResult } from '../calc/planner';
import { fmt, fmtPct } from '../lib/format';
import type { Factory } from '../lib/factories';
import { Empty, ItemCell, Rate } from '../components/ui';
import type { Snapshot } from '../shared/snapshot';
import { comparePlan, type CompareState } from './compare';

const STATE: Record<CompareState, { label: string; cls: string }> = {
  missing: { label: 'Fehlt', cls: 'bad' },
  partial: { label: 'Teilweise', cls: 'warn' },
  underperforming: { label: 'Läuft unter Soll', cls: 'warn' },
  built: { label: 'Gebaut', cls: 'ok' },
};

export function PlanVsActual({ result, snapshot, factories, planId }: {
  result: PlanResult; snapshot: Snapshot | null; factories: Factory[]; planId?: string;
}) {
  const linked = factories.filter((f) => planId && f.planId === planId);
  const [scope, setScope] = useState<string>(linked.length > 0 ? 'linked' : 'world');
  const machines = useMemo(() => {
    if (!snapshot) return [];
    if (scope === 'world') return snapshot.machines;
    if (scope === 'linked') return linked.flatMap((f) => f.machines);
    return factories.find((f) => f.key === scope)?.machines ?? [];
  }, [snapshot, scope, linked, factories]);
  const cmp = useMemo(() => comparePlan(result, machines), [result, machines]);

  if (!snapshot) return <Empty title="Noch kein Spielstand da">Für den Vergleich muss der Host einmal synchronisieren.</Empty>;
  const counts = cmp.lines.reduce<Record<CompareState, number>>((a, l) => ({ ...a, [l.state]: a[l.state] + 1 }), { missing: 0, partial: 0, underperforming: 0, built: 0 });

  return (
    <div className="stack">
      <div className="row between wrap">
        <div className="row" style={{ gap: 'var(--s-5)' }}>
          <div><div className="label">Gebaut</div><div className="dot dot-l">{Math.round(cmp.builtShare * 100)}<span style={{ fontSize: '0.45em' }}>%</span></div></div>
          <div className="stack" style={{ gap: 4 }}>
            <span className="row" style={{ gap: 'var(--s-2)' }}><span className="badge ok">{counts.built} gebaut</span><span className="badge warn">{counts.partial + counts.underperforming} teilweise oder unter Soll</span><span className="badge bad">{counts.missing} fehlen</span></span>
            <span className="muted" style={{ fontSize: 'var(--fs-caption)' }}>{cmp.actualBuildings} von {cmp.plannedBuildings} geplanten Gebäuden stehen (je Rezept höchstens so viele wie geplant gezählt).</span>
          </div>
        </div>
        <label className="field" style={{ minWidth: 288 }}>
          <span>Verglichen mit</span>
          <select className="input small" value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="world">Ganze Welt</option>
            {linked.length > 0 && <option value="linked">Verknüpfte Fabriken ({linked.length})</option>}
            {factories.slice(0, 60).map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}
          </select>
        </label>
      </div>
      {linked.length === 0 && (
        <p className="muted" style={{ margin: 0, fontSize: 'var(--fs-caption)' }}>
          Tipp: Unter <Link to="/fabriken">Fabriken</Link> lässt sich eine Fabrik mit diesem Plan verknüpfen. Dann vergleicht die App nur mit dieser Fabrik.
        </p>
      )}

      <div>
        <h4 className="label" style={{ margin: '0 0 var(--s-3)' }}>Ziele</h4>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(233px, 1fr))' }}>
          {cmp.targets.map((t) => (
            <div key={t.item} className="card" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)', padding: 'var(--s-4)' }}>
              <ItemCell id={t.item} />
              <div className="row between" style={{ marginTop: 'var(--s-3)', fontSize: 'var(--fs-caption)' }}>
                <span>Ist <Rate value={t.actual} item={t.item} digits={2} /></span>
                <span className="muted">Soll {fmt(t.planned, 2)}</span>
              </div>
              <div className="bar" style={{ marginTop: 6 }}><i style={{ width: `${Math.min(100, t.planned > 0 ? (t.actual / t.planned) * 100 : 0)}%` }} /></div>
            </div>
          ))}
        </div>
      </div>

      <div className="table-wrap"><table className="table">
        <thead><tr><th>Rezept</th><th>Zustand</th><th className="r">Gebäude Soll</th><th className="r">Gebäude Ist</th><th className="r">Output Soll</th><th className="r">Output Ist</th><th>Abweichung</th></tr></thead>
        <tbody>
          {[...cmp.lines].sort((a, b) => ['missing', 'partial', 'underperforming', 'built'].indexOf(a.state) - ['missing', 'partial', 'underperforming', 'built'].indexOf(b.state)).map((l) => (
            <tr key={l.recipe}>
              <td><ItemCell id={l.item} sub={<>{recipeName(l.recipe)}</>} /></td>
              <td><span className={`badge ${STATE[l.state].cls}`}>{STATE[l.state].label}</span></td>
              <td className="r num">{l.planned.buildings}</td>
              <td className="r num">{l.actual.buildings}</td>
              <td className="r"><Rate value={l.planned.rate} item={l.item} /></td>
              <td className="r"><Rate value={l.actual.effective} item={l.item} />{l.actual.rate > 0 && <div className="muted" style={{ fontSize: 'var(--fs-caption)' }}>{fmtPct(l.actual.effective / l.actual.rate)} ausgelastet</div>}</td>
              <td style={{ fontSize: 'var(--fs-caption)' }}>
                {l.alternatives.length > 0
                  ? l.alternatives.map((a) => <div key={a.recipe}>Ihr nutzt {recipeName(a.recipe)} ({a.buildings}× {buildingName(GD.recipes[a.recipe]?.building ?? '')}, {fmt(a.rate, 1)}/min)</div>)
                  : <span className="muted">–</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <p className="muted" style={{ fontSize: 'var(--fs-caption)', margin: 0 }}>
        "Gebaut" heißt: Die Nennleistung erreicht mindestens 95 % des Plans und die Maschinen schaffen davon mindestens 80 %.
      </p>
    </div>
  );
}
