/**
 * Produktionsbaum als Diagramm: Rohstoffe links, Endprodukte rechts.
 * Jeder Knoten zeigt das Gebäude (Anzahl, Taktrate) und was es herstellt.
 * Startlayout mit dagre; Knoten lassen sich verschieben, der Hintergrund zieht die Ansicht,
 * das Mausrad zoomt. Hover hebt die nachfolgende Baukette hervor, Klick hält sie fest.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { FullscreenBackdrop, FullscreenButton, useFullscreen, useWheelZoom } from '../lib/viewport';
import dagre from '@dagrejs/dagre';
import { Scan, Minus, Plus, RotateCcw } from 'lucide-react';
import { GD, buildingName, getLang, itemName, recipeName } from '../calc/gamedata';
import { bestExtractor, type PlanResult } from '../calc/planner';
import { fmt } from '../lib/format';
import { ItemIcon } from '../components/ui';

const W = 260;
const H = 89;

interface Pos { x: number; y: number }
type Kind = 'raw' | 'recipe' | 'out' | 'in';
type Drag =
  | { kind: 'view'; sx: number; sy: number; vx: number; vy: number }
  | { kind: 'node'; id: string; sx: number; sy: number; nx: number; ny: number };

/** Alles, was von einem Knoten abhängt: Knoten und Kanten entlang der Pfeilrichtung */
function downstreamOf(start: string, edges: PlanResult['edges']) {
  const nodes = new Set([start]);
  const used = new Set<number>();
  const stack = [start];
  while (stack.length) {
    const n = stack.pop()!;
    edges.forEach((e, i) => {
      if (e.from !== n) return;
      used.add(i);
      if (!nodes.has(e.to)) { nodes.add(e.to); stack.push(e.to); }
    });
  }
  return { nodes, edges: used };
}

