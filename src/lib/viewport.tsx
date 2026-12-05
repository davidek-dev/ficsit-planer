/**
 * Gemeinsame Helfer für Diagramm und Karten: Mausrad-Zoom ohne Seiten-Scroll und Großansicht.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Expand, Shrink } from 'lucide-react';

/**
 * Mausrad als echter (nicht passiver) Listener: Nur so lässt sich das Scrollen der Seite
 * verhindern. Reacts onWheel ist passiv, deshalb scrollte die Seite beim Rauszoomen mit.
 */
export function useWheelZoom(ref: RefObject<HTMLElement | null>, onWheel: (e: WheelEvent) => void, rebind?: unknown) {
  const cb = useRef(onWheel);
  useEffect(() => { cb.current = onWheel; });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const h = (e: WheelEvent) => { e.preventDefault(); cb.current(e); };
    el.addEventListener('wheel', h, { passive: false });
    return () => el.removeEventListener('wheel', h);
  }, [ref, rebind]);
}

/** Großansicht über die ganze Seite: Escape schließt, die Seite dahinter scrollt nicht */
export function useFullscreen() {
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!full) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setFull(false); };
    window.addEventListener('keydown', key);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = prev; };
  }, [full]);
  return [full, setFull] as const;
}

export function FullscreenButton({ full, onToggle }: { full: boolean; onToggle: () => void }) {
  const label = full ? 'Großansicht schließen (Esc)' : 'In Großansicht öffnen';
  return (
    <button className={`btn icon small ${full ? 'primary' : ''}`} onClick={onToggle} aria-label={label} title={label}>
      {full ? <Shrink /> : <Expand />}
    </button>
  );
}

/** Abgedunkelter Hintergrund hinter der Großansicht, Klick schließt */
export function FullscreenBackdrop({ full, onClose }: { full: boolean; onClose: () => void }) {
  return full ? <div className="fs-backdrop" onClick={onClose} aria-hidden="true" /> : null;
}
