/**
 * Weltkarte von oben: Fundamente, Wände, Dächer, Gebäude, Förderbänder, Rohre, Schienen,
 * Stromleitungen und der Zustand der Maschinen. Ebenen lassen sich ein- und ausblenden.
 *
 * Hintergrund: die Spielkarte aus public/map (Übersicht 2048 px, beim Reinzoomen Kacheln aus der
 * 8192-px-Grafik). Bereich siehe MAP_IMAGE_BOUNDS. Farben der Bauten wie im Spiel, unabhängig vom Theme.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Map as MapIcon, Minus, Plus, Scan } from 'lucide-react';
import { FullscreenBackdrop, FullscreenButton, useFullscreen, useWheelZoom } from '../lib/viewport';
import { buildingName, itemName, recipeName } from '../calc/gamedata';
import { ItemIcon } from '../components/ui';
import { api } from '../lib/api';
import { buildFactories } from '../lib/factories';
import { fmt, fmtPct } from '../lib/format';
import { useFactoryOverrides, useLatestSnapshot } from '../lib/hooks';
import { Empty, Freshness, Notice } from '../components/ui';
import { EMPTY_OVERRIDES } from '../shared/factories';
import { MAP_IMAGE_BOUNDS, lineOffset, shapeStride, type MapData, type MapLayer } from '../shared/map';
import type { Machine } from '../shared/snapshot';
import type { Factory } from '../lib/factories';
import nodeData from '../data/resource-nodes.json';


type LayerKey = MapLayer | 'belt' | 'pipe' | 'rail' | 'power' | 'hyper' | 'status' | 'nodes' | 'labels' | 'problems';
const LAYERS: { key: LayerKey; label: string; on: boolean }[] = [
  { key: 'foundation', label: 'Fundamente', on: true },
  { key: 'wall', label: 'Wände', on: true },
  { key: 'roof', label: 'Dächer', on: false },
  { key: 'belt', label: 'Förderbänder', on: true },
  { key: 'pipe', label: 'Rohre', on: true },
  { key: 'production', label: 'Produktion', on: true },
  { key: 'extraction', label: 'Abbau', on: true },
  { key: 'power', label: 'Strom-Gebäude', on: true },
  { key: 'logistics', label: 'Logistik', on: true },
  { key: 'special', label: 'Sonstiges', on: true },
  { key: 'rail', label: 'Schienen', on: true },
  { key: 'hyper', label: 'Hypertubes', on: true },
  { key: 'status', label: 'Maschinenstatus', on: false },
  { key: 'nodes', label: 'Ressourcen-Nodes', on: false },
  { key: 'labels', label: 'Fabriknamen', on: true },
  { key: 'problems', label: 'Probleme', on: true },
];
const LINE_LAYERS = ['belt', 'pipe', 'rail', 'power', 'hyper'] as const;

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export function WorldMap() {
  const { data: snapshot } = useLatestSnapshot();
  const { data: ovRes } = useFactoryOverrides();
  const { data: map, isLoading, error } = useQuery({ queryKey: ['map', snapshot?.id], queryFn: api.latestMap, enabled: !!snapshot, staleTime: Infinity });
  const factories = useMemo(() => (snapshot ? buildFactories(snapshot, ovRes?.data ?? EMPTY_OVERRIDES) : []), [snapshot, ovRes]);
  const [layers, setLayers] = useState<Record<string, boolean>>(() => ({ ...Object.fromEntries(LAYERS.map((l) => [l.key, l.on])), powerlines: false }));

  return (
    <div className="page" style={{ maxWidth: 'none' }}>
      <header className="page-head">
        <div>
          <h1 className="title">Karte <span className="chip-inline lime" aria-hidden="true"><MapIcon /></span></h1>
          <p className="subtitle">Alles, was ihr gebaut habt. Ziehen verschiebt, Mausrad zoomt, Klick auf eine Maschine zeigt Details.</p>
        </div>
        <div className="head-actions"><Freshness snapshot={snapshot} /></div>
      </header>
      <div className="pills" aria-label="Ebenen">
        {LAYERS.map((l) => (
          <button key={l.key} className={`pill ${layers[l.key] ? 'on' : ''}`} aria-pressed={layers[l.key]} onClick={() => setLayers((s) => ({ ...s, [l.key]: !s[l.key] }))}>{l.label}</button>
        ))}
        <button className={`pill ${layers.powerlines ? 'on' : ''}`} aria-pressed={layers.powerlines} onClick={() => setLayers((s) => ({ ...s, powerlines: !s.powerlines }))}>Stromleitungen</button>
      </div>
      {!snapshot ? (
        <div className="card"><Empty title="Noch kein Spielstand da" action={<Link to="/sync" className="btn primary">Spielstand synchronisieren</Link>} /></div>
      ) : isLoading ? (
        <div className="card"><p className="muted">Lade die Karte …</p></div>
      ) : error || !map ? (
        <Notice kind="warn">{(error as Error)?.message ?? 'Keine Kartendaten.'} Die Karte gibt es ab dem nächsten Sync.</Notice>
      ) : (
        <MapCanvas map={map} machines={snapshot.machines} factories={factories} layers={layers} />
      )}
    </div>
  );
}

type Paths = Partial<Record<LayerKey | 'powerlines', Path2D>>;
/** Höhenschicht: alles mit ähnlicher Höhe, von unten nach oben gezeichnet (wie von oben gesehen) */
interface Band { level: number; paths: Paths }
interface Built { bands: Band[]; bounds: { minX: number; minY: number; maxX: number; maxY: number }; zMin: number; zMax: number }

