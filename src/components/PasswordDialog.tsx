/**
 * Einmalige Eingabe von Gruppenpasswort und Name auf diesem Gerät.
 * Wird angezeigt, bevor jemand zum ersten Mal schreibt (Sync, Plan speichern).
 */
import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { PLAYERS, getSettings, updateSettings } from '../lib/settings';
import { Notice } from './ui';

export function PasswordDialog({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const s = getSettings();
  const [password, setPassword] = useState(s.password);
  const [name, setName] = useState(s.userName);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!name.trim()) return setError('Wähle oder schreib deinen Namen, damit die anderen sehen, wer synchronisiert hat.');
    if (!password) return setError('Gib das Gruppenpasswort ein.');
    setBusy(true);
    setError('');
    const old = getSettings();
    updateSettings({ password, userName: name.trim() });
    try {
      await api.checkPassword();
      onDone();
    } catch (e) {
      updateSettings({ password: old.password });
      setError(e instanceof ApiError ? e.message : 'Das hat nicht geklappt. Versuche es noch einmal.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="pw-title" onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <form className="dialog" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div className="row">
          <span className="tile-icon"><KeyRound aria-hidden="true" /></span>
          <h2 id="pw-title">Einmal anmelden</h2>
        </div>
        <p className="muted" style={{ margin: 0 }}>Dieses Gerät merkt sich das. Lesen kann jeder, speichern nur mit Gruppenpasswort.</p>
        <div className="field">
          <span>Wer bist du?</span>
          <div className="pills">
            {PLAYERS.map((p) => (
              <button key={p} type="button" className={`pill ${name === p ? 'on' : ''}`} onClick={() => setName(p)}>{p}</button>
            ))}
          </div>
          {!PLAYERS.includes(name) && (
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="oder Name eingeben" aria-label="Name" />
          )}
        </div>
        <label className="field">
          <span>Gruppenpasswort</span>
          <input className="input" type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        {error && <Notice kind="bad">{error}</Notice>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn ghost" onClick={onCancel}>Abbrechen</button>
          <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Prüfe …' : 'Speichern'}</button>
        </div>
      </form>
    </div>
  );
}
