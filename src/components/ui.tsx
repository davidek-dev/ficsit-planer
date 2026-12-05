/**
 * Kleine, wiederverwendbare Bausteine der Oberfläche.
 */
import { useState, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { GD, itemName } from '../calc/gamedata';
import { fmt, fmtSigned, timeAgo } from '../lib/format';
import { useNow } from '../lib/hooks';
import type { Snapshot } from '../shared/snapshot';

export function ItemIcon({ id, size = 'm' }: { id: string; size?: 's' | 'm' | 'l' }) {
  const src = GD.items[id]?.icon ?? GD.buildings[id]?.icon ?? null;
  const [broken, setBroken] = useState(false);
  const name = itemName(id);
  const abbr = name.split(/[\s-]+/).map((w) => w[0]).join('').slice(0, 3).toUpperCase();
  return (
    <span className={`item-icon ${size === 'm' ? '' : size}`} title={name}>
      {src && !broken ? <img src={src} alt="" loading="lazy" onError={() => setBroken(true)} /> : <span className="abbr">{abbr}</span>}
    </span>
  );
}

export function ItemCell({ id, sub }: { id: string; sub?: ReactNode }) {
  return (
    <span className="item-cell">
      <ItemIcon id={id} />
      <span style={{ minWidth: 0 }}>
        <span style={{ display: 'block' }}>{itemName(id)}</span>
        {sub && <span className="muted" style={{ fontSize: 'var(--fs-caption)' }}>{sub}</span>}
      </span>
    </span>
  );
}

export function Delta({ value, digits = 1 }: { value: number; digits?: number }) {
  const cls = Math.abs(value) < 0.05 ? 'zero' : value > 0 ? 'pos' : 'neg';
  return <span className={`delta ${cls}`}>{cls === 'zero' ? '±0' : fmtSigned(value, digits)}</span>;
}

export function Notice({ kind = 'info', children }: { kind?: 'info' | 'ok' | 'warn' | 'bad'; children: ReactNode }) {
  const Icon = kind === 'ok' ? CheckCircle2 : kind === 'info' ? Info : AlertCircle;
  return (
    <div className={`notice ${kind === 'info' ? '' : kind}`} role={kind === 'bad' ? 'alert' : undefined}>
      <Icon aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

/** "Stand: vor 12 Min., hochgeladen von Waldemar" – überall sichtbar */
export function Freshness({ snapshot }: { snapshot: Snapshot | null | undefined }) {
  const now = useNow();
  if (!snapshot) {
    return <span className="freshness none"><i />Noch kein Spielstand synchronisiert</span>;
  }
  const ageMin = (now - new Date(snapshot.createdAt).getTime()) / 60000;
  return (
    <span className={`freshness ${ageMin > 180 ? 'stale' : ''}`} title={`Spielstand gespeichert: ${snapshot.save.savedAt ?? 'unbekannt'}`}>
      <i />
      Stand: {timeAgo(snapshot.createdAt, now)}, hochgeladen von {snapshot.uploadedBy}
    </span>
  );
}

export function Rate({ value, item, digits = 1 }: { value: number; item?: string; digits?: number }) {
  const fluid = item ? GD.items[item]?.form !== 'solid' : false;
  return <span className="num nowrap">{fmt(value, digits)}<span className="muted" style={{ fontSize: '0.8em' }}> {fluid ? 'm³/min' : '/min'}</span></span>;
}

export function Capsules({ value, count = 8 }: { value: number; count?: number }) {
  const filled = Math.round(Math.max(0, Math.min(1, value)) * count);
  return (
    <span className="capsules" aria-label={`${Math.round(value * 100)} Prozent`}>
      {Array.from({ length: count }, (_, i) => <span key={i} className={`capsule ${i < filled ? '' : 'empty'}`} />)}
    </span>
  );
}

export function Switch({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="switch">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

export function Segment<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="segment" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
