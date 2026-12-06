import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Calculator, Copy, Plus, Rocket, Save, Trash2, X } from 'lucide-react';
import { GD, alternateRecipeIds, defaultRecipeIds, itemName, recipeName } from '../calc/gamedata';
import type { Objective, PlanFailure, PlanInput, PlanResult } from '../calc/planner';
import { PHASES } from '../data/phases';
import { PHASE5_IMPORT } from '../data/group';
import { api, ApiError } from '../lib/api';
import { dateTime, fmt } from '../lib/format';
import { useFactoryOverrides, useLatestSnapshot, usePlans } from '../lib/hooks';
import { buildFactories } from '../lib/factories';
import { EMPTY_OVERRIDES } from '../shared/factories';
import { itemBalances } from '../lib/production';
import { getSettings, needsLogin } from '../lib/settings';
import { solveMany } from '../lib/solver-client';
import { ItemPicker } from '../components/ItemPicker';
import { PasswordDialog } from '../components/PasswordDialog';
import { Empty, Freshness, ItemIcon, Notice, Segment, Switch } from '../components/ui';
import { PlanResultView, type AlternateTip } from '../planner/PlanResultView';
import { elevatorPlan, emptyPlan, scoreOf, unlockedRecipes } from '../planner/drafts';
import type { ChecklistEntry, FactoryStatus, SavedPlan } from '../shared/plan';

const OBJECTIVES: { value: Objective; label: string }[] = [
  { value: 'resources', label: 'Rohstoffe' }, { value: 'buildings', label: 'Gebäude' }, { value: 'power', label: 'Strom' },
];
const STATUS: { value: FactoryStatus; label: string }[] = [
  { value: 'planned', label: 'Geplant' }, { value: 'building', label: 'Im Bau' }, { value: 'done', label: 'Fertig' },
];
const statusBadge = (s: FactoryStatus) => (s === 'done' ? 'ok' : s === 'building' ? 'ink' : 'plan');

