import { useCallback, useEffect, useState } from 'react';
import { api, setUnauthorizedHandler } from './lib/api';
import { SettingsProvider, useSettings } from './lib/settings';
import { AvatarProvider } from './avatar/AvatarContext';
import { ConversationProvider } from './lib/ConversationContext';
import { Login } from './pages/Login';
import { Setup } from './pages/Setup';
import { Home } from './pages/Home';
import { History } from './pages/History';
import { MemoryPage } from './pages/MemoryPage';
import { Scenarios } from './pages/Scenarios';
import { SettingsPage } from './pages/Settings';
import { Icon } from './components/ui';

type Page = 'home' | 'history' | 'memory' | 'scenarios' | 'settings';

export default function App() {
  const [auth, setAuth] = useState<{ authenticated: boolean; configured: boolean } | null>(null);
  const check = useCallback(() => api.get<{ authenticated: boolean; configured: boolean }>('/api/auth/me').then(setAuth).catch(() => setAuth({ authenticated: false, configured: true })), []);
  useEffect(() => { check(); setUnauthorizedHandler(() => setAuth((a) => (a ? { ...a, authenticated: false } : a))); }, [check]);

  if (!auth) return <div className="h-full flex items-center justify-center text-white/40">…</div>;
  if (!auth.authenticated) return <Login configured={auth.configured} onDone={check} />;
  return (
    <SettingsProvider>
      <AvatarProvider>
        <ConversationProvider>
          <Shell onLogout={check} />
        </ConversationProvider>
      </AvatarProvider>
    </SettingsProvider>
  );
}

const NAV: [Page, string, string][] = [
  ['home', 'Accueil', 'home'], ['history', 'Historique', 'history'], ['memory', 'Mémoire', 'memory'], ['scenarios', 'Scénarios', 'scenario'], ['settings', 'Réglages', 'settings'],
];

function Shell({ onLogout }: { onLogout: () => void }) {
  const [page, setPage] = useState<Page>('home');
  const { settings, loaded } = useSettings();
  const lock = async () => { await api.post('/api/auth/logout').catch(() => {}); sessionStorage.clear(); onLogout(); };

  return (
    <div className="relative h-full w-full overflow-hidden">
      {page === 'home' && <Home onLock={lock} />}
      {page === 'history' && <History onOpen={() => setPage('home')} />}
      {page === 'memory' && <MemoryPage />}
      {page === 'scenarios' && <Scenarios onStart={() => setPage('home')} />}
      {page === 'settings' && <SettingsPage onWiped={onLogout} />}
      {loaded && !settings.profile.adultConfirmed && <Setup />}

      <nav className="fixed z-40 bottom-3 left-1/2 -translate-x-1/2 glass rounded-2xl px-1 sm:px-1.5 py-1.5 flex gap-0.5 sm:gap-1 sm:left-5 max-w-[calc(100vw-16px)] sm:translate-x-0" style={{ paddingBottom: 'max(6px, env(safe-area-inset-bottom))' }}>
        {NAV.map(([k, label, icon]) => (
          <button key={k} onClick={() => setPage(k)} className={`flex flex-col items-center gap-0.5 rounded-xl px-2 sm:px-3 py-1.5 text-[10px] sm:text-[11px] transition ${page === k ? 'bg-gradient-to-br from-rose/40 to-violet/40 text-white' : 'text-white/65 hover:text-white hover:bg-white/5'}`}>
            <Icon name={icon} className="w-5 h-5" />{label}
          </button>
        ))}
        <button onClick={lock} className="hidden sm:flex flex-col items-center gap-0.5 rounded-xl px-3 py-1.5 text-[11px] text-white/65 hover:text-white hover:bg-white/5" title="Verrouiller et se déconnecter">
          <Icon name="lock" className="w-5 h-5" />Quitter
        </button>
      </nav>
    </div>
  );
}
