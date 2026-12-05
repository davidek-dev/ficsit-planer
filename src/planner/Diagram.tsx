/**
 * Produktionsbaum als Diagramm: Rohstoffe links, Endprodukte rechts.
 * Layout mit dagre, Darstellung als SVG mit HTML-Knoten. Ziehen verschiebt, Mausrad zoomt.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent, type WheelEvent } from 'react';
import dagre from '@dagrejs/dagre';
import { Maximize2, Minus, Plus } from 'lucide-react';
import { GD, buildingName, itemName, recipeName } from '../calc/gamedata';
import type { PlanResult } from '../calc/planner';
import { fmt } from '../lib/format';
import { ItemIcon } from '../components/ui';

const W = 233;
const H = 89;

interface Node { id: string; kind: 'raw' | 'recipe' | 'out' | 'in'; x: number; y: number }

export function Diagram({ result }: { result: PlanResult }) {
  const layout = useMemo(() => {
    const g = new dagre.graphlib.Graph({ multigraph: true });
    g.setGraph({ rankdir: 'LR', nodesep: 21, ranksep: 144, marginx: 34, marginy: 34 });
    g.setDefaultEdgeLabel(() => ({}));
    const ids = new Set<string>();
    for (const e of result.edges) { ids.add(e.from); ids.add(e.to); }
    for (const id of ids) g.setNode(id, { width: W, height: H });
    result.edges.forEach((e, i) => g.setEdge(e.from, e.to, { width: 89, height: 21, labelpos: 'c' }, `e${i}`));
    dagre.layout(g);
    const nodes: Node[] = [...ids].map((id) => {
      const n = g.node(id);
      return { id, kind: id.split(':')[0] as Node['kind'], x: n.x - W / 2, y: n.y - H / 2 };
    });
    const edges = result.edges.map((e, i) => ({ ...e, points: g.edge({ v: e.from, w: e.to, name: `e${i}` }).points as { x: number; y: number }[] }));
    const gr = g.graph();
    return { nodes, edges, width: gr.width ?? 800, height: gr.height ?? 600 };
  }, [result]);

  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 0.7 });
  const drag = useRef<{ x: number; y: number } | null>(null);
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
    const outs = layout.nodes.filter((n) => n.kind === 'out');
    const cy = outs.length ? outs.reduce((a, n) => a + n.y + H / 2, 0) / outs.length : layout.height / 2;
    setView({ k, x: el.clientWidth - layout.width * k - 21, y: el.clientHeight / 2 - cy * k });
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(focusOutputs, [layout]);
  const zoom = (factor: number, cx?: number, cy?: number) => setView((v) => {
    const el = box.current;
    const px = cx ?? (el ? el.clientWidth / 2 : 0);
    const py = cy ?? (el ? el.clientHeight / 2 : 0);
    const k = Math.min(2, Math.max(0.15, v.k * factor));
    return { k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k };
  });
  const lineMap = new Map(result.lines.map((l) => [l.recipe, l]));

  return (
    <div
      className="diagram" ref={box}
      onWheel={(e: WheelEvent) => { const r = box.current!.getBoundingClientRect(); zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - r.left, e.clientY - r.top); }}
      onPointerDown={(e: PointerEvent) => { if ((e.target as Element).closest('button')) return; drag.current = { x: e.clientX - view.x, y: e.clientY - view.y }; (e.target as Element).setPointerCapture?.(e.pointerId); }}
      onPointerMove={(e: PointerEvent) => { if (drag.current) setView((v) => ({ ...v, x: e.clientX - drag.current!.x, y: e.clientY - drag.current!.y })); }}
      onPointerUp={() => { drag.current = null; }}
      role="img" aria-label="Produktionsbaum. Die gleichen Angaben stehen in der Tabelle."
    >
      <div className="diagram-tools">
        <button className="btn icon small" onClick={() => zoom(1.2)} aria-label="Vergrößern"><Plus /></button>
        <button className="btn icon small" onClick={() => zoom(1 / 1.2)} aria-label="Verkleinern"><Minus /></button>
        <button className="btn icon small" onClick={fit} aria-label="Alles zeigen" title="Alles zeigen"><Maximize2 /></button>
        <button className="btn small" onClick={focusOutputs}>Zu den Endprodukten</button>
      </div>
      <svg width="100%" height="100%">
        <defs>
          <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M1 1L9 5L1 9" fill="none" stroke="var(--line-strong)" strokeWidth="1.5" strokeLinecap="round" />
          </marker>
        </defs>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {layout.edges.map((e, i) => {
            const d = e.points.map((p, j) => `${j === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' ');
            const mid = e.points[Math.floor(e.points.length / 2)];
            const fluid = GD.items[e.item]?.form !== 'solid';
            const tier = (fluid ? GD.pipes : GD.belts).find((t) => t.id === e.transport.id);
            const tierLabel = tier ? `${e.transport.count > 1 ? `${e.transport.count}× ` : ''}${tier.name.de.replace('Förderband ', '').replace('Pipeline ', 'Rohr ')}` : '';
            return (
              <g key={i}>
                <path d={d} fill="none" stroke="var(--line-strong)" strokeWidth={1.5} strokeDasharray={fluid ? '5 4' : undefined} markerEnd="url(#arr)" />
                <foreignObject x={mid.x - 80} y={mid.y - 12} width={160} height={24} style={{ overflow: 'visible' }}>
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
          {layout.nodes.map((n) => {
            const [, ref] = n.id.split(/:(.+)/);
            const line = n.kind === 'recipe' ? lineMap.get(ref) : undefined;
            const item = n.kind === 'recipe' ? GD.recipes[ref]?.outputs[0]?.item ?? '' : ref;
            const cls = n.kind === 'out' ? 'target' : n.kind === 'raw' || n.kind === 'in' ? 'raw' : '';
            const amount = n.kind === 'raw' ? result.raw.find((r) => r.item === ref)?.rate
              : n.kind === 'in' ? result.usedInputs.find((r) => r.item === ref)?.rate
              : n.kind === 'out' ? result.outputs.find((r) => r.item === ref)?.rate : undefined;
            return (
              <g key={n.id} transform={`translate(${n.x} ${n.y})`}>
                <rect className={`node-card ${cls}`} width={W} height={H} rx={21} strokeWidth={1} />
                <foreignObject x={0} y={0} width={W} height={H}>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center', height: '100%', padding: '0 13px', color: cls === 'raw' ? 'var(--on-inverse)' : cls === 'target' ? '#121312' : 'var(--text)' }}>
                    <ItemIcon id={item} />
                    <div style={{ minWidth: 0, lineHeight: 1.3 }}>
                      <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {n.kind === 'recipe' ? recipeName(ref) : itemName(ref)}
                      </div>
                      <div style={{ fontSize: 11, opacity: 0.75 }}>
                        {line
                          ? line.groups.map((gr) => `${gr.count}× ${fmt(gr.clock, 2)} %${gr.sloops ? ` +${gr.sloops} S` : ''}`).join(', ')
                          : n.kind === 'raw' ? `Abbau ${fmt(amount ?? 0, 1)}/min`
                          : n.kind === 'in' ? `Vorhanden ${fmt(amount ?? 0, 1)}/min`
                          : `Ziel ${fmt(amount ?? 0, 2)}/min`}
                      </div>
                      {line && <div style={{ fontSize: 11, opacity: 0.6 }}>{buildingName(line.building)} · {fmt(line.power, 0)} MW</div>}
                    </div>
                  </div>
                </foreignObject>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}
