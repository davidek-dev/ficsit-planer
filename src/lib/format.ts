/** Zahlen und Zeiten im deutschen Format */
const nf = new Map<number, Intl.NumberFormat>();
export function fmt(v: number, digits = 1): string {
  if (!Number.isFinite(v)) return '–';
  let f = nf.get(digits);
  if (!f) {
    f = new Intl.NumberFormat('de-DE', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
    nf.set(digits, f);
  }
  const out = f.format(Math.abs(v) < 10 ** -digits / 2 ? 0 : v);
  return out === '-0' ? '0' : out;
}
/** Mit Vorzeichen, z. B. +12,5 oder −3 */
export const fmtSigned = (v: number, digits = 1) => (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v), digits);
export const fmtPct = (v: number, digits = 0) => `${fmt(v * 100, digits)} %`;
export const fmtMW = (v: number) => (Math.abs(v) >= 10000 ? `${fmt(v / 1000, 1)} GW` : `${fmt(v, 0)} MW`);

export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'unbekannt';
  const diff = Math.max(0, now - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'gerade eben';
  if (diff < 3600) return `vor ${Math.round(diff / 60)} Min.`;
  if (diff < 86400) return `vor ${Math.round(diff / 3600)} Std.`;
  const d = Math.round(diff / 86400);
  return d === 1 ? 'vor 1 Tag' : `vor ${d} Tagen`;
}

/** Dauer in Minuten (Spielzeit) als "18 h 40 min" */
export function duration(minutes: number): string {
  if (!Number.isFinite(minutes)) return '–';
  if (minutes < 1) return '< 1 min';
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h === 0) return `${m} min`;
  if (h >= 100) return `${fmt(h, 0)} h`;
  return `${h} h ${m.toString().padStart(2, '0')} min`;
}

export const dateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '–';
