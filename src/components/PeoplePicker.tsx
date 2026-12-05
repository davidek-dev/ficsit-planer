/**
 * Personen zuweisen: ein Kürzel je Spieler, Klick schaltet um. Mehrere gleichzeitig möglich.
 */
import { PLAYERS } from '../lib/settings';

export function PeoplePicker({ value, onChange, size = 30, label = 'Wer baut das?' }: {
  value: string[]; onChange: (who: string[]) => void; size?: number; label?: string;
}) {
  return (
    <span className="people" role="group" aria-label={label} onClick={(e) => e.stopPropagation()}>
      {PLAYERS.map((p) => {
        const on = value.includes(p);
        return (
          <button key={p} type="button" className={`person ${on ? 'on' : ''}`} style={{ width: size, height: size }}
            aria-pressed={on} aria-label={p} title={on ? `${p} entfernen` : `${p} zuweisen`}
            onClick={(e) => { e.stopPropagation(); onChange(on ? value.filter((x) => x !== p) : [...value, p]); }}>
            {p.slice(0, 1)}
          </button>
        );
      })}
    </span>
  );
}
