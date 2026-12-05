/**
 * Rezeptbuch: alle Rezepte pro Item, Standard und Alternativ im Vergleich,
 * freigeschaltet laut Spielstand oder gesperrt.
 */
import { useMemo, useState } from 'react';
import { FlaskConical, Lock, Search } from 'lucide-react';
import { GD, buildingName, itemName, perMinute, recipeName, recipePower, type Recipe } from '../calc/gamedata';
import { fmt } from '../lib/format';
import { useLatestSnapshot } from '../lib/hooks';
import { unlockedRecipes } from '../planner/drafts';
import { Freshness, ItemIcon, Segment } from '../components/ui';

type Filter = 'all' | 'unlocked' | 'locked';
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export function RecipeBook() {
  const { data: snapshot } = useLatestSnapshot();
  const unlocked = useMemo(() => new Set(unlockedRecipes(snapshot)), [snapshot]);
  const [q, setQ] = useState('');
  const [onlyAlt, setOnlyAlt] = useState(true);
  const [filter, setFilter] = useState<Filter>('all');
  const recipesByItem = useMemo(() => {
    const m = new Map<string, Recipe[]>();
    for (const r of Object.values(GD.recipes)) {
      if (r.plannerExcluded) continue;
      const main = r.outputs[0]?.item;
      if (!main) continue;
      (m.get(main) ?? m.set(main, []).get(main)!).push(r);
    }
    return m;
  }, []);
  const items = useMemo(() => [...recipesByItem.keys()]
    .filter((id) => !onlyAlt || recipesByItem.get(id)!.some((r) => r.alternate))
    .filter((id) => !q || norm(GD.items[id].name.de).includes(norm(q)) || norm(GD.items[id].name.en).includes(norm(q)))
    .sort((a, b) => itemName(a).localeCompare(itemName(b), 'de')), [recipesByItem, onlyAlt, q]);
  const [selected, setSelected] = useState<string>('Desc_IronIngot_C');
  const current = recipesByItem.get(selected) ?? [];
  const recipes = current
    .filter((r) => filter === 'all' || (filter === 'unlocked' ? unlocked.has(r.id) : !unlocked.has(r.id)))
    .sort((a, b) => Number(a.alternate) - Number(b.alternate) || Number(unlocked.has(b.id)) - Number(unlocked.has(a.id)));
  const usedIn = useMemo(() => Object.values(GD.recipes).filter((r) => !r.plannerExcluded && r.inputs.some((i) => i.item === selected)), [selected]);
  const altCount = Object.values(GD.recipes).filter((r) => r.alternate).length;
  const altUnlocked = Object.values(GD.recipes).filter((r) => r.alternate && unlocked.has(r.id)).length;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="title">Rezept<span className="chip-inline lime" aria-hidden="true"><FlaskConical /></span>buch</h1>
          <p className="subtitle">Standard- und Alternativrezepte im Vergleich: was rein muss, was rauskommt, was es an Strom kostet.</p>
        </div>
        <div className="head-actions">
          <span className="freshness"><i />{altUnlocked} von {altCount} Alternativrezepten freigeschaltet</span>
          <Freshness snapshot={snapshot} />
        </div>
      </header>

      <div className="grid" style={{ gridTemplateColumns: '288px minmax(0, 1fr)', alignItems: 'start' }}>
        <aside className="card" style={{ padding: 'var(--s-4)', position: 'sticky', top: 'var(--s-4)' }}>
          <div className="search" style={{ marginBottom: 'var(--s-3)' }}><Search aria-hidden="true" /><input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Item suchen" aria-label="Item suchen" /></div>
          <label className="switch" style={{ marginBottom: 'var(--s-3)', fontSize: 'var(--fs-caption)' }}>
            <input type="checkbox" checked={onlyAlt} onChange={(e) => setOnlyAlt(e.target.checked)} />Nur Items mit Alternativen
          </label>
          <div style={{ maxHeight: 'calc(100vh - 240px)', overflow: 'auto', margin: '0 calc(-1 * var(--s-2))' }}>
            {items.map((id) => {
              const rs = recipesByItem.get(id)!;
              const open = rs.filter((r) => r.alternate && unlocked.has(r.id)).length;
              return (
                <button key={id} className={`pill ${id === selected ? 'on' : ''}`} onClick={() => setSelected(id)}
                  style={{ width: '100%', justifyContent: 'flex-start', border: 0, background: id === selected ? undefined : 'transparent', marginBottom: 2 }}>
                  <ItemIcon id={id} size="s" />
                  <span style={{ flex: 1, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{itemName(id)}</span>
                  <span className="count">{open}/{rs.filter((r) => r.alternate).length}</span>
                </button>
              );
            })}
          </div>
        </aside>

        <div className="stack">
          <section className="card">
            <div className="row between" style={{ marginBottom: 'var(--s-4)' }}>
              <div className="row" style={{ gap: 'var(--s-4)' }}>
                <ItemIcon id={selected} size="l" />
                <div>
                  <h2 style={{ margin: 0, fontSize: 'var(--fs-h2)', fontWeight: 300 }}>{itemName(selected)}</h2>
                  <div className="muted" style={{ fontSize: 'var(--fs-caption)' }}>{GD.items[selected]?.name.en} · {current.length} Rezepte · {fmt(GD.items[selected]?.sink ?? 0, 0)} Sink-Punkte</div>
                </div>
              </div>
              <Segment label="Filter" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'Alle' }, { value: 'unlocked', label: 'Freigeschaltet' }, { value: 'locked', label: 'Gesperrt' }]} />
            </div>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))' }}>
              {recipes.map((r) => <RecipeCard key={r.id} r={r} item={selected} unlocked={unlocked.has(r.id)} baseline={current.find((x) => !x.alternate)} />)}
            </div>
            {recipes.length === 0 && <p className="muted">In dieser Ansicht gibt es keine Rezepte.</p>}
          </section>

          <section className="card">
            <h3 className="label" style={{ margin: '0 0 var(--s-3)' }}>Wird verwendet in ({usedIn.length})</h3>
            <div className="pills">
              {usedIn.slice(0, 40).map((r) => (
                <button key={r.id} className="pill" onClick={() => setSelected(r.outputs[0].item)} title={recipeName(r.id)}>
                  <ItemIcon id={r.outputs[0].item} size="s" />{recipeName(r.id)}{!unlocked.has(r.id) && <Lock size={12} aria-label="gesperrt" />}
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function RecipeCard({ r, item, unlocked, baseline }: { r: Recipe; item: string; unlocked: boolean; baseline?: Recipe }) {
  const pm = perMinute(r);
  const out = pm.outputs.find((o) => o.item === item)!;
  const power = recipePower(r);
  const per = (rate: number) => rate / out.rate; // je 1 Ausgabe
  const baseOut = baseline ? perMinute(baseline).outputs.find((o) => o.item === item) : undefined;
  return (
    <article className={`card ${unlocked ? '' : ''}`} style={{ background: 'var(--surface-2)', border: '1px solid var(--line)', opacity: unlocked ? 1 : 0.85, padding: 'var(--s-4)' }}>
      <div className="row between" style={{ alignItems: 'flex-start' }}>
        <div>
          <div style={{ fontWeight: 500 }}>{recipeName(r.id).replace(/^Alternativ: /, '')}</div>
          <div className="muted" style={{ fontSize: 'var(--fs-caption)' }}>{buildingName(r.building)} · {fmt(r.duration, 2)} s</div>
        </div>
        <div className="row" style={{ gap: 4 }}>
          <span className={`badge ${r.alternate ? 'plan' : 'neutral'}`}>{r.alternate ? 'Alternativ' : 'Standard'}</span>
          {unlocked ? <span className="badge ok">Frei</span> : <span className="badge bad"><Lock size={10} aria-hidden="true" />Gesperrt</span>}
        </div>
      </div>
      <hr className="hr" style={{ margin: 'var(--s-3) 0' }} />
      <div className="label" style={{ marginBottom: 'var(--s-2)' }}>Je 1 {itemName(item)}</div>
      <ul className="list-plain" style={{ gap: 4 }}>
        {pm.inputs.map((i) => (
          <li key={i.item} className="row" style={{ gap: 'var(--s-2)', fontSize: 'var(--fs-caption)' }}>
            <ItemIcon id={i.item} size="s" /><span className="num" style={{ minWidth: 55 }}>{fmt(per(i.rate), 3)}</span><span className="muted">{itemName(i.item)}</span>
          </li>
        ))}
        {pm.outputs.filter((o) => o.item !== item).map((o) => (
          <li key={o.item} className="row" style={{ gap: 'var(--s-2)', fontSize: 'var(--fs-caption)' }}>
            <ItemIcon id={o.item} size="s" /><span className="num delta pos" style={{ minWidth: 55 }}>+{fmt(per(o.rate), 3)}</span><span className="muted">{itemName(o.item)} (Nebenprodukt)</span>
          </li>
        ))}
      </ul>
      <hr className="hr" style={{ margin: 'var(--s-3) 0' }} />
      <div className="grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)', gap: 'var(--s-2)', fontSize: 'var(--fs-caption)' }}>
        <div><div className="muted">Pro Gebäude</div><div className="num" style={{ fontSize: 'var(--fs-lead)' }}>{fmt(out.rate, 2)}<span className="muted">/min</span></div>
          {baseOut && r.alternate && <div className={`delta ${out.rate >= baseOut.rate ? 'pos' : 'neg'}`} style={{ display: 'inline-block', marginTop: 2 }}>{out.rate >= baseOut.rate ? '+' : '−'}{fmt(Math.abs(out.rate / baseOut.rate - 1) * 100, 0)} %</div>}
        </div>
        <div><div className="muted">Strom</div><div className="num" style={{ fontSize: 'var(--fs-lead)' }}>{fmt(power, 0)}<span className="muted"> MW</span></div></div>
        <div><div className="muted">MW je 1/min</div><div className="num" style={{ fontSize: 'var(--fs-lead)' }}>{fmt(power / out.rate, 2)}</div></div>
      </div>
    </article>
  );
}