/** Höhe einer Schicht in dm (4 m, typischer Abstand zwischen Etagen) */
const BAND = 40;

function buildPaths(map: MapData): Built {
  const bands = new Map<number, Paths>();
  const path = (z: number, k: LayerKey | 'powerlines') => {
    const level = Math.floor(z / BAND);
    let b = bands.get(level);
    if (!b) { b = {}; bands.set(level, b); }
    return (b[k] ??= new Path2D());
  };
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  let zMin = Infinity; let zMax = -Infinity;
  const s = map.shapes;
  const stride = shapeStride(map);
  for (let i = 0; i < s.length; i += stride) {
    const kind = map.kinds[s[i]];
    const x = s[i + 1]; const y = s[i + 2]; const a = (s[i + 3] * Math.PI) / 180;
    const z = stride === 5 ? s[i + 4] : 0;
    const hw = (kind.w * 10) / 2; const hh = (kind.h * 10) / 2;
    const c = Math.cos(a); const sn = Math.sin(a);
    const p = path(z, kind.layer);
    p.moveTo(x + -hw * c - -hh * sn, y + -hw * sn + -hh * c);
    p.lineTo(x + hw * c - -hh * sn, y + hw * sn + -hh * c);
    p.lineTo(x + hw * c - hh * sn, y + hw * sn + hh * c);
    p.lineTo(x + -hw * c - hh * sn, y + -hw * sn + hh * c);
    p.closePath();
    if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < zMin) zMin = z; if (z > zMax) zMax = z;
  }
  const off = lineOffset(map);
  for (const layer of LINE_LAYERS) {
    for (const pts of map.lines[layer]) {
      const z = off ? pts[0] : 0;
      const p = path(z, layer === 'power' ? 'powerlines' : layer);
      p.moveTo(pts[off], pts[off + 1]);
      for (let i = off + 2; i < pts.length; i += 2) p.lineTo(pts[i], pts[i + 1]);
    }
  }
  return {
    bands: [...bands].sort((a, b) => a[0] - b[0]).map(([level, paths]) => ({ level, paths })),
    bounds: { minX: minX - 500, minY: minY - 500, maxX: maxX + 500, maxY: maxY + 500 },
    zMin: Number.isFinite(zMin) ? zMin / 10 : 0, zMax: Number.isFinite(zMax) ? zMax / 10 : 0,
  };
}

