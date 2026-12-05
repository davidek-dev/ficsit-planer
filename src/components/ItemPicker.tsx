/**
 * Suchfeld für Items (deutsch und englisch durchsuchbar, Tastatur-bedienbar).
 */
import { useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { GD, itemName } from '../calc/gamedata';
import { ItemIcon } from './ui';

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export function ItemPicker({ onPick, placeholder = 'Item suchen, z. B. Nukleare Pasta', exclude = [] }: {
  onPick: (item: string) => void; placeholder?: string; exclude?: string[];
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [hl, setHl] = useState(0);
  const ref = useRef<HTMLInputElement>(null);

  const producible = useMemo(() => {
    const out = new Set<string>();
    for (const r of Object.values(GD.recipes)) if (!r.plannerExcluded) for (const o of r.outputs) out.add(o.item);
    return [...out];
  }, []);
  const matches = useMemo(() => {
    const n = norm(q.trim());
    const list = producible.filter((id) => !exclude.includes(id));
    if (!n) return list.sort((a, b) => (GD.items[b]?.sink ?? 0) - (GD.items[a]?.sink ?? 0)).slice(0, 30);
    return list
      .filter((id) => norm(GD.items[id].name.de).includes(n) || norm(GD.items[id].name.en).includes(n))
      .sort((a, b) => norm(itemName(a)).indexOf(n) - norm(itemName(b)).indexOf(n))
      .slice(0, 30);
  }, [q, producible, exclude]);

  const pick = (id: string) => {
    onPick(id);
    setQ('');
    setOpen(false);
    ref.current?.blur();
  };

  return (
    <div className="search" style={{ position: 'relative' }}>
      <Search aria-hidden="true" />
      <input
        ref={ref} className="input" value={q} placeholder={placeholder} aria-label="Item suchen"
        onChange={(e) => { setQ(e.target.value); setOpen(true); setHl(0); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { setHl((h) => Math.min(h + 1, matches.length - 1)); e.preventDefault(); }
          if (e.key === 'ArrowUp') { setHl((h) => Math.max(h - 1, 0)); e.preventDefault(); }
          if (e.key === 'Enter' && matches[hl]) pick(matches[hl]);
          if (e.key === 'Escape') setOpen(false);
        }}
      />
      {open && matches.length > 0 && (
        <div className="popover" role="listbox">
          {matches.map((id, i) => (
            <button key={id} type="button" role="option" aria-selected={i === hl} className={i === hl ? 'hl' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(id)}>
              <ItemIcon id={id} size="s" />
              <span>{itemName(id)}</span>
              <span className="muted" style={{ marginLeft: 'auto', fontSize: 'var(--fs-caption)' }}>{GD.items[id].name.en !== itemName(id) ? GD.items[id].name.en : ''}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
