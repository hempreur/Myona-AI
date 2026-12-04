import { useState } from 'react';
import { api } from '../lib/api';
import { Icon } from '../components/ui';

export function Login({ configured, onDone }: { configured: boolean; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try { await api.post('/api/auth/login', { password }); onDone(); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <div className="min-h-full flex items-center justify-center p-6 bg-[radial-gradient(ellipse_at_70%_20%,rgba(166,77,255,0.25),transparent_60%),radial-gradient(ellipse_at_20%_80%,rgba(255,79,179,0.18),transparent_55%)]">
      <form onSubmit={submit} className="glass rounded-3xl p-8 w-full max-w-sm text-center fade-up">
        <p className="font-[family-name:var(--font-script)] text-6xl text-rose neon-text">Myona</p>
        <p className="text-sm text-white/55 mt-2 mb-6">Espace privé</p>
        {!configured ? (
          <p className="text-sm text-amber-100/90">Le mot de passe n'est pas encore configuré sur le serveur. Ajoutez le secret <code className="text-rose-soft">APP_PASSWORD</code> (10 caractères minimum) — voir le README.</p>
        ) : (
          <>
            <input type="password" autoFocus autoComplete="current-password" className="input text-center" placeholder="Mot de passe" value={password} onChange={(e) => setPassword(e.target.value)} />
            {error && <p className="text-sm text-red-200 mt-3">{error}</p>}
            <button className="btn-primary w-full mt-4 py-2.5" disabled={busy || !password}><Icon name="lock" className="w-4 h-4" />{busy ? 'Vérification…' : 'Entrer'}</button>
          </>
        )}
      </form>
    </div>
  );
}
