import { useState } from 'react';
import { useSettings } from '../lib/settings';
import { Icon } from '../components/ui';

/** Configuration initiale : confirmation de majorité, prénom. */
export function Setup() {
  const { settings, saveNow } = useSettings();
  const [name, setName] = useState(settings.personality.userName);
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    await saveNow('personality', { ...settings.personality, userName: name.trim() });
    await saveNow('profile', { adultConfirmed: true });
    setBusy(false);
  };
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center p-6 bg-ink/60 backdrop-blur-sm">
      <div className="glass rounded-3xl p-7 w-full max-w-md fade-up space-y-4">
        <p className="font-[family-name:var(--font-script)] text-5xl text-rose neon-text text-center">Myona</p>
        <p className="text-sm text-white/70 text-center">Bienvenue. Quelques réglages avant de faire connaissance.</p>
        <label className="block"><span className="label">Comment dois-je t'appeler ?</span>
          <input className="input mt-1" value={name} maxLength={40} placeholder="Ton prénom" onChange={(e) => setName(e.target.value)} /></label>
        <label className="flex items-start gap-3 text-sm cursor-pointer">
          <input type="checkbox" className="mt-1 accent-[#ff4fb3]" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
          <span className="text-white/80">J'ai 18 ans ou plus et je comprends que Myona est un personnage fictif animé par une intelligence artificielle.</span>
        </label>
        <button className="btn-primary w-full py-2.5" disabled={!adult || busy} onClick={go}><Icon name="heart" className="w-4 h-4" />Commencer</button>
      </div>
    </div>
  );
}