export function Diagram({ result, locked }: { result: PlanResult; locked?: Set<string> }) {
  const layout = useMemo(() => {
    const g = new dagre.graphlib.Graph({ multigraph: true });
    g.setGraph({ rankdir: 'LR', nodesep: 34, ranksep: 233, marginx: 34, marginy: 34 });
    g.setDefaultEdgeLabel(() => ({}));
    const ids = new Set<string>();
    for (const e of result.edges) { ids.add(e.from); ids.add(e.to); }
    for (const id of ids) g.setNode(id, { width: W, height: H });
    result.edges.forEach((e, i) => g.setEdge(e.from, e.to, {}, `e${i}`));
    dagre.layout(g);
    const pos: Record<string, Pos> = {};
    for (const id of ids) { const n = g.node(id); pos[id] = { x: n.x - W / 2, y: n.y - H / 2 }; }
    const gr = g.graph();
    return { pos, ids: [...ids], width: gr.width ?? 800, height: gr.height ?? 600 };
  }, [result]);

  const [pos, setPos] = useState(layout.pos);
  const [view, setView] = useState({ x: 0, y: 0, k: 0.75 });
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const viewRef = useRef(view);
  useEffect(() => { viewRef.current = view; }, [view]);

  const fit = () => {
    const el = box.current;
    if (!el) return;
    const k = Math.min(1, el.clientWidth / layout.width, el.clientHeight / layout.height);
    setView({ k, x: (el.clientWidth - layout.width * k) / 2, y: (el.clientHeight - layout.height * k) / 2 });
  };
  /** Startansicht: lesbare Größe, Endprodukte rechts im Bild. Kleine Pläne passen ganz hinein. */
  const focusOutputs = () => {
    const el = box.current;
    if (!el) return;
    const fitK = Math.min(el.clientWidth / layout.width, el.clientHeight / layout.height);
    if (fitK >= 0.6) return fit();
    const k = 0.75;
    const outs = layout.ids.filter((id) => id.startsWith('out:'));
    const cy = outs.length ? outs.reduce((a, id) => a + layout.pos[id].y + H / 2, 0) / outs.length : layout.height / 2;
    setView({ k, x: el.clientWidth - layout.width * k - 21, y: el.clientHeight / 2 - cy * k });
  };
  useEffect(() => {
    setPos(layout.pos);
    focusOutputs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout]);

  const [full, setFull] = useFullscreen();
  // Nach dem Umschalten der Großansicht neu einpassen
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { requestAnimationFrame(() => (full ? fit() : focusOutputs())); }, [full]);
  useWheelZoom(box, (e) => { const r = box.current!.getBoundingClientRect(); zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - r.left, e.clientY - r.top); });

  const zoom = (factor: number, cx?: number, cy?: number) => {
    const el = box.current;
    const v = viewRef.current;
    const px = cx ?? (el ? el.clientWidth / 2 : 0);
    const py = cy ?? (el ? el.clientHeight / 2 : 0);
    const k = Math.min(2, Math.max(0.15, v.k * factor));
    setView({ k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k });
  };

  // Baukette: Hover hebt leicht hervor, Klick hält fest (erneuter Klick, Klick daneben oder Esc hebt auf)
  const [hover, setHover] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const active = pinned ?? hover;
  const chain = useMemo(() => (active ? downstreamOf(active, result.edges) : null), [active, result]);
  useEffect(() => { setPinned(null); setHover(null); }, [result]);
  useEffect(() => {
    if (!pinned) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setPinned(null); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [pinned]);
  const dim = (inChain: boolean) => (!chain || inChain ? 1 : pinned ? 0.14 : 0.4);

  const onDown = (e: RPointerEvent) => {
    if ((e.target as Element).closest('button')) return;
    const id = (e.target as Element).closest('[data-node]')?.getAttribute('data-node');
    if (id && pos[id]) drag.current = { kind: 'node', id, sx: e.clientX, sy: e.clientY, nx: pos[id].x, ny: pos[id].y };
    else drag.current = { kind: 'view', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
    box.current?.setPointerCapture(e.pointerId);
  };
  const onMove = (e: RPointerEvent) => {
    // Werte hier auslesen, nicht erst im State-Updater: drag.current kann dort schon wieder null sein
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (d.kind === 'view') {
      setView((v) => ({ ...v, x: d.vx + dx, y: d.vy + dy }));
    } else {
      const k = viewRef.current.k;
      setPos((p) => ({ ...p, [d.id]: { x: d.nx + dx / k, y: d.ny + dy / k } }));
    }
  };
  const onUp = (e: RPointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) > 4) return; // war ein Ziehen
    if (d.kind === 'node') setPinned((p) => (p === d.id ? null : d.id));
    else setPinned(null);
  };

  const lineMap = useMemo(() => new Map(result.lines.map((l) => [l.recipe, l])), [result]);
  const nodeLabel = (id: string) => {
    const [k, ref] = id.split(/:(.+)/);
    return k === 'recipe' ? itemName(GD.recipes[ref]?.outputs[0]?.item ?? ref) : itemName(ref);
  };
  const lang = getLang();

  return (
    <>
    <FullscreenBackdrop full={full} onClose={() => setFull(false)} />
    <div
      className={`diagram ${full ? 'fullscreen' : ''}`} ref={box}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current = null; }}
      role="img" aria-label="Produktionsbaum. Die gleichen Angaben stehen in der Tabelle."
    >
      <div className="diagram-tools">
        <button className="btn icon small" onClick={() => zoom(1.2)} aria-label="Vergrößern"><Plus /></button>
        <button className="btn icon small" onClick={() => zoom(1 / 1.2)} aria-label="Verkleinern"><Minus /></button>
        <button className="btn icon small" onClick={fit} aria-label="Alles zeigen" title="Alles zeigen"><Scan /></button>
        <button className="btn icon small" onClick={() => setPos(layout.pos)} aria-label="Anordnung zurücksetzen" title="Anordnung zurücksetzen"><RotateCcw /></button>
        <button className="btn small" onClick={focusOutputs}>Zu den Endprodukten</button>
        <FullscreenButton full={full} onToggle={() => setFull((f) => !f)} />
      </div>
      {pinned && (
        <div className="chain-banner" role="status">
          <span>Baukette ab <strong>{nodeLabel(pinned)}</strong> · {chain ? chain.nodes.size - 1 : 0} abhängige Schritte</span>
          <button className="btn small" onClick={() => setPinned(null)}>Markierung aufheben</button>
        </div>
      )}
      <svg width="100%" height="100%">
        <defs>
          <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M1 1L9 5L1 9" fill="none" stroke="var(--line-strong)" strokeWidth="1.5" strokeLinecap="round" />
          </marker>
          <marker id="arr-on" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M1 1L9 5L1 9" fill="none" stroke="var(--chain)" strokeWidth="2" strokeLinecap="round" />
          </marker>
        </defs>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {result.edges.map((e, i) => {
            const a = pos[e.from];
            const b = pos[e.to];
            if (!a || !b) return null;
            const x1 = a.x + W;
            const y1 = a.y + H / 2;
            const x2 = b.x - 4;
            const y2 = b.y + H / 2;
            const c = Math.max(55, Math.abs(x2 - x1) / 2);
            const mx = (x1 + x2) / 2;
            const my = (y1 + y2) / 2;
            const fluid = GD.items[e.item]?.form !== 'solid';
            const tier = (fluid ? GD.pipes : GD.belts).find((t) => t.id === e.transport.id);
            const tierLabel = tier ? `${e.transport.count > 1 ? `${e.transport.count}× ` : ''}${tier.name[lang].replace(/^(Förderband|Conveyor Belt) /, '').replace(/^Pipeline /, 'Rohr ')}` : '';
            const on = !!chain?.edges.has(i);
            return (
              <g key={i} style={{ opacity: dim(on), transition: 'opacity 150ms' }}>
                <path d={`M${x1} ${y1} C${x1 + c} ${y1}, ${x2 - c} ${y2}, ${x2} ${y2}`} fill="none" stroke={on ? 'var(--chain)' : 'var(--line-strong)'} strokeWidth={on ? 3 : 1.5} strokeDasharray={fluid ? '5 4' : undefined} markerEnd={on ? 'url(#arr-on)' : 'url(#arr)'} />
                <foreignObject x={mx - 110} y={my - 12} width={220} height={24} style={{ overflow: 'visible', pointerEvents: 'none' }}>
                  <div style={{ display: 'flex', justifyContent: 'center' }}>
                    <span style={{ display: 'inline-flex', gap: 5, alignItems: 'center', background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 999, padding: '1px 8px', fontSize: 11, whiteSpace: 'nowrap' }}>
                      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(e.rate, 1)}</span>
                      <span style={{ color: 'var(--text-muted)' }}>{itemName(e.item)}</span>
                      <span style={{ color: 'var(--accent-edge)', fontWeight: 500 }}>{tierLabel}</span>
                    </span>
                  </div>
                </foreignObject>
              </g>
            );
          })}
          {layout.ids.map((id) => {
            const p = pos[id];
            if (!p) return null;
            const [kindRaw, ref] = id.split(/:(.+)/);
            const kind = kindRaw as Kind;
            return (
              <g key={id} transform={`translate(${p.x} ${p.y})`} data-node={id} style={{ cursor: 'pointer', opacity: dim(!!chain?.nodes.has(id)), transition: 'opacity 150ms' }}
                onPointerEnter={() => { if (!drag.current) setHover(id); }} onPointerLeave={() => setHover((h) => (h === id ? null : h))}>
                {active === id && <rect x={-5} y={-5} width={W + 10} height={H + 10} rx={26} fill="none" stroke="var(--chain)" strokeWidth={pinned ? 3 : 2} />}
                {active !== id && chain?.nodes.has(id) && <rect x={-3} y={-3} width={W + 6} height={H + 6} rx={24} fill="none" stroke="var(--chain)" strokeWidth={1.5} strokeOpacity={0.7} />}
                <rect className={`node-card ${kind === 'out' ? 'target' : kind === 'raw' || kind === 'in' ? 'raw' : ''}`} width={W} height={H} rx={21} strokeWidth={1} />
                <foreignObject x={0} y={0} width={W} height={H} style={{ pointerEvents: 'none' }}>
                  <NodeBody kind={kind} refId={ref} result={result} line={kind === 'recipe' ? lineMap.get(ref) : undefined} locked={kind === 'recipe' && !!locked?.has(ref)} />
                </foreignObject>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
    </>
  );
}

function NodeBody({ kind, refId, result, line, locked }: {
  kind: Kind; refId: string; result: PlanResult; line?: PlanResult['lines'][number]; locked: boolean;
}) {
  const color = kind === 'raw' || kind === 'in' ? 'var(--on-inverse)' : kind === 'out' ? '#121312' : 'var(--text)';
  const small = { fontSize: 11, opacity: 0.72, whiteSpace: 'nowrap' as const, overflow: 'hidden', textOverflow: 'ellipsis' };
  let icon = refId;
  let title = '';
  let sub = '';
  let detail = '';
  let badgeItem: string | null = null;
  if (kind === 'recipe' && line) {
    const count = line.groups.reduce((a, g) => a + g.count, 0);
    const out = GD.recipes[refId]?.outputs[0];
    const rate = line.outputs.find((o) => o.item === out?.item)?.rate ?? 0;
    icon = line.building;
    badgeItem = out?.item ?? null;
    title = `${count}× ${buildingName(line.building)}`;
    sub = line.groups.map((g) => `${g.count}× ${fmt(g.clock, 2)} %${g.sloops ? ` +${g.sloops} S` : ''}`).join(' · ');
    detail = `${recipeName(refId).replace(/^(Alternativ|Alternate): /, '')} · ${fmt(rate, 1)}/min · ${fmt(line.power, 0)} MW`;
  } else if (kind === 'raw') {
    const raw = result.raw.find((r) => r.item === refId);
    const ex = bestExtractor(refId);
    const normal = raw?.extractors.find((e) => e.purity === 'normal');
    icon = ex?.id ?? refId;
    badgeItem = refId;
    title = itemName(refId);
    sub = `Abbau ${fmt(raw?.rate ?? 0, 1)}/min`;
    detail = normal && ex ? `${normal.at100}× ${buildingName(ex.id)} (normal, 100 %)` : '';
  } else if (kind === 'in') {
    title = itemName(refId);
    sub = `Vorhanden ${fmt(result.usedInputs.find((r) => r.item === refId)?.rate ?? 0, 1)}/min`;
  } else {
    title = itemName(refId);
    sub = `Ziel ${fmt(result.outputs.find((r) => r.item === refId)?.rate ?? 0, 2)}/min`;
  }
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', height: '100%', padding: '0 13px', color }}>
      <span style={{ position: 'relative', flexShrink: 0 }}>
        <ItemIcon id={icon} size="l" />
        {badgeItem && badgeItem !== icon && (
          <span style={{ position: 'absolute', right: -6, bottom: -6 }}><ItemIcon id={badgeItem} size="s" /></span>
        )}
      </span>
      <div style={{ minWidth: 0, lineHeight: 1.3 }}>
        <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {title} {locked && <span className="badge bad" style={{ height: 16, fontSize: 9, verticalAlign: 1 }}>gesperrt</span>}
        </div>
        <div style={small}>{sub}</div>
        {detail && <div style={{ ...small, opacity: 0.6 }}>{detail}</div>}
      </div>
    </div>
  );
}