/** Farben für Maschinen mit Problemen (andere Zustände werden nicht markiert) */
const PROBLEM_COLOR: Partial<Record<Machine['status'], string>> = { missingInput: '#e8590c', noPower: '#d6336c', paused: '#868e96', noRecipe: '#868e96' };
const PROBLEM_LABEL: Partial<Record<Machine['status'], string>> = { missingInput: 'Input fehlt', noPower: 'kein Strom', paused: 'pausiert', noRecipe: 'kein Rezept' };

/** Probleme je Fabrik: Anzahl je Zustand und die häufigsten fehlenden Zutaten */
function problemsByFactory(factories: Factory[]) {
  return factories.map((f) => {
    const bad = f.machines.filter((m) => PROBLEM_COLOR[m.status]);
    const missing = new Map<string, number>();
    for (const m of bad) for (const i of m.missing ?? []) missing.set(i, (missing.get(i) ?? 0) + 1);
    const counts = new Map<string, number>();
    for (const m of bad) counts.set(m.status, (counts.get(m.status) ?? 0) + 1);
    return { f, bad, counts: [...counts], missing: [...missing].sort((a, b) => b[1] - a[1]).slice(0, 4) };
  }).filter((x) => x.bad.length > 0).sort((a, b) => b.bad.length - a.bad.length);
}

/** Ressourcen-Nodes aus der SCIM-Liste in Spielkoordinaten (dm) */
const NODES = (nodeData as unknown as { nodes: [string, string, number, number][] }).nodes.map(([item, purity, lng, lat]) => ({
  item, purity, x: ((lng - 71.41522) * 5859.37) / 10, y: (-(lat + 80) * 5859.37) / 10,
}));