export function PlannerPage() {
  const { id } = useParams();
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: snapshot } = useLatestSnapshot();
  const { data: plans } = usePlans();
  const balances = useMemo(() => (snapshot ? itemBalances(snapshot) : []), [snapshot]);
  const recipes = useMemo(() => unlockedRecipes(snapshot), [snapshot]);

  const [plan, setPlan] = useState<SavedPlan | null>(null);
  const [etag, setEtag] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [login, setLogin] = useState<null | (() => void)>(null);
  const [toast, setToast] = useState('');

  // Plan laden oder neu anlegen
  useEffect(() => {
    let cancelled = false;
    setLoadError('');
    if (id) {
      api.plan(id).then(
        (r) => { if (!cancelled) { setPlan(r.data); setEtag(r.etag); setDirty(false); } },
        (e: Error) => { if (!cancelled) setLoadError(e.message); },
      );
    } else {
      const who = getSettings().userName || 'Unbekannt';
      setPlan(search.get('vorlage') === 'aufzug' ? elevatorPlan(recipes, who, snapshot, balances, 10) : emptyPlan(recipes, who));
      setEtag(null);
      setDirty(false);
    }
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, search]);

  const update = (patch: Partial<SavedPlan>) => { setPlan((p) => (p ? { ...p, ...patch } : p)); setDirty(true); };
  const updateInput = (patch: Partial<PlanInput>) => setPlan((p) => { if (!p) return p; setDirty(true); return { ...p, input: { ...p.input, ...patch } }; });

  const withLogin = (action: () => void) => (needsLogin() ? setLogin(() => action) : action());
  const flash = (msg: string) => { setToast(msg); setTimeout(() => setToast(''), 2600); };

  const save = async (p = plan) => {
    if (!p) return;
    try {
      const res = await api.savePlan(p, id ? etag : null);
      setEtag(res.etag);
      setPlan(res.data);
      setDirty(false);
      await qc.invalidateQueries({ queryKey: ['plans'] });
      if (!id) navigate(`/planer/${p.id}`, { replace: true });
      flash('Plan gespeichert');
    } catch (e) {
      flash(e instanceof ApiError ? e.message : 'Speichern hat nicht geklappt.');
      if (e instanceof ApiError && e.status === 401) setLogin(() => () => void save(p));
    }
  };

  const remove = async () => {
    if (!plan || !id) return;
    if (!window.confirm(`„${plan.name}“ wirklich löschen? Die Aufgaben dieses Plans auf dem Board werden mitgelöscht.`)) return;
    try {
      await api.deletePlan(id);
      await qc.invalidateQueries({ queryKey: ['plans'] });
      await qc.invalidateQueries({ queryKey: ['board'] });
      navigate('/planer');
    } catch (e) {
      flash(e instanceof Error ? e.message : 'Löschen hat nicht geklappt.');
    }
  };

  const onChecklist = (recipe: string, entry: ChecklistEntry) => {
    if (!plan) return;
    const next = { ...plan, checklist: { ...plan.checklist, [recipe]: entry } };
    setPlan(next);
    if (id) withLogin(() => void save(next)); else setDirty(true);
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="title">Planer <span className="chip-inline lime" aria-hidden="true"><Calculator /></span> und<br />Bauhilfe</h1>
          <p className="subtitle">Ziel eingeben, und du bekommst Gebäude, Taktraten, Rohstoffe und Förderbänder. Gerechnet wird nur mit euren freigeschalteten Rezepten.</p>
        </div>
        <div className="head-actions"><Freshness snapshot={snapshot} /></div>
      </header>

      <section className="card" style={{ padding: 'var(--s-4)' }} aria-label="Pläne">
        <div className="row" style={{ gap: 'var(--s-3)', alignItems: 'center' }}>
          <Link to="/planer?vorlage=aufzug" className="btn lime"><Rocket aria-hidden="true" />Nächste Aufzugphase</Link>
          <Link to="/planer" className="btn"><Plus aria-hidden="true" />Leerer Plan</Link>
          <span style={{ width: 1, alignSelf: 'stretch', background: 'var(--line)', margin: '0 var(--s-2)' }} aria-hidden="true" />
          <div className="row plan-strip" style={{ gap: 'var(--s-2)', overflowX: 'auto', flex: 1, minWidth: 0, paddingBottom: 2 }}>
            {plans === undefined ? <span className="muted">Lade Pläne …</span> : plans.length === 0 ? (
              <span className="muted">Noch keine gespeicherten Pläne. Speichern teilt einen Plan mit der Gruppe.</span>
            ) : plans.map((p) => (
              <Link key={p.id} to={`/planer/${p.id}`} className={`pill ${p.id === id ? 'on' : ''}`} style={{ textDecoration: 'none', flexShrink: 0 }} title={`${p.updatedBy} · ${dateTime(p.updatedAt)}`}>
                <span className={`badge ${statusBadge(p.status)}`}>{STATUS.find((st) => st.value === p.status)?.label}</span>
                {p.name}
              </Link>
            ))}
          </div>
        </div>
      </section>

      {loadError && <Notice kind="bad">{loadError} <Link to="/planer">Neuen Plan anfangen</Link></Notice>}
      {plan && (
        <Editor
          key={plan.id} plan={plan} isSaved={!!id} dirty={dirty} recipes={recipes} snapshotRecipes={!!snapshot?.unlockedRecipes.length}
          balances={balances} snapshot={snapshot ?? null}
          update={update} updateInput={updateInput}
          onSave={() => withLogin(() => void save())} onDelete={() => withLogin(() => void remove())}
          onChecklist={onChecklist}
          onCopyLink={() => { void navigator.clipboard?.writeText(location.href); flash('Link kopiert'); }}
        />
      )}
      {login && <PasswordDialog onCancel={() => setLogin(null)} onDone={() => { const a = login; setLogin(null); a(); }} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function Editor({ plan, isSaved, dirty, recipes, snapshotRecipes, balances, snapshot, update, updateInput, onSave, onDelete, onChecklist, onCopyLink }: {
  plan: SavedPlan; isSaved: boolean; dirty: boolean; recipes: string[]; snapshotRecipes: boolean;
  balances: ReturnType<typeof itemBalances>; snapshot: import('../shared/snapshot').Snapshot | null;
  update: (p: Partial<SavedPlan>) => void; updateInput: (p: Partial<PlanInput>) => void;
  onSave: () => void; onDelete: () => void; onChecklist: (r: string, e: ChecklistEntry) => void; onCopyLink: () => void;
}) {
  const input = plan.input;
  const [useSurplus, setUseSurplus] = useState(false);
  const [showLocked, setShowLocked] = useState(false);
  const [result, setResult] = useState<PlanResult | PlanFailure | null>(null);
  const { data: ovRes } = useFactoryOverrides();
  const factories = useMemo(() => (snapshot ? buildFactories(snapshot, ovRes?.data ?? EMPTY_OVERRIDES) : []), [snapshot, ovRes]);
  const [alternates, setAlternates] = useState<AlternateTip[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const elevatorMatch = plan.origin?.match(/^elevator:(\d):([\d.]+)/);
  const [hours, setHours] = useState(elevatorMatch ? Number(elevatorMatch[2]) : 10);
  const [phaseNo, setPhaseNo] = useState(elevatorMatch ? Number(elevatorMatch[1]) : snapshot?.elevator.phase ?? 4);

  // Rezepte des Plans an den aktuellen Spielstand anpassen (freigeschaltete Rezepte)
  const effectiveInput = useMemo<PlanInput>(() => {
    const surplus = useSurplus ? balances.filter((b) => b.net > 0.01).map((b) => ({ item: b.item, rate: b.net })) : [];
    const manual = input.mode === 'maximize' ? input.inputs : [];
    const base = snapshotRecipes ? recipes : input.recipes;
    const all = input.includeLockedStandard ? [...new Set([...base, ...defaultRecipeIds()])] : base;
    return { ...input, recipes: all, inputs: [...manual, ...surplus] };
  }, [input, useSurplus, balances, recipes, snapshotRecipes]);

  const seq = useRef(0);
  useEffect(() => {
    const my = ++seq.current;
    const t = setTimeout(async () => {
      setBusy(true);
      setError('');
      try {
        const lockedAlts = alternateRecipeIds().filter((r) => !effectiveInput.recipes.includes(r));
        let [res, all] = await solveMany(showLocked ? [effectiveInput, { ...effectiveInput, recipes: [...effectiveInput.recipes, ...lockedAlts] }] : [effectiveInput]);
        if (my !== seq.current) return;
        // Ziel noch nicht freigeschaltet (z. B. Phase 5)? Dann mit gesperrten Standardrezepten planen und das kennzeichnen
        if (!res.ok && res.reason === 'unreachable' && !effectiveInput.includeLockedStandard) {
          const wider = { ...effectiveInput, recipes: [...new Set([...effectiveInput.recipes, ...defaultRecipeIds()])] };
          [res] = await solveMany([wider]);
          if (my !== seq.current) return;
          if (showLocked && res.ok) [all] = await solveMany([{ ...wider, recipes: [...wider.recipes, ...lockedAlts] }]);
        }
        setResult(res);
        setAlternates(null);
        if (showLocked && res.ok && all?.ok) {
          const used = all.lines.map((l) => l.recipe).filter((r) => lockedAlts.includes(r));
          const singles = await solveMany(used.map((r) => ({ ...effectiveInput, recipes: [...effectiveInput.recipes, r] })));
          if (my !== seq.current) return;
          const base = scoreOf(res, input.objective);
          const tips = used.map((r, i) => {
            const s = singles[i];
            return { recipe: r, gain: s.ok && base > 0 ? (base - scoreOf(s, input.objective)) / base : 0 };
          }).filter((t) => t.gain > 0.001).sort((a, b) => b.gain - a.gain);
          setAlternates(tips);
        }
      } catch (e) {
        if (my === seq.current) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (my === seq.current) setBusy(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [effectiveInput, showLocked, input.objective]);

  const applyElevator = (ph: number, h: number) => {
    setPhaseNo(ph);
    setHours(h);
    if (!(h > 0)) return;
    const fresh = elevatorPlan(recipes, plan.createdBy, snapshot, balances, h, ph);
    update({ origin: fresh.origin, name: isSaved ? plan.name : fresh.name, input: { ...input, targets: fresh.input.targets } });
  };

  const rows = input.mode === 'maximize' ? 'inputs' : 'targets';
  const unlockedSet = useMemo(() => new Set(snapshotRecipes ? recipes : input.recipes), [snapshotRecipes, recipes, input.recipes]);
  const lockedUsed = useMemo(() => new Set(result && result.ok ? result.lines.map((l) => l.recipe).filter((r) => !unlockedSet.has(r)) : []), [result, unlockedSet]);
  const setRate = (list: 'targets' | 'inputs', item: string, rate: number) =>
    updateInput({ [list]: input[list].map((t) => (t.item === item ? { ...t, rate } : t)) });
  const sloopsOwned = snapshot?.storage.find((s) => s.item === 'Desc_WAT1_C')?.amount;

  return (
    <>
      <section className="card">
        <input className="input" value={plan.name} onChange={(e) => update({ name: e.target.value })} aria-label="Name des Plans"
          style={{ border: 0, background: 'transparent', padding: 0, height: 'auto', fontSize: 'var(--fs-h2)', fontWeight: 300, width: '100%', letterSpacing: 'var(--tracking-title)', boxShadow: 'none' }} />
        <div className="row between" style={{ margin: 'var(--s-3) 0 var(--s-4)' }}>
          <div className="row wrap muted" style={{ fontSize: 'var(--fs-caption)' }}>
            {isSaved ? <>Zuletzt geändert von {plan.updatedBy}, {dateTime(plan.updatedAt)}</> : <>Noch nicht gespeichert</>}
            {dirty && <span className="badge warn">Ungespeicherte Änderungen</span>}
          </div>
          <div className="row">
            <Segment label="Status" value={plan.status} options={STATUS} onChange={(v) => update({ status: v })} />
            {isSaved && <button className="btn icon" onClick={onCopyLink} aria-label="Link kopieren" title="Link kopieren"><Copy /></button>}
            {isSaved && <button className="btn icon" onClick={onDelete} aria-label="Plan löschen" title="Plan löschen"><Trash2 /></button>}
            <button className="btn primary" onClick={onSave}><Save aria-hidden="true" />{isSaved ? 'Speichern' : 'Speichern und teilen'}</button>
          </div>
        </div>

        {plan.note && <p className="muted" style={{ marginTop: 0 }}>{plan.note}</p>}

        {elevatorMatch && (
          <div className="card lime" style={{ padding: 'var(--s-4)', marginBottom: 'var(--s-4)' }}>
            <div className="row wrap" style={{ gap: 'var(--s-4)' }}>
              <Rocket size={20} strokeWidth={1.5} aria-hidden="true" />
              <span>Phase</span>
              <div className="segment" style={{ background: 'rgb(255 255 255 / 55%)', borderColor: 'transparent' }}>
                {PHASES.map((p) => (
                  <button key={p.phase} className={phaseNo === p.phase ? 'on' : ''} style={phaseNo === p.phase ? { background: '#121312', color: '#f6f7f4' } : { color: '#3a4600' }} onClick={() => applyElevator(p.phase, hours)}>{p.phase}</button>
                ))}
              </div>
              <span>fertig in</span>
              <input className="input small num" type="number" min={0.5} step={0.5} value={hours} onChange={(e) => applyElevator(phaseNo, Number(e.target.value))} style={{ width: 89, borderColor: '#3a4600', background: 'rgb(255 255 255 / 70%)', color: '#121312' }} aria-label="Spielstunden" />
              <span>Spielstunden</span>
              <span style={{ marginLeft: 'auto', color: '#3a4600', fontSize: 'var(--fs-caption)' }}>
                {snapshot ? 'Bereits gelieferte Teile und Lagerbestand sind abgezogen.' : 'Ohne Spielstand: volle Mengen der Phase.'}
              </span>
            </div>
          </div>
        )}

        <div className="grid" style={{ gridTemplateColumns: '1.3fr 1fr', gap: 'var(--s-5)', alignItems: 'start' }}>
          <div className="stack" style={{ gap: 'var(--s-3)' }}>
            <div className="row between">
              <Segment label="Modus" value={input.mode} onChange={(v) => updateInput({ mode: v })}
                options={[{ value: 'targets', label: 'Ziel → Bedarf' }, { value: 'maximize', label: 'Input → Maximum' }]} />
            </div>
            <div className="label">{input.mode === 'maximize' ? 'Was soll raus? (Verhältnis)' : 'Was soll raus? (pro Minute)'}</div>
            <ul className="list-plain">
              {input.targets.map((t) => (
                <TargetRow key={t.item} item={t.item} rate={t.rate} onRate={(r) => setRate('targets', t.item, r)} onRemove={() => updateInput({ targets: input.targets.filter((x) => x.item !== t.item) })} />
              ))}
            </ul>
            <ItemPicker exclude={input.targets.map((t) => t.item)} onPick={(item) => updateInput({ targets: [...input.targets, { item, rate: input.mode === 'maximize' ? 1 : 10 }] })} />
            {rows === 'inputs' && (
              <>
                <div className="label" style={{ marginTop: 'var(--s-3)' }}>So viel Input haben wir (pro Minute)</div>
                <ul className="list-plain">
                  {input.inputs.map((t) => (
                    <TargetRow key={t.item} item={t.item} rate={t.rate} onRate={(r) => setRate('inputs', t.item, r)} onRemove={() => updateInput({ inputs: input.inputs.filter((x) => x.item !== t.item) })} />
                  ))}
                </ul>
                <ItemPicker placeholder="Input hinzufügen, z. B. Eisenerz" exclude={input.inputs.map((t) => t.item)} onPick={(item) => updateInput({ inputs: [...input.inputs, { item, rate: 60 }] })} />
                <p className="muted" style={{ fontSize: 'var(--fs-caption)', margin: 0 }}>Wasser steht immer unbegrenzt zur Verfügung.</p>
              </>
            )}
          </div>

          <div className="stack" style={{ gap: 'var(--s-4)' }}>
            <div className="field">
              <span>Optimieren auf</span>
              <Segment label="Optimieren auf" value={input.objective} options={OBJECTIVES} onChange={(v) => updateInput({ objective: v })} />
            </div>
            <Switch checked={useSurplus} onChange={setUseSurplus}>Überschüsse aus bestehenden Fabriken nutzen</Switch>
            {useSurplus && !snapshot && <Notice kind="warn">Dafür muss erst ein Spielstand synchronisiert werden.</Notice>}
            <div className="row" style={{ gap: 'var(--s-3)' }}>
              <input className="input small num" type="number" min={0} step={1} value={input.sloops} onChange={(e) => updateInput({ sloops: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} style={{ width: 89 }} aria-label="Somersloops" />
              <span>Somersloops automatisch verteilen{sloopsOwned !== undefined && <span className="muted"> (im Lager: {fmt(sloopsOwned, 0)})</span>}</span>
            </div>
            {result?.ok && result.sloopsUsed > 0 && (
              <p className="muted" style={{ fontSize: 'var(--fs-caption)', margin: 0 }}>
                Im Plan stecken {fmt(result.sloopsUsed, 0)} Somersloops{sloopsOwned !== undefined && result.sloopsUsed > sloopsOwned ? <strong style={{ color: 'var(--danger-ink)' }}> – mehr als ihr im Lager habt</strong> : ''}. Einzelne Zeilen schaltest du in der Tabelle um.
              </p>
            )}
            <Switch checked={input.useShards} onChange={(v) => updateInput({ useShards: v })}>Power Shards zum Übertakten nutzen</Switch>
            <Switch checked={showLocked} onChange={setShowLocked}>Gesperrte Alternativrezepte vorschlagen</Switch>
            <Switch checked={!!input.allowOreConversion} onChange={(v) => updateInput({ allowOreConversion: v })}>Erz-Umwandlung im Konverter erlauben</Switch>
            <Switch checked={!!input.includeLockedStandard} onChange={(v) => updateInput({ includeLockedStandard: v })}>Noch gesperrte Standardrezepte erlauben (nächste Stufe)</Switch>
            <p className="muted" style={{ fontSize: 'var(--fs-caption)', margin: 0 }}>
              {snapshotRecipes
                ? `Rechnet mit ${recipes.filter((r) => GD.recipes[r]?.alternate).length} freigeschalteten Alternativrezepten aus dem Spielstand.`
                : `Noch kein Spielstand: rechnet mit Standardrezepten und ${recipes.filter((r) => GD.recipes[r]?.alternate).map((r) => recipeName(r).replace('Alternativ: ', '')).join(', ')}.`}
            </p>
          </div>
        </div>
      </section>

      {error && <Notice kind="bad">Die Berechnung ist abgebrochen: {error}. Lade die Seite neu und versuche es noch einmal.</Notice>}
      {!result ? (
        <div className="card"><p className="muted">Rechne …</p></div>
      ) : !result.ok ? (
        <div className="card"><FailureView failure={result} onAllowLocked={input.includeLockedStandard ? undefined : () => updateInput({ includeLockedStandard: true })} /></div>
      ) : (
        <div style={{ opacity: busy ? 0.6 : 1, transition: 'opacity 180ms' }} className="stack">
          {lockedUsed.size > 0 && (
            <Notice kind="warn">
              Dieser Plan nutzt {lockedUsed.size} noch nicht freigeschaltete {lockedUsed.size === 1 ? 'Rezept' : 'Rezepte'}, z. B. {[...lockedUsed].slice(0, 3).map(recipeName).join(', ')}.
              Im Diagramm und in der Tabelle sind sie als „gesperrt“ markiert. Gebaut werden kann das erst nach dem Freischalten.
            </Notice>
          )}
          <PlanResultView
            locked={lockedUsed}
            onToggleShards={(recipe, on) => updateInput({ shardOverrides: { ...input.shardOverrides, [recipe]: on } })}
            onSetSloops={(recipe, mode) => {
              const next = { ...input.sloopOverrides };
              if (mode) next[recipe] = mode; else delete next[recipe];
              updateInput({ sloopOverrides: next });
            }}
            result={result} checklist={plan.checklist} onChecklist={onChecklist} alternates={showLocked ? alternates : null}
            objectiveLabel={OBJECTIVES.find((o) => o.value === input.objective)!.label}
            referencePowerMW={plan.origin === 'import:phase5' ? PHASE5_IMPORT.referencePowerMW : undefined}
            snapshot={snapshot} factories={factories} planId={isSaved ? plan.id : undefined}
          />
        </div>
      )}
    </>
  );
}

function TargetRow({ item, rate, onRate, onRemove }: { item: string; rate: number; onRate: (r: number) => void; onRemove: () => void }) {
  return (
    <li className="row" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 'var(--r-pill)', padding: '5px 5px 5px 8px' }}>
      <ItemIcon id={item} size="s" />
      <span style={{ flex: 1, minWidth: 0 }}>{itemName(item)}</span>
      <input className="input small num" type="number" min={0} step="any" value={rate} onChange={(e) => onRate(Math.max(0, Number(e.target.value) || 0))} style={{ width: 110 }} aria-label={`Menge ${itemName(item)}`} />
      <span className="muted" style={{ fontSize: 'var(--fs-caption)', width: 48 }}>{GD.items[item]?.form !== 'solid' ? 'm³/min' : '/min'}</span>
      <button className="btn icon small ghost" onClick={onRemove} aria-label={`${itemName(item)} entfernen`}><X /></button>
    </li>
  );
}

function FailureView({ failure, onAllowLocked }: { failure: PlanFailure; onAllowLocked?: () => void }) {
  if (failure.reason === 'empty') {
    return <Empty title="Was wollt ihr bauen?">Such oben ein Item aus und gib an, wie viel pro Minute rauskommen soll. Oder nimm die Vorlage „Nächste Aufzugphase“.</Empty>;
  }
  if (failure.reason === 'unreachable') {
    return (
      <div className="stack" style={{ gap: 'var(--s-3)' }}>
        <Notice kind="warn">
          <strong>{failure.unreachable.map(itemName).join(', ')}</strong> lässt sich mit euren freigeschalteten Rezepten nicht herstellen.
        </Notice>
        {failure.lockedRecipes.length > 0 && (
          <p style={{ margin: 0 }}>Das würde helfen: {failure.lockedRecipes.slice(0, 6).map(recipeName).join(', ')}. Schaltet eins davon frei und synchronisiert danach den Spielstand.</p>
        )}
        {onAllowLocked && <button className="btn primary" style={{ alignSelf: 'flex-start' }} onClick={onAllowLocked}>Trotzdem planen, mit noch gesperrten Standardrezepten</button>}
      </div>
    );
  }
  return <Notice kind="warn">Mit diesen Vorgaben geht die Rechnung nicht auf. Prüfe die Inputs oder erlaube mehr Rezepte.</Notice>;
}
