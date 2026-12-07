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
import { GD, buildingName, iconOf, itemName, recipeName } from '../calc/gamedata';
import { PURITY_FACTOR } from '../data/resources';
import { ItemIcon } from '../components/ui';
import { api } from '../lib/api';
import { buildFactories } from '../lib/factories';
import { fmt, fmtPct } from '../lib/format';
import { useFactoryOverrides, useLatestSnapshot } from '../lib/hooks';
import { Empty, Freshness, Notice } from '../components/ui';
import { EMPTY_OVERRIDES } from '../shared/factories';
import { MAP_IMAGE_BOUNDS, lineOffset, shapeStride, type MapData, type MapLayer } from '../shared/map';
import type { Extractor, Machine } from '../shared/snapshot';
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
        <MapCanvas map={map} machines={snapshot.machines} extractors={snapshot.extractors} factories={factories} layers={layers} />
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
/** Zustand eines Extraktors: Farbe und Kurztext (Auslastung der letzten Minuten) */
const EX_COLOR: Record<string, string> = { running: '#2f9e44', outputFull: '#868e96', paused: '#868e96', noPower: '#d6336c', unknown: '#adb5bd' };
function exState(e: Extractor): string {
  if (e.status === 'running') return `läuft ${fmt((e.productivity ?? 0) * 100, 0)} %`;
  if (e.status === 'outputFull') return 'steht, Ausgang voll';
  return { paused: 'pausiert', noPower: 'kein Strom', unknown: 'noch keine Messung' }[e.status as string] ?? e.status;
}

/** Probleme je Fabrik: Anzahl je Zustand und die häufigsten fehlenden Zutaten */
function problemsByFactory(factories: Factory[]) {
  return factories.map((f) => {
    const bad: { status: Machine['status']; missing?: string[] }[] = [...f.machines, ...f.extractors.filter((e) => e.status === 'noPower' || e.status === 'paused')].filter((m) => PROBLEM_COLOR[m.status]);
    const missing = new Map<string, number>();
    for (const m of bad) for (const i of m.missing ?? []) missing.set(i, (missing.get(i) ?? 0) + 1);
    const counts = new Map<string, number>();
    for (const m of bad) counts.set(m.status, (counts.get(m.status) ?? 0) + 1);
    return { f, bad, counts: [...counts], missing: [...missing].sort((a, b) => b[1] - a[1]).slice(0, 4) };
  }).filter((x) => x.bad.length > 0).sort((a, b) => b.bad.length - a.bad.length);
}

type Purity = 'impure' | 'normal' | 'pure';
interface MapNode {
  item: string; purity: Purity; x: number; y: number; occupied?: boolean; kind: 0 | 1 | 2;
  /** Gebäude auf der Node (Klasse) und sein Takt (1 = 100 %), falls bekannt */
  usedBy?: string; clock?: number;
}
/** Kurzname des Gebäudes auf einer Node für die Karte */
const userShort = (cls: string) => ({
  Build_MinerMk1_C: 'Mk.1', Build_MinerMk2_C: 'Mk.2', Build_MinerMk3_C: 'Mk.3', Build_OilPump_C: 'Ölpumpe',
  Build_FrackingExtractor_C: 'Brunnen', Build_GeneratorGeoThermal_C: 'Geothermie',
} as Record<string, string>)[cls] ?? buildingName(cls);
const PURITIES: Purity[] = ['impure', 'normal', 'pure'];
const PURITY_LABEL: Record<Purity, string> = { impure: 'Unrein', normal: 'Normal', pure: 'Rein' };
const PURITY_COLOR: Record<Purity, string> = { impure: '#e03131', normal: '#f59f00', pure: '#2f9e44' };
const GEYSER = 'Desc_Geyser_C';
const nodeName = (item: string) => (item === GEYSER ? 'Geysir' : itemName(item));
/**
 * Filterschlüssel: Brunnen-Satelliten getrennt von normalen Nodes. Wasser gibt es bei Nodes nur als
 * Brunnen (Druckerzeuger); Wasserextraktoren pumpen aus jedem Gewässer und brauchen keine Node.
 */