function MapCanvas({ map, machines, factories, layers }: { map: MapData; machines: Machine[]; factories: Factory[]; layers: Record<string, boolean> }) {
  const factoryOf = (id: string) => factories.find((f) => f.machines.some((m) => m.id === id))?.name ?? '';
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const built = useMemo(() => buildPaths(map), [map]);
  const [size, setSize] = useState({ w: 1200, h: 760 });
  const [view, setView] = useState<{ x: number; y: number; k: number } | null>(null);
  const drag = useRef<{ sx: number; sy: number; vx: number; vy: number; moved: boolean } | null>(null);
  const [picked, setPicked] = useState<Machine | null>(null);
  const [bg, setBg] = useState<HTMLImageElement | null>(null);
  const tiles = useRef(new Map<string, HTMLImageElement | null>());
  const [tick, setTick] = useState(0);
  const [theme, setTheme] = useState(document.documentElement.dataset.theme);
  /** Höhenschnitt in Metern: nur Bauten bis zu dieser Höhe zeigen (null = alles) */
  const [maxZ, setMaxZ] = useState<number | null>(null);
  const visible = (m: Machine) => maxZ === null || m.pos.z <= maxZ + 2;
  const problems = useMemo(() => problemsByFactory(factories), [factories]);
  const [panelOpen, setPanelOpen] = useState(true);
  /** Auf eine Fabrik zoomen (Grenzen in Metern) */
  const focusFactory = (f: Factory) => {
    const w = Math.max(80, f.bounds.maxX - f.bounds.minX) * 10 * 1.4;
    const h = Math.max(80, f.bounds.maxY - f.bounds.minY) * 10 * 1.4;
    const k = Math.min(size.w / w, size.h / h, 3);
    setView({ k, x: size.w / 2 - f.center.x * 10 * k, y: size.h / 2 - f.center.y * 10 * k });
  };

  useEffect(() => {
    const img = new Image();
    img.onload = () => setBg(img);
    img.src = '/map/overview.webp';
    const el = wrap.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    const mo = new MutationObserver(() => setTheme(document.documentElement.dataset.theme));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => { ro.disconnect(); mo.disconnect(); };
  }, []);

  const fit = () => {
    const b = built.bounds;
    const k = Math.min(size.w / (b.maxX - b.minX), size.h / (b.maxY - b.minY));
    setView({ k, x: (size.w - (b.maxX - b.minX) * k) / 2 - b.minX * k, y: (size.h - (b.maxY - b.minY) * k) / 2 - b.minY * k });
  };
  // Startansicht aus der Adresse (?x=…&y=… in Metern, &z= Pixel pro Meter), sonst alles zeigen
  const fromUrl = () => {
    const q = new URLSearchParams(window.location.search);
    const x = Number(q.get('x')); const y = Number(q.get('y')); const z = Number(q.get('z') || 1);
    if (!q.has('x') || !q.has('y') || !Number.isFinite(x + y + z)) return false;
    const k = z / 10;
    setView({ k, x: size.w / 2 - x * 10 * k, y: size.h / 2 - y * 10 * k });
    return true;
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (!view && !fromUrl()) fit(); }, [size, built]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !view) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = size.w * dpr;
    c.height = size.h * dpr;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#4b7179'; // Meer außerhalb der Grafik, gleiche Farbe wie das Wasser am Kartenrand
    ctx.fillRect(0, 0, size.w, size.h);
    ctx.setTransform(dpr * view.k, 0, 0, dpr * view.k, dpr * view.x, dpr * view.y);
    const B = MAP_IMAGE_BOUNDS;
    const W = (B.maxX - B.minX) / 10;
    const Hh = (B.maxY - B.minY) / 10;
    if (bg) ctx.drawImage(bg, B.minX / 10, B.minY / 10, W, Hh);
    // Detailkacheln, sobald die Übersicht gröber als der Bildschirm wäre
    if (view.k * (W / 2048) > 1.3) {
      const n = 4;
      const tw = W / n;
      const th = Hh / n;
      const x0 = (-view.x / view.k - B.minX / 10) / tw;
      const y0 = (-view.y / view.k - B.minY / 10) / th;
      const x1 = x0 + size.w / view.k / tw;
      const y1 = y0 + size.h / view.k / th;
      for (let ty = Math.max(0, Math.floor(y0)); ty <= Math.min(n - 1, Math.floor(y1)); ty++) {
        for (let tx = Math.max(0, Math.floor(x0)); tx <= Math.min(n - 1, Math.floor(x1)); tx++) {
          const key = `${tx}-${ty}`;
          if (!tiles.current.has(key)) {
            tiles.current.set(key, null);
            const im = new Image();
            im.onload = () => { tiles.current.set(key, im); setTick((t) => t + 1); };
            im.src = `/map/tile-${key}.webp`;
          }
          const im = tiles.current.get(key);
          if (im) ctx.drawImage(im, B.minX / 10 + tx * tw, B.minY / 10 + ty * th, tw + 0.5, th + 0.5);
        }
      }
    }
    const px = 1 / view.k; // 1 Bildschirmpixel in Weltkoordinaten
    const cutLevel = maxZ === null ? Infinity : Math.floor((maxZ * 10) / BAND);
    for (const band of built.bands) {
      if (band.level > cutLevel) break;
      const P = band.paths;
      const fill = (k: LayerKey, color: string, alpha = 1, stroke?: string) => {
        const p = P[k];
        if (!p || !layers[k]) return;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = color;
        ctx.fill(p);
        if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = px; ctx.stroke(p); }
        ctx.globalAlpha = 1;
      };
      const line = (k: LayerKey | 'powerlines', color: string, width: number, dash?: number[]) => {
        const p = P[k];
        if (!p || !layers[k === 'powerlines' ? 'powerlines' : k]) return;
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(width, px);
        ctx.setLineDash(dash ? dash.map((d) => d * px) : []);
        ctx.stroke(p);
        ctx.setLineDash([]);
      };
      // Farben angelehnt ans Spiel: Beton-Fundamente, FICSIT-Orange für Maschinen
      fill('foundation', '#cfcdc4', 1, 'rgba(60,60,55,0.35)');
      fill('wall', '#8f8c82', 1);
      line('rail', '#2a2a28', 12);
      line('belt', '#3b3b38', 10);
      line('pipe', '#e8833a', 8);
      line('hyper', '#69b7e0', 8, [6, 4]);
      fill('logistics', '#5e5e5a', 1);
      fill('special', '#a99bd6', 0.95, '#3b3366');
      fill('power', '#f2c94c', 1, '#5a4610');
      fill('extraction', '#b07a3c', 1, '#3d2a12');
      fill('production', '#f39a3d', 1, '#4a2a08');
      fill('roof', '#b6b3aa', 0.85);
      line('powerlines', '#f7e463', 2);
    }
    if (layers.nodes) {
      const ring: Record<string, string> = { impure: css('--danger-ink'), normal: css('--warn-ink'), pure: css('--accent-edge') };
      const r = Math.max(60, 3 * px);
      ctx.lineWidth = 1.5 * px;
      ctx.globalAlpha = 0.7;
      for (const n of NODES) {
        ctx.strokeStyle = ring[n.purity] ?? css('--text-muted');
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    if (layers.status) {
      const colors: Record<string, string> = { running: css('--accent-edge'), missingInput: css('--warn-ink'), outputFull: css('--line-strong'), unknown: css('--line-strong') };
      const r = Math.max(12, 3 * px);
      for (const m of machines) {
        if (!visible(m)) continue;
        ctx.fillStyle = colors[m.status] ?? css('--danger-ink');
        ctx.beginPath();
        ctx.arc(m.pos.x * 10, m.pos.y * 10, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (layers.problems) {
      // Probleme immer gut sichtbar: Ring mit hellem Rand, Größe unabhängig vom Zoom
      const r = Math.max(30, 6 * px);
      for (const m of machines) {
        const color = PROBLEM_COLOR[m.status];
        if (!color || !visible(m)) continue;
        ctx.beginPath();
        ctx.arc(m.pos.x * 10, m.pos.y * 10, r, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.lineWidth = 2 * px;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      }
    }
    if (picked) {
      ctx.strokeStyle = css('--accent-edge');
      ctx.lineWidth = 3 * px;
      ctx.beginPath();
      ctx.arc(picked.pos.x * 10, picked.pos.y * 10, Math.max(80, 14 * px), 0, Math.PI * 2);
      ctx.stroke();
    }
    if (layers.labels) {
      // Beschriftung in Bildschirmkoordinaten, damit sie beim Zoomen gleich groß bleibt
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = '500 12px "Geist Variable", system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      const placed: { x: number; y: number; w: number }[] = [];
      for (const f of [...factories].filter((f) => f.machines.length > 0).sort((a, b) => b.machines.length - a.machines.length)) {
        const sx = f.center.x * 10 * view.k + view.x;
        const sy = (f.bounds.minY * 10) * view.k + view.y - 14;
        const w = ctx.measureText(f.name).width + 16;
        if (sx < -w || sx > size.w + w || sy < 0 || sy > size.h) continue;
        if (placed.some((p) => Math.abs(p.x - sx) < (p.w + w) / 2 && Math.abs(p.y - sy) < 24)) continue;
        placed.push({ x: sx, y: sy, w });
        ctx.fillStyle = css('--surface-2');
        ctx.strokeStyle = css('--line-strong');
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(sx - w / 2, sy - 11, w, 22, 11);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = css('--text');
        ctx.textAlign = 'center';
        ctx.fillText(f.name, sx, sy);
      }
    }
  }, [built, view, size, layers, machines, factories, picked, bg, theme, tick, maxZ]);

  const pick = (sx: number, sy: number) => {
    if (!view) return;
    const wx = (sx - view.x) / view.k;
    const wy = (sy - view.y) / view.k;
    let best: Machine | null = null;
    let bd = (18 / view.k) ** 2;
    for (const m of machines) {
      if (!visible(m)) continue;
      const d = (m.pos.x * 10 - wx) ** 2 + (m.pos.y * 10 - wy) ** 2;
      if (d < bd) { bd = d; best = m; }
    }
    setPicked(best);
  };

  const [full, setFull] = useFullscreen();
  const refit = useRef(false);
  const lastFull = useRef(full);
  // Nur nach dem Umschalten der Großansicht neu einpassen, nicht beim ersten Anzeigen
  useEffect(() => { if (lastFull.current !== full) { lastFull.current = full; refit.current = true; } }, [full]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (refit.current && view) { refit.current = false; fit(); } }, [size]);
  useWheelZoom(wrap, (e) => { const r = wrap.current!.getBoundingClientRect(); zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - r.left, e.clientY - r.top); });

  const zoomAt = (factor: number, px: number, py: number) => setView((v) => {
    if (!v) return v;
    const k = Math.min(40, Math.max(0.005, v.k * factor));
    return { k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k };
  });

  return (
    <div className="card flush" style={{ position: 'relative' }}>
      <FullscreenBackdrop full={full} onClose={() => setFull(false)} />
      <div
        ref={wrap} className={`diagram ${full ? 'fullscreen' : ''}`} style={{ height: 'max(610px, calc(100vh - 200px))', backgroundImage: 'none' }}
        onPointerDown={(e) => { if ((e.target as Element).closest('button')) return; if (view) drag.current = { sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false }; wrap.current?.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.sx;
          const dy = e.clientY - d.sy;
          if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
          if (d.moved) setView((v) => (v ? { ...v, x: d.vx + dx, y: d.vy + dy } : v));
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (d && !d.moved) { const r = wrap.current!.getBoundingClientRect(); pick(e.clientX - r.left, e.clientY - r.top); }
        }}
        role="img" aria-label="Karte aller Bauten von oben"
      >
        <canvas ref={canvas} style={{ width: size.w, height: size.h, display: 'block' }} />
        <div className="diagram-tools">
          <button className="btn icon small" onClick={() => zoomAt(1.4, size.w / 2, size.h / 2)} aria-label="Vergrößern"><Plus /></button>
          <button className="btn icon small" onClick={() => zoomAt(1 / 1.4, size.w / 2, size.h / 2)} aria-label="Verkleinern"><Minus /></button>
          <button className="btn icon small" onClick={fit} aria-label="Alles zeigen" title="Alles zeigen"><Scan /></button>
          <FullscreenButton full={full} onToggle={() => setFull((f) => !f)} />
        </div>
        {view && <ScaleBar k={view.k} />}
        {layers.problems && !picked && problems.length > 0 && (
          <div className="card problem-panel" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
            <button type="button" className="row between problem-head" onClick={() => setPanelOpen((o) => !o)} aria-expanded={panelOpen}>
              <strong style={{ fontWeight: 500 }}>Probleme</strong>
              <span className="muted num">{problems.reduce((a, p) => a + p.bad.length, 0)} Maschinen in {problems.length} Fabriken</span>
            </button>
            {panelOpen && (
              <div className="stack" style={{ gap: 4, maxHeight: 420, overflowY: 'auto', marginTop: 'var(--s-2)' }}>
                {problems.map((p) => (
                  <button key={p.f.key} type="button" className="problem-row" onClick={() => focusFactory(p.f)} title="Auf der Karte zeigen">
                    <span className="row between" style={{ width: '100%' }}>
                      <span style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.f.name}</span>
                      <span className="row" style={{ gap: 6, flex: 'none' }}>
                        {p.counts.map(([st, n]) => <span key={st} className="problem-chip" style={{ background: PROBLEM_COLOR[st as Machine['status']] }}>{n} {PROBLEM_LABEL[st as Machine['status']]}</span>)}
                      </span>
                    </span>
                    {p.missing.length > 0 && (
                      <span className="row wrap muted" style={{ gap: 8, fontSize: 'var(--fs-caption)' }}>
                        fehlt: {p.missing.map(([i, n]) => <span key={i} className="row" style={{ gap: 3 }}><ItemIcon id={i} size="s" />{itemName(i)}{n > 1 ? ` (${n})` : ''}</span>)}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {built.zMax - built.zMin > 8 && (
          <label className="height-cut" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
            <span>Höhe bis</span>
            <input type="range" min={Math.floor(built.zMin)} max={Math.ceil(built.zMax)} step={4}
              value={maxZ ?? Math.ceil(built.zMax)} aria-label="Bauten bis zu dieser Höhe zeigen"
              onChange={(e) => { const v = Number(e.target.value); setMaxZ(v >= Math.ceil(built.zMax) ? null : v); }} />
            <span className="num" style={{ minWidth: 55, textAlign: 'right' }}>{maxZ === null ? 'alles' : `${fmt(maxZ, 0)} m`}</span>
          </label>
        )}
        {picked && (
          <div className="card" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} style={{ position: 'absolute', left: 'var(--s-3)', top: 'var(--s-3)', padding: 'var(--s-4)', width: 300, boxShadow: 'var(--shadow-pop)', cursor: 'default' }}>
            <div style={{ fontWeight: 500 }}>{buildingName(picked.building)}</div>
            <div className="muted" style={{ fontSize: 'var(--fs-caption)' }}>{factoryOf(picked.id)}</div>
            <hr className="hr" style={{ margin: 'var(--s-2) 0' }} />
            <div style={{ fontSize: 'var(--fs-caption)', gap: 6 }} className="stack">
              <span>{picked.recipe ? recipeName(picked.recipe) : 'Kein Rezept'}</span>
              <span className="num">Takt {fmt(picked.clock * 100, 2)} % · Auslastung {picked.productivity !== undefined ? fmtPct(picked.productivity) : '–'}</span>
              {picked.sloops > 0 && <span>{picked.sloops} Somersloops</span>}
              {picked.shards > 0 && <span>{picked.shards} Power Shards</span>}
              <span className={`badge ${picked.status === 'running' ? 'ok' : picked.status === 'missingInput' ? 'warn' : 'neutral'}`} style={{ alignSelf: 'flex-start' }}>
                {{ running: 'läuft', missingInput: 'Input fehlt', outputFull: 'Ausgang voll', paused: 'pausiert', noRecipe: 'kein Rezept', noPower: 'kein Strom', unknown: 'unbekannt' }[picked.status]}
              </span>
              {picked.missing && picked.missing.length > 0 && (
                <span className="row wrap" style={{ gap: 6 }}>Es fehlt: {picked.missing.map((i) => <span key={i} className="row" style={{ gap: 4 }}><ItemIcon id={i} size="s" />{itemName(i)}</span>)}</span>
              )}
              {<span className="muted">x {fmt(picked.pos.x, 0)} · y {fmt(picked.pos.y, 0)} · Höhe {fmt(picked.pos.z, 0)} m</span>}
            </div>
            <button className="btn small ghost" style={{ marginTop: 'var(--s-2)' }} onClick={() => setPicked(null)}>Schließen</button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Maßstab unten links: runde Meterzahl, die etwa 100–200 Pixel breit ist */
function ScaleBar({ k }: { k: number }) {
  const pxPerM = k * 10;
  const steps = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000];
  const m = steps.find((s) => s * pxPerM >= 89) ?? 5000;
  return (
    <div className="map-legend" style={{ gap: 'var(--s-2)' }}>
      <span style={{ display: 'inline-block', width: m * pxPerM, height: 4, background: 'var(--text)', borderRadius: 2 }} />
      <span className="num">{m >= 1000 ? `${m / 1000} km` : `${m} m`}</span>
    </div>
  );
}
