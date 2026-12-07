import { NavLink, Outlet } from 'react-router';
import { BookOpen, Calculator, Factory, FlaskConical, KanbanSquare, LayoutGrid, Map as MapIcon, Moon, RefreshCw, Settings, Sigma, Sun, SunMoon } from 'lucide-react';
import { updateSettings, useSettings, type ThemePref } from '../lib/settings';

const NAV = [
  { to: '/', label: 'Übersicht', icon: LayoutGrid, end: true },
  { to: '/karte', label: 'Karte', icon: MapIcon },
  { to: '/fabriken', label: 'Fabriken', icon: Factory },
  { to: '/planer', label: 'Planer', icon: Calculator },
  { to: '/aufgaben', label: 'Aufgaben', icon: KanbanSquare },
  { to: '/rezepte', label: 'Rezeptbuch', icon: FlaskConical },
  { to: '/rechner', label: 'Rechner', icon: Sigma },
  { to: '/sync', label: 'Spielstand synchronisieren', icon: RefreshCw },
  { to: '/anleitung', label: 'Anleitung für den Host', icon: BookOpen },
];

const NEXT_THEME: Record<ThemePref, ThemePref> = { system: 'light', light: 'dark', dark: 'system' };
const THEME_LABEL: Record<ThemePref, string> = { system: 'Farbschema: wie System', light: 'Farbschema: hell', dark: 'Farbschema: dunkel' };

export function Layout() {
  const { theme, lang } = useSettings();
  const ThemeIcon = theme === 'light' ? Sun : theme === 'dark' ? Moon : SunMoon;
  return (
    <div className="app">
      <nav className="rail" aria-label="Hauptnavigation">
        <div className="rail-logo" aria-hidden="true">F</div>
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className="tip" data-tip={label} aria-label={label}>
            <Icon size={20} strokeWidth={1.5} />
          </NavLink>
        ))}
        <div className="rail-spacer" />
        <button type="button" className="tip" data-tip={THEME_LABEL[theme]} aria-label={THEME_LABEL[theme]} onClick={() => updateSettings({ theme: NEXT_THEME[theme] })}>
          <ThemeIcon size={20} strokeWidth={1.5} />
        </button>
        <NavLink to="/einstellungen" className="tip" data-tip="Einstellungen" aria-label="Einstellungen">
          <Settings size={20} strokeWidth={1.5} />
        </NavLink>
      </nav>
      <main className="main">
        {/* key: bei Sprachwechsel neu aufbauen, damit alle Namen neu berechnet werden */}
        <Outlet key={lang} />
      </main>
    </div>
  );
}
