import { useState } from 'react';
import { Settings as Cog } from 'lucide-react';
import { GD } from '../calc/gamedata';
import { PasswordDialog } from '../components/PasswordDialog';
import { Segment } from '../components/ui';
import { updateSettings, useSettings, type ThemePref } from '../lib/settings';

export function SettingsPage() {
  const s = useSettings();
  const [login, setLogin] = useState(false);
  return (
    <div className="page">
      <header className="page-head">
        <h1 className="title">Einstellungen <span className="chip-inline" aria-hidden="true"><Cog /></span></h1>
      </header>
      <section className="card stack" style={{ maxWidth: 610 }}>
        <div className="row between">
          <div><div className="label">Angemeldet als</div><div style={{ fontSize: 'var(--fs-h3)', fontWeight: 300 }}>{s.userName || 'noch niemand'}</div></div>
          <button className="btn" onClick={() => setLogin(true)}>{s.password ? 'Name oder Passwort ändern' : 'Anmelden'}</button>
        </div>
        <hr className="hr" />
        <div className="row between">
          <div className="label">Farbschema</div>
          <Segment<ThemePref> label="Farbschema" value={s.theme} onChange={(theme) => updateSettings({ theme })}
            options={[{ value: 'system', label: 'Wie System' }, { value: 'light', label: 'Hell' }, { value: 'dark', label: 'Dunkel' }]} />
        </div>
        <hr className="hr" />
        <div className="row between">
          <div>
            <div className="label">Spielbegriffe</div>
            <div className="muted" style={{ fontSize: 'var(--fs-caption)' }}>Namen von Items, Rezepten und Gebäuden. Gilt nur auf diesem Gerät.</div>
          </div>
          <Segment<'de' | 'en'> label="Sprache der Spielbegriffe" value={s.lang} onChange={(lang) => updateSettings({ lang })}
            options={[{ value: 'de', label: 'Deutsch' }, { value: 'en', label: 'Englisch' }]} />
        </div>
        <hr className="hr" />
        <div className="row between">
          <div className="label">Spieldaten</div>
          <span className="muted">Satisfactory {GD.gameVersion} · Stand {GD.generatedAt}</span>
        </div>
        {s.password && <button className="btn ghost" style={{ alignSelf: 'flex-start' }} onClick={() => updateSettings({ password: '' })}>Passwort auf diesem Gerät vergessen</button>}
      </section>
      {login && <PasswordDialog onCancel={() => setLogin(false)} onDone={() => setLogin(false)} />}
    </div>
  );
}
