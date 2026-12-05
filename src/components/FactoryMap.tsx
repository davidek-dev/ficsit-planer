/**
 * Kartenansicht: Fundamente als Raster, Gebäude als Punkte, Fabriken als Rahmen mit Namen.
 * Ohne Spielkarte im Hintergrund (die ist eine Spielgrafik). Ziehen verschiebt, Mausrad zoomt,
 * Klick auf ein Gebäude wählt seine Fabrik.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { FullscreenBackdrop, FullscreenButton, useFullscreen, useWheelZoom } from '../lib/viewport';
import { Scan, Minus, Plus } from 'lucide-react';
import type { Factory } from '../lib/factories';
import type { Snapshot } from '../shared/snapshot';

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export function FactoryMap({ snapshot, factories, selected, onSelect, height = 610 }: {
  snapshot: Snapshot; factories: Factory[]; selected: string | null; onSelect: (key: string | null) => void; height?: number;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 1000, h: height });
  const [view, setView] = useState<{ x: number; y: number; k: number } | null>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const [theme, setTheme] = useState(document.documentElement.dataset.theme);

  // Welt-Grenzen aus Fundamenten und Gebäuden (Meter)
  const world = useMemo(() => {
    const xs: number[] = [];
    const ys: number[] = [];
    const c = snapshot.foundations.cell;
    for (const [x, y] of snapshot.foundations.cells) { xs.push(x * c); ys.push(y * c); }
    for (const f of factories) { xs.push(f.bounds.minX, f.bounds.maxX); ys.push(f.bounds.minY, f.bounds.maxY); }
    if (xs.length === 0) return { minX: -100, minY: -100, maxX: 100, maxY: 100 };
    return { minX: Math.min(...xs) - 60, minY: Math.min(...ys) - 60, maxX: Math.max(...xs) + 60, maxY: Math.max(...ys) + 60 };
  }, [snapshot, factories]);

  const fit = () => {
    const k = Math.min(size.w / (world.maxX - world.minX), size.h / (world.maxY - world.minY));
    setView({ k, x: (size.w - (world.maxX - world.minX) * k) / 2 - world.minX * k, y: (size.h - (world.maxY - world.minY) * k) / 2 - world.minY * k });
  };

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    const mo = new MutationObserver(() => setTheme(document.documentElement.dataset.theme));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => { ro.disconnect(); mo.disconnect(); };
  }, [height]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (!view) fit(); }, [size, world]);

  // Auf ausgewählte Fabrik zoomen
  useEffect(() => {
    const f = factories.find((x) => x.key === selected);
    if (!f || f.machines.length + f.extractors.length === 0) return;
    const w = Math.max(80, f.bounds.maxX - f.bounds.minX) * 1.6;
    const h = Math.max(80, f.bounds.maxY - f.bounds.minY) * 1.6;
    const k = Math.min(size.w / w, size.h / h, 6);
    setView({ k, x: size.w / 2 - f.center.x * k, y: size.h / 2 - f.center.y * k });
  }, [selected, factories, size]);

  const ownerOf = useMemo(() => {
    const m = new Map<string, Factory>();
    for (const f of factories) {
      for (const x of f.machines) m.set(x.id, f);
      for (const x of f.extractors) m.set(x.id, f);
    }
    return m;
  }, [factories]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !view) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = size.w * dpr;
    c.height = size.h * dpr;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    const tx = (x: number) => view.x + x * view.k;
    const ty = (y: number) => view.y + y * view.k;
    const cell = snapshot.foundations.cell;
    ctx.fillStyle = css('--line');
    const cs = Math.max(1, cell * view.k);
    for (const [x, y] of snapshot.foundations.cells) ctx.fillRect(tx(x * cell), ty(y * cell), cs, cs);

    const sel = factories.find((f) => f.key === selected);
    if (sel) {
      ctx.strokeStyle = css('--accent-edge');
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      const p = 18;
      ctx.beginPath();
      ctx.roundRect(tx(sel.bounds.minX - p), ty(sel.bounds.minY - p), (sel.bounds.maxX - sel.bounds.minX + 2 * p) * view.k, (sel.bounds.maxY - sel.bounds.minY + 2 * p) * view.k, 13);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const r = Math.max(1.6, Math.min(4, view.k * 4));
    const colors = { running: css('--accent-edge'), missingInput: css('--warn-ink'), outputFull: css('--line-strong'), other: css('--danger-ink') };
    for (const m of snapshot.machines) {
      const dim = sel && ownerOf.get(m.id) !== sel;
      ctx.globalAlpha = dim ? 0.25 : 1;
      ctx.fillStyle = m.status === 'running' ? colors.running : m.status === 'missingInput' ? colors.missingInput : m.status === 'outputFull' || m.status === 'unknown' ? colors.outputFull : colors.other;
      ctx.beginPath();
      ctx.arc(tx(m.pos.x), ty(m.pos.y), r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = css('--text');
    for (const e of snapshot.extractors) {
      ctx.globalAlpha = sel && ownerOf.get(e.id) !== sel ? 0.25 : 1;
      const x = tx(e.pos.x);
      const y = ty(e.pos.y);
      ctx.beginPath();
      ctx.moveTo(x, y - r * 1.4); ctx.lineTo(x + r * 1.3, y + r); ctx.lineTo(x - r * 1.3, y + r); ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }, [snapshot, factories, selected, view, size, ownerOf, theme]);

  const pick = (px: number, py: number) => {
    if (!view) return;
    let best: string | null = null;
    let bd = 14 * 14;
    for (const [id, f] of ownerOf) {
      const b = f.machines.find((m) => m.id === id) ?? f.extractors.find((e) => e.id === id);
      if (!b) continue;
      const d = (view.x + b.pos.x * view.k - px) ** 2 + (view.y + b.pos.y * view.k - py) ** 2;
      if (d < bd) { bd = d; best = f.key; }
    }
    onSelect(best);
  };

  const [full, setFull] = useFullscreen();
  // Nach dem Umschalten der Großansicht neu einpassen (Größe ändert sich)
  const refit = useRef(false);
  useEffect(() => { refit.current = true; }, [full]);
  useEffect(() => {
    if (!refit.current) return;
    refit.current = false;
    const f = factories.find((x) => x.key === selected);
    if (f && f.machines.length + f.extractors.length > 0) {
      const w = Math.max(80, f.bounds.maxX - f.bounds.minX) * 1.6;
      const h = Math.max(80, f.bounds.maxY - f.bounds.minY) * 1.6;
      const k = Math.min(size.w / w, size.h / h, 6);
      setView({ k, x: size.w / 2 - f.center.x * k, y: size.h / 2 - f.center.y * k });
    } else fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size]);
  useWheelZoom(wrap, (e) => {
    setView((v) => {
      if (!v) return v;
      const rect = wrap.current!.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const k = Math.min(20, Math.max(0.02, v.k * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
      return { k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k };
    });
  });

  const labels = view ? factories.filter((f) => f.machines.length >= 8 || f.key === selected).slice(0, 24) : [];

  return (
    <>
    <FullscreenBackdrop full={full} onClose={() => setFull(false)} />
    <div
      ref={wrap} className={`diagram ${full ? 'fullscreen' : ''}`} style={{ height, backgroundImage: 'none' }}
      onPointerDown={(e) => { if ((e.target as Element).closest('button')) return; drag.current = { x: e.clientX, y: e.clientY, moved: false }; }}
      onPointerMove={(e) => {
        if (!drag.current || !view) return;
        const dx = e.clientX - drag.current.x;
        const dy = e.clientY - drag.current.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) drag.current.moved = true;
        if (drag.current.moved) {
          setView({ ...view, x: view.x + dx, y: view.y + dy });
          drag.current.x = e.clientX;
          drag.current.y = e.clientY;
        }
      }}
      onPointerUp={(e) => {
        if (drag.current && !drag.current.moved) {
          const rect = wrap.current!.getBoundingClientRect();
          pick(e.clientX - rect.left, e.clientY - rect.top);
        }
        drag.current = null;
      }}
      role="img" aria-label="Karte der Fabriken. Die Fabriken stehen auch in der Liste darunter."
    >
      <canvas ref={canvas} style={{ width: size.w, height: size.h, position: 'absolute', inset: 0 }} />
      {labels.map((f) => (
        <span key={f.key} className={`map-label ${f.key === selected ? 'on' : ''}`}
          style={{ left: view!.x + f.center.x * view!.k, top: view!.y + (f.bounds.minY - 18) * view!.k }}>
          {f.name}
        </span>
      ))}
      <div className="diagram-tools">
        <button className="btn icon small" onClick={() => setView((v) => v && { ...v, k: v.k * 1.25, x: size.w / 2 - (size.w / 2 - v.x) * 1.25, y: size.h / 2 - (size.h / 2 - v.y) * 1.25 })} aria-label="Vergrößern"><Plus /></button>
        <button className="btn icon small" onClick={() => setView((v) => v && { ...v, k: v.k / 1.25, x: size.w / 2 - (size.w / 2 - v.x) / 1.25, y: size.h / 2 - (size.h / 2 - v.y) / 1.25 })} aria-label="Verkleinern"><Minus /></button>
        <button className="btn icon small" onClick={() => { onSelect(null); fit(); }} aria-label="Ganze Karte" title="Ganze Karte"><Scan /></button>
        <FullscreenButton full={full} onToggle={() => setFull((f) => !f)} />
      </div>
      <div className="map-legend">
        <span><i style={{ background: 'var(--accent-edge)' }} />läuft</span>
        <span><i style={{ background: 'var(--warn-ink)' }} />Input fehlt</span>
        <span><i style={{ background: 'var(--line-strong)' }} />Ausgang voll</span>
        <span><i style={{ background: 'var(--text)', clipPath: 'polygon(50% 0, 100% 100%, 0 100%)', borderRadius: 0 }} />Extraktor</span>
        <span><i style={{ background: 'var(--line)', borderRadius: 2 }} />Fundament</span>
      </div>
    </div>
    </>
  );
}