const nodeKey = (n: MapNode) => (n.kind === 1 ? `${n.item}#well` : n.item);
const keyItem = (key: string) => key.split('#')[0];
const keyName = (key: string) => (key.endsWith('#well') ? `${nodeName(keyItem(key))} (Brunnen)` : nodeName(key));
const nodeIcon = (item: string) => (item === GEYSER ? '/icons/Desc_GeneratorGeoThermal_C.webp' : iconOf(item));

/** Ressourcen-Nodes aus der SCIM-Liste in Spielkoordinaten (dm), solange der Sync noch keine Node-Daten hat */
const STATIC_NODES: MapNode[] = (nodeData as unknown as { nodes: [string, string, number, number][] }).nodes.map(([item, purity, lng, lat]) => ({
  item: item === 'geyser' ? GEYSER : item, purity: purity as Purity, x: ((lng - 71.41522) * 5859.37) / 10, y: (-(lat + 80) * 5859.37) / 10,
  kind: item === 'geyser' ? 2 : 0,
}));

function nodesOf(map: MapData): MapNode[] {
  if (!map.nodes) return STATIC_NODES;
  const { items, list, users = [], stride = 6 } = map.nodes;
  const out: MapNode[] = [];
  for (let i = 0; i < list.length; i += stride) {
    const occ = list[i + 4];
    out.push({
      item: items[list[i]], purity: PURITIES[list[i + 1]] ?? 'normal', x: list[i + 2], y: list[i + 3], occupied: occ > 0, kind: list[i + 5] as 0 | 1 | 2,
      usedBy: stride >= 7 && occ > 0 ? users[occ - 1] : undefined, clock: stride >= 7 && occ > 0 ? list[i + 6] / 100 : undefined,
    });
  }
  return out;
}

/** Was eine Node liefert: je passendem Extraktor bei 100 % und 250 % */
function nodeYield(n: MapNode): { label: string; at100: string; at250: string }[] {
  if (n.item === GEYSER) {
    const mw = { impure: 100, normal: 200, pure: 400 }[n.purity];
    return [{ label: 'Geothermiekraftwerk (Mittelwert)', at100: `${mw} MW`, at250: '–' }];
  }
  const f = PURITY_FACTOR[n.purity];
  const fluid = GD.items[n.item]?.form !== 'solid';
  const unit = fluid ? ' m³/min' : '/min';
  return Object.values(GD.buildings)
    .filter((b) => b.extractPerMin && (n.kind === 1 ? b.kind === 'well' : b.kind === 'extractor')
      && (b.allowedResources?.includes(n.item) || (b.allowedResources?.length === 0 && !fluid)))
    .sort((a, b) => (a.extractPerMin ?? 0) - (b.extractPerMin ?? 0))
    .map((b) => ({ label: buildingName(b.id), at100: `${fmt(b.extractPerMin! * f, 0)}${unit}`, at250: `${fmt(b.extractPerMin! * f * 2.5, 0)}${unit}` }));
}

/** Belegte Nodes: normal zeigen, nur schwach zeigen, ausblenden oder nur diese zeigen */
interface NodeFilter { items: Set<string> | null; purity: Set<Purity>; occ: 'all' | 'dim' | 'free' | 'used' }
const nodePasses = (n: MapNode, f: NodeFilter) =>
  (!f.items || f.items.has(nodeKey(n))) && f.purity.has(n.purity)
  && (f.occ === 'all' || f.occ === 'dim' || n.occupied === undefined || (f.occ === 'free' ? !n.occupied : n.occupied));

/** Was das Gebäude auf einer belegten Node gerade fördert (bei vollem Betrieb) */
function nodeUse(n: MapNode): string | null {
  if (!n.usedBy) return null;
  const b = GD.buildings[n.usedBy];
  const clock = n.clock ?? 1;
  const name = buildingName(n.usedBy);
  if (!b?.extractPerMin) return `${name} bei ${fmt(clock * 100, 0)} %`;
  const fluid = GD.items[n.item]?.form !== 'solid';
  return `${name} bei ${fmt(clock * 100, 0)} % · ${fmt(b.extractPerMin * PURITY_FACTOR[n.purity] * clock, 0)}${fluid ? ' m³/min' : '/min'}`;
}

