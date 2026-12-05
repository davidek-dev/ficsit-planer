/**
 * Anleitung für den Host: höchstens 5 Schritte, große Schrift, keine Fachbegriffe.
 * Bilder kommen nach public/anleitung/schritt-1.png ... schritt-5.png (siehe README).
 */
import { useState } from 'react';
import { Link } from 'react-router';
import { BookOpen, ImageOff } from 'lucide-react';

const STEPS = [
  { title: 'Spiel speichern', text: 'Drücke im Spiel Esc und klicke auf „Speichern“. Das Spiel speichert auch alle paar Minuten von selbst.' },
  { title: 'Diese Seite öffnen', text: 'Öffne im Chrome die Seite „Spielstand synchronisieren“ (das Symbol mit den zwei Pfeilen links).' },
  { title: 'Großen Knopf drücken', text: 'Klicke auf „Jetzt synchronisieren“. Es öffnet sich ein Fenster mit deinen Spielständen.' },
  { title: 'Alles markieren und öffnen', text: 'Drücke Strg und A gleichzeitig und klicke auf „Öffnen“. Die App nimmt den neuesten Spielstand.' },
  { title: 'Fertig', text: 'Nach ein paar Sekunden steht da „Fertig“. Jetzt sehen alle den neuen Stand.' },
];

function Shot({ n }: { n: number }) {
  const [missing, setMissing] = useState(false);
  return missing ? (
    <div style={{ aspectRatio: '16 / 9', borderRadius: 'var(--r-l)', border: '2px dashed var(--line-strong)', display: 'grid', placeItems: 'center', color: 'var(--text-muted)' }}>
      <span className="row"><ImageOff aria-hidden="true" />Bild für Schritt {n} folgt</span>
    </div>
  ) : (
    <img src={`/anleitung/schritt-${n}.png`} alt={`Bildschirmfoto zu Schritt ${n}`} onError={() => setMissing(true)} style={{ width: '100%', borderRadius: 'var(--r-l)', border: '1px solid var(--line)' }} />
  );
}

export function HostGuide() {
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="title">Anleitung <span className="chip-inline lime" aria-hidden="true"><BookOpen /></span><br />für den Host</h1>
          <p className="subtitle">Beim ersten Mal fragt die Seite nach deinem Namen und dem Gruppenpasswort. Das musst du nur einmal eingeben.</p>
        </div>
        <Link to="/sync" className="btn primary">Zum Synchronisieren</Link>
      </header>
      <ol className="stack" style={{ listStyle: 'none', padding: 0, margin: 0, gap: 'var(--s-4)' }}>
        {STEPS.map((s, i) => (
          <li key={s.title} className="card grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 'var(--s-5)', alignItems: 'center' }}>
            <div className="row" style={{ alignItems: 'flex-start', gap: 'var(--s-4)' }}>
              <span className="dot dot-l" aria-hidden="true">{i + 1}</span>
              <div>
                <h2 style={{ margin: 0, fontSize: 'var(--fs-h2)', fontWeight: 300 }}>{s.title}</h2>
                <p style={{ margin: 'var(--s-3) 0 0', fontSize: 'var(--fs-h3)', fontWeight: 300, lineHeight: 1.4 }}>{s.text}</p>
              </div>
            </div>
            <Shot n={i + 1} />
          </li>
        ))}
      </ol>
    </div>
  );
}