function MapCanvas({ map, machines, extractors, factories, layers }: { map: MapData; machines: Machine[]; extractors: Extractor[]; factories: Factory[]; layers: Record<string, boolean> }) {
  const factoryOf = (id: string) => factories.find((f) => f.machines.some((m) => m.id === id) || f.extractors.some((e) => e.id === id))?.name ?? '';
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
  const visible = (m: { pos: { z: number } }) => maxZ === null || m.pos.z <= maxZ + 2;
  const problems = useMemo(() => problemsByFactory(factories), [factories]);
  const nodes = useMemo(() => nodesOf(map), [map]);
  const [nodeFilter, setNodeFilter] = useState<NodeFilter>({ items: null, purity: new Set(PURITIES), occ: 'all' });
  const shownNodes = useMemo(() => (layers.nodes ? nodes.filter((n) => nodePasses(n, nodeFilter)) : []), [nodes, nodeFilter, layers.nodes]);
  const [pickedNode, setPickedNode] = useState<MapNode | null>(null);
  const [pickedEx, setPickedEx] = useState<Extractor | null>(null);
  /** Extraktor auf einer Node: der nächste im Umkreis von 12 m (Position aus dem Spielstand) */
  const exOfNode = useMemo(() => {
    const m = new Map<MapNode, Extractor>();
    if (!extractors.length) return m;
    for (const n of nodes) {
      if (!n.occupied) continue;
      let best: Extractor | undefined; let bd = 120 * 120;
      for (const e of extractors) {
        const d = (e.pos.x * 10 - n.x) ** 2 + (e.pos.y * 10 - n.y) ** 2;
        if (d < bd) { bd = d; best = e; }
      }
      if (best) m.set(n, best);
    }
    return m;
  }, [nodes, extractors]);
  const icons = useRef(new Map<string, HTMLImageElement | null>());
  const iconImg = (item: string) => {
    if (!icons.current.has(item)) {
      icons.current.set(item, null);
      const src = nodeIcon(item);
      if (src) { const im = new Image(); im.onload = () => { icons.current.set(item, im); setTick((t) => t + 1); }; im.src = src; }
    }
    return icons.current.get(item) ?? null;
  };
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
      // Symbol mit Ring in der Farbe der Reinheit, Größe fest in Bildschirmpixeln; belegte Nodes blasser
      const faint = nodeFilter.occ === 'dim';
      for (const n of shownNodes) {
        const r = (n.kind === 1 ? 9 : 13) * px;
        const dimmed = faint && n.occupied;
        ctx.globalAlpha = dimmed ? 0.18 : n.occupied ? 0.6 : 1;
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 3 * px;
        ctx.strokeStyle = dimmed ? '#868e96' : PURITY_COLOR[n.purity];
        ctx.stroke();
        const im = iconImg(n.item);
        if (im) ctx.drawImage(im, n.x - r * 0.72, n.y - r * 0.72, r * 1.44, r * 1.44);
        if (n.occupied && !dimmed) {
          // Punkt zeigt den Zustand des Extraktors: grün läuft, grau steht, pink kein Strom
          const ex = exOfNode.get(n);
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.arc(n.x + r * 0.75, n.y + r * 0.75, 5 * px, 0, Math.PI * 2);
          ctx.fillStyle = ex ? EX_COLOR[ex.status] ?? '#212529' : '#212529';
          ctx.fill();
          ctx.lineWidth = 1.5 * px;
          ctx.strokeStyle = '#ffffff';
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      // Nah dran: Kurzname des Gebäudes neben belegten Nodes
      if (view.k >= 0.2) {
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.font = '500 11px "Geist Variable", system-ui, sans-serif';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        for (const n of shownNodes) {
          if (!n.usedBy || (faint && n.occupied)) continue;
          const sx = n.x * view.k + view.x + 17;
          const sy = n.y * view.k + view.y;
          if (sx < 0 || sx > size.w || sy < 0 || sy > size.h) continue;
          const ex = exOfNode.get(n);
          const state = ex ? (ex.status === 'running' ? `${fmt((ex.productivity ?? 0) * 100, 0)} % ausgelastet` : exState(ex)) : '';
          const text = `${userShort(n.usedBy)}${n.clock && Math.abs(n.clock - 1) > 0.005 ? ` · ${fmt(n.clock * 100, 0)} %` : ''}${state ? ` · ${state}` : ''}`;
          const w = ctx.measureText(text).width + 12;
          ctx.fillStyle = 'rgba(33,37,41,0.85)';
          ctx.beginPath();
          ctx.roundRect(sx, sy - 9, w, 18, 9);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.fillText(text, sx + 6, sy);
        }
        ctx.restore();
      }
      if (pickedNode) {
        ctx.strokeStyle = css('--accent-edge');
        ctx.lineWidth = 3 * px;
        ctx.beginPath();
        ctx.arc(pickedNode.x, pickedNode.y, 20 * px, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (layers.status) {
      const colors: Record<string, string> = { running: css('--accent-edge'), missingInput: css('--warn-ink'), outputFull: css('--line-strong'), unknown: css('--line-strong') };
      const r = Math.max(12, 3 * px);
      for (const m of [...machines, ...extractors]) {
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
      for (const m of [...machines, ...extractors.filter((e) => e.status === 'noPower' || e.status === 'paused')]) {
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
  }, [built, view, size, layers, machines, extractors, factories, picked, bg, theme, tick, maxZ, shownNodes, pickedNode, exOfNode]);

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
    let bestNode: MapNode | null = null;
    let bn = (16 / view.k) ** 2;
    for (const n of shownNodes) {
      const d = (n.x - wx) ** 2 + (n.y - wy) ** 2;
      if (d < bn) { bn = d; bestNode = n; }
    }
    let bestEx: Extractor | null = null;
    let be = (18 / view.k) ** 2;
    for (const e of extractors) {
      if (maxZ !== null && e.pos.z > maxZ + 2) continue;
      const d = (e.pos.x * 10 - wx) ** 2 + (e.pos.y * 10 - wy) ** 2;
      if (d < be) { be = d; bestEx = e; }
    }
    setPicked(null); setPickedNode(null); setPickedEx(null);
    // Das Nächste gewinnt; eine Node zeigt ihren Extraktor gleich mit
    const cands: [number, () => void][] = [];
    if (best) cands.push([bd, () => setPicked(best)]);
    if (bestNode) cands.push([bn, () => setPickedNode(bestNode)]);
    if (bestEx) cands.push([be, () => setPickedEx(bestEx)]);
    cands.sort((a, b) => a[0] - b[0])[0]?.[1]();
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
        {pickedNode && (
          <div className="card" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} style={{ position: 'absolute', left: 'var(--s-3)', top: 'var(--s-3)', padding: 'var(--s-4)', width: 320, boxShadow: 'var(--shadow-pop)', cursor: 'default', zIndex: 3 }}>
            <div className="row" style={{ gap: 'var(--s-2)' }}>
              {pickedNode.item === GEYSER ? <span className="item-icon s"><img src={nodeIcon(GEYSER)!} alt="" /></span> : <ItemIcon id={pickedNode.item} size="s" />}
              <strong style={{ fontWeight: 500 }}>{keyName(nodeKey(pickedNode))}</strong>
              <span className="problem-chip" style={{ background: PURITY_COLOR[pickedNode.purity] }}>{PURITY_LABEL[pickedNode.purity]}</span>
            </div>
            <div className="muted" style={{ fontSize: 'var(--fs-caption)', marginTop: 4 }}>
              {pickedNode.kind === 1 ? 'Brunnen-Satellit (Druckerzeuger nötig)' : pickedNode.kind === 2 ? 'Geysir' : 'Rohstoff-Node'}
              {pickedNode.occupied !== undefined && <> · {pickedNode.occupied ? 'belegt' : 'frei'}</>}
            </div>
            {pickedNode.usedBy && <div style={{ fontSize: 'var(--fs-caption)', marginTop: 4 }}>Belegt von <strong style={{ fontWeight: 500 }}>{nodeUse(pickedNode)}</strong></div>}
            {exOfNode.get(pickedNode) && <ExStatus e={exOfNode.get(pickedNode)!} />}
            <hr className="hr" style={{ margin: 'var(--s-2) 0' }} />
            <table className="table" style={{ fontSize: 'var(--fs-caption)' }}>
              <thead><tr><th>Gebäude</th><th className="r">100 %</th><th className="r">250 %</th></tr></thead>
              <tbody>{nodeYield(pickedNode).map((y) => <tr key={y.label}><td>{y.label}</td><td className="r num nowrap">{y.at100}</td><td className="r num nowrap">{y.at250}</td></tr>)}</tbody>
            </table>
            <button className="btn small ghost" style={{ marginTop: 'var(--s-2)' }} onClick={() => setPickedNode(null)}>Schließen</button>
          </div>
        )}
        {pickedEx && (
          <div className="card" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} style={{ position: 'absolute', left: 'var(--s-3)', top: 'var(--s-3)', padding: 'var(--s-4)', width: 300, boxShadow: 'var(--shadow-pop)', cursor: 'default', zIndex: 3 }}>
            <div style={{ fontWeight: 500 }}>{buildingName(pickedEx.building)}</div>
            <div className="muted" style={{ fontSize: 'var(--fs-caption)' }}>{factoryOf(pickedEx.id)}</div>
            <hr className="hr" style={{ margin: 'var(--s-2) 0' }} />
            <div className="stack" style={{ fontSize: 'var(--fs-caption)', gap: 6 }}>
              {pickedEx.item && <span className="row" style={{ gap: 6 }}><ItemIcon id={pickedEx.item} size="s" />{itemName(pickedEx.item)}{pickedEx.building !== 'Build_WaterPump_C' && <> · {PURITY_LABEL[pickedEx.purity as Purity]}</>}</span>}
              <span className="num">Takt {fmt(pickedEx.clock * 100, 0)} %</span>
              <ExStatus e={pickedEx} />
            </div>
            <button className="btn small ghost" style={{ marginTop: 'var(--s-2)' }} onClick={() => setPickedEx(null)}>Schließen</button>
          </div>
        )}
        {layers.nodes && <NodeFilterPanel nodes={nodes} shown={shownNodes.length} filter={nodeFilter} onChange={setNodeFilter} hasOccupancy={!!map.nodes} />}
        {layers.problems && !picked && !pickedNode && !pickedEx && problems.length > 0 && (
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

/** Filter für Ressourcen-Nodes: Rohstoff, Reinheit, frei oder belegt */
function NodeFilterPanel({ nodes, shown, filter, onChange, hasOccupancy }: {
  nodes: MapNode[]; shown: number; filter: NodeFilter; onChange: (f: NodeFilter) => void; hasOccupancy: boolean;
}) {
  const counts = useMemo(() => {
    const m = new Map<string, { all: number; free: number }>();
    for (const n of nodes) {
      const k = nodeKey(n);
      const c = m.get(k) ?? { all: 0, free: 0 };
      c.all++; if (!n.occupied) c.free++;
      m.set(k, c);
    }
    return [...m].sort((a, b) => keyName(a[0]).localeCompare(keyName(b[0]), 'de'));
  }, [nodes]);
  const allItems = counts.map(([i]) => i);
  const isOn = (item: string) => !filter.items || filter.items.has(item);
  const toggleItem = (item: string) => {
    const cur = new Set(filter.items ?? allItems);
    if (cur.has(item)) cur.delete(item); else cur.add(item);
    onChange({ ...filter, items: cur.size === allItems.length ? null : cur });
  };
  const only = (item: string) => onChange({ ...filter, items: new Set([item]) });
  const togglePurity = (p: Purity) => {
    const cur = new Set(filter.purity);
    if (cur.has(p)) cur.delete(p); else cur.add(p);
    onChange({ ...filter, purity: cur });
  };
  return (
    <div className="card node-panel" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
      <div className="row between">
        <strong style={{ fontWeight: 500 }}>Ressourcen-Nodes</strong>
        <span className="muted num" style={{ fontSize: 'var(--fs-caption)' }}>{shown} von {nodes.length}</span>
      </div>
      <div className="row wrap" style={{ gap: 6 }}>
        {PURITIES.map((p) => (
          <button key={p} type="button" className={`node-chip ${filter.purity.has(p) ? 'on' : ''}`} aria-pressed={filter.purity.has(p)} onClick={() => togglePurity(p)}>
            <span className="purity-dot" style={{ background: PURITY_COLOR[p] }} />{PURITY_LABEL[p]}
          </button>
        ))}
      </div>
      {hasOccupancy && (
        <div className="row between" style={{ fontSize: 'var(--fs-caption)' }}>
          <span className="muted">Belegte</span>
          <div className="segment small" role="radiogroup" aria-label="Belegte Nodes">
            {([['all', 'Zeigen', 'Belegte Nodes normal zeigen'], ['dim', 'Blass', 'Belegte Nodes nur ganz schwach zeigen'], ['free', 'Aus', 'Belegte Nodes ausblenden, nur freie zeigen'], ['used', 'Nur diese', 'Nur belegte Nodes zeigen']] as const).map(([k, l, t]) => (
              <button key={k} type="button" role="radio" aria-checked={filter.occ === k} title={t} className={filter.occ === k ? 'on' : ''} onClick={() => onChange({ ...filter, occ: k })}>{l}</button>
            ))}
          </div>
        </div>
      )}
      <div className="row between" style={{ fontSize: 'var(--fs-caption)' }}>
        <span className="muted">Rohstoff (Doppelklick: nur dieser)</span>
        <span className="row" style={{ gap: 8 }}>
          <button type="button" className="link-btn" onClick={() => onChange({ ...filter, items: null })}>Alle</button>
          <button type="button" className="link-btn" onClick={() => onChange({ ...filter, items: new Set() })}>Keine</button>
        </span>
      </div>
      <div className="node-items">
        {counts.map(([item, c]) => (
          <button key={item} type="button" className={`node-chip ${isOn(item) ? 'on' : ''}`} aria-pressed={isOn(item)}
            onClick={() => toggleItem(item)} onDoubleClick={() => only(item)} title={`${keyName(item)}: ${c.all} Nodes${hasOccupancy ? `, ${c.free} frei` : ''}`}>
            {item === GEYSER ? <span className="item-icon s"><img src={nodeIcon(GEYSER)!} alt="" /></span> : <ItemIcon id={keyItem(item)} size="s" />}
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{keyName(item)}</span>
            <span className="num muted" style={{ marginLeft: 'auto' }}>{hasOccupancy ? `${c.free}/${c.all}` : c.all}</span>
          </button>
        ))}
      </div>
      <span className="muted" style={{ fontSize: 'var(--fs-caption)' }}>Wasserextraktoren brauchen keine Node, sie pumpen aus jedem Gewässer. „Wasser (Brunnen)“ sind Brunnen-Satelliten für den Druckerzeuger.</span>
      {hasOccupancy && <span className="muted" style={{ fontSize: 'var(--fs-caption)' }}>Zahlen: frei / gesamt. Belegte Nodes haben einen Punkt; nah herangezoomt steht daneben, welches Gebäude dort steht. Klick zeigt Details.</span>}
    </div>
  );
}

/** Zustand eines Extraktors mit Auslastung als Balken */
function ExStatus({ e }: { e: Extractor }) {
  const pct = Math.max(0, Math.min(1, e.productivity ?? 0));
  const b = GD.buildings[e.building];
  const fluid = e.item ? GD.items[e.item]?.form !== 'solid' : false;
  const rate = b?.extractPerMin && e.item ? b.extractPerMin * PURITY_FACTOR[e.purity as Purity] * e.clock : 0;
  return (
    <div style={{ fontSize: 'var(--fs-caption)', marginTop: 6 }}>
      <div className="row between">
        <span className="row" style={{ gap: 6 }}><span className="purity-dot" style={{ background: EX_COLOR[e.status] ?? '#212529', marginLeft: 0 }} />{exState(e)}</span>
        {rate > 0 && <span className="num muted">{fmt(rate * pct, 0)} von {fmt(rate, 0)}{fluid ? ' m³/min' : '/min'}</span>}
      </div>
      <div className="progress-mini" style={{ marginTop: 4 }}><i style={{ width: `${pct * 100}%`, background: EX_COLOR[e.status] }} /></div>
    </div>
  );
}
