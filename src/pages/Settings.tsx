import { useEffect, useRef, useState } from 'react';
import { useSettings } from '../lib/settings';
import { api } from '../lib/api';
import { useAvatar } from '../avatar/AvatarContext';
import { ErrorNote, Icon, PageShell, Panel, Section, Slider, Toggle } from '../components/ui';
import { frenchVoices, pickVoice, SpeechQueue, ttsSupported, voiceScore, waitForVoices } from '../voice/tts';
import { nativeSttSupported, recorderSupported } from '../voice/stt';
import { loadClipList, playVocal, type SoundClip } from '../voice/sounds';
import { VOCAL_TAGS, type VocalTag } from '../voice/vocal';
import { DEFAULT_SETTINGS, MYONA_LANDMARKS, type IntimacyLevel, type Landmarks } from '../../shared/types';

const TABS = [
  ['personality', 'Personnalité'], ['voice', 'Voix'], ['avatar', 'Avatar'], ['privacy', 'Confidentialité'], ['model', 'Modèle IA'],
] as const;
type Tab = (typeof TABS)[number][0];

export function SettingsPage({ initialTab = 'personality', onWiped }: { initialTab?: Tab; onWiped: () => void }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const { error, saving } = useSettings();
  return (
    <PageShell title="Réglages" subtitle={saving ? 'Enregistrement…' : 'Les modifications sont enregistrées automatiquement.'}>
      <div className="flex gap-1 overflow-x-auto scroll-thin mb-4 -mx-1 px-1">
        {TABS.map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} className={`shrink-0 rounded-full px-4 py-1.5 text-sm border transition ${tab === k ? 'border-rose bg-rose/20 text-white' : 'border-white/10 bg-white/5 text-white/65 hover:text-white'}`}>{label}</button>
        ))}
      </div>
      {error && <div className="mb-3"><ErrorNote>{error}</ErrorNote></div>}
      {tab === 'personality' && <PersonalityTab />}
      {tab === 'voice' && <VoiceTab />}
      {tab === 'avatar' && <AvatarTab />}
      {tab === 'privacy' && <PrivacyTab onWiped={onWiped} />}
      {tab === 'model' && <ModelTab />}
    </PageShell>
  );
}

/* ------------------------------------------------------------------ */
function PersonalityTab() {
  const { settings, update } = useSettings();
  const p = settings.personality;
  const trait = (k: keyof typeof p.traits, label: string) => (
    <Slider label={label} value={p.traits[k]} onChange={(v) => update('personality', { traits: { ...p.traits, [k]: v } })} />
  );
  const levels: [IntimacyLevel, string, string][] = [
    ['amical', 'Amical', 'Complicité sans flirt'],
    ['romantique', 'Romantique', 'Tendresse et flirt élégant'],
    ['sensuel', 'Sensuel', 'Suggestif et provocant'],
    ['explicite', 'Explicite', 'Conversations intimes adultes'],
  ];
  return (
    <div className="space-y-4">
      <Panel className="p-4 space-y-4">
        <Section title="Vous">
          <label className="block"><span className="text-sm text-white/80">Comment Myona vous appelle</span>
            <input className="input mt-1" value={p.userName} maxLength={40} placeholder="Votre prénom ou surnom" onChange={(e) => update('personality', { userName: e.target.value })} /></label>
        </Section>
      </Panel>
      <Panel className="p-4 space-y-4">
        <Section title="Caractère">
          {trait('chaleur', 'Chaleur')}{trait('humour', 'Humour')}{trait('curiosite', 'Curiosité')}
          {trait('romantisme', 'Romantisme')}{trait('espieglerie', 'Espièglerie')}{trait('audace', 'Audace / provocation')}
          <Slider label="Initiative (relances, propositions)" value={p.initiative} onChange={(v) => update('personality', { initiative: v })} />
          <div>
            <div className="text-sm text-white/85 mb-1">Longueur des réponses</div>
            <div className="flex gap-2">
              {(['courte', 'moyenne', 'longue'] as const).map((l) => (
                <button key={l} onClick={() => update('personality', { responseLength: l })} className={`flex-1 rounded-xl py-1.5 text-sm border capitalize ${p.responseLength === l ? 'border-rose bg-rose/20' : 'border-white/10 bg-white/5 text-white/65'}`}>{l}</button>
              ))}
            </div>
          </div>
        </Section>
      </Panel>
      <Panel className="p-4 space-y-3">
        <Section title="Intimité" desc="Plafond fixé par vous. Myona suit toujours votre rythme et vos limites.">
          <div className="grid grid-cols-2 gap-2">
            {levels.map(([k, label, hint]) => (
              <button key={k} onClick={() => update('personality', { intimacy: k })} className={`rounded-xl p-3 text-left border ${p.intimacy === k ? 'border-rose bg-rose/15' : 'border-white/10 bg-white/5'}`}>
                <div className="text-sm font-medium">{label}</div><div className="text-xs text-white/50">{hint}</div>
              </button>
            ))}
          </div>
          <label className="block"><span className="text-sm text-white/80">Vos limites (sujets que Myona ne doit jamais aborder)</span>
            <textarea className="input mt-1 min-h-[70px]" maxLength={2000} value={p.limits} placeholder="Ex. : pas de jalousie, pas de vulgarité…" onChange={(e) => update('personality', { limits: e.target.value })} /></label>
          <label className="block"><span className="text-sm text-white/80">Consignes personnelles</span>
            <textarea className="input mt-1 min-h-[90px]" maxLength={3000} value={p.customInstructions} placeholder="Son passé, ses passions, sa façon de parler, vos rituels…" onChange={(e) => update('personality', { customInstructions: e.target.value })} /></label>
        </Section>
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ */
function VoiceTab() {
  const { settings, update } = useSettings();
  const v = settings.voice;
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const testQ = useRef<SpeechQueue | null>(null);
  const [testErr, setTestErr] = useState<string | null>(null);
  useEffect(() => { waitForVoices().then(() => setVoices(frenchVoices().sort((a, b) => voiceScore(b) - voiceScore(a)))); }, []);
  const auto = ttsSupported ? pickVoice('') : null;
  const test = () => {
    testQ.current?.cancel();
    setTestErr(null);
    testQ.current = new SpeechQueue(v);
    testQ.current.onError = setTestErr;
    testQ.current.enqueue(`Coucou${settings.personality.userName ? ' ' + settings.personality.userName : ''}… (soupir) C'est moi, Myona. (rire) Tu aimes ma voix comme ça ?`);
  };
  return (
    <div className="space-y-4">
      <Panel className="p-4 space-y-3">
        <Section title="Moteur vocal" desc="Les sons non verbaux (soupir, rire, gémissement…) sont joués par l'avatar avec la voix du navigateur, et produits par le modèle avec une voix locale.">
          <div className="grid sm:grid-cols-2 gap-2">
            <button onClick={() => update('voice', { engine: 'browser' })} className={`rounded-xl p-3 text-left border ${v.engine === 'browser' ? 'border-rose bg-rose/15' : 'border-white/10 bg-white/5'}`}>
              <div className="text-sm font-medium">Voix du navigateur</div><div className="text-xs text-white/50">Gratuite, partout, sans installation.</div>
            </button>
            <button onClick={() => update('voice', { engine: 'local' })} className={`rounded-xl p-3 text-left border ${v.engine === 'local' ? 'border-rose bg-rose/15' : 'border-white/10 bg-white/5'}`}>
              <div className="text-sm font-medium">Voix locale (votre PC)</div><div className="text-xs text-white/50">Serveur vocal sur votre carte graphique : voix réaliste, vrais soupirs et rires, lip-sync sur le son réel. Rien ne quitte votre PC.</div>
            </button>
          </div>
          {v.engine === 'local' && (
            <div className="space-y-2">
              <label className="block"><span className="text-sm text-white/80">Adresse du serveur (format OpenAI /v1/audio/speech)</span>
                <input className="input mt-1" value={v.localUrl} onChange={(e) => update('voice', { localUrl: e.target.value })} /></label>
              <div className="grid sm:grid-cols-2 gap-2">
                <label className="block"><span className="text-sm text-white/80">Voix (nom ou fichier de référence)</span>
                  <input className="input mt-1" value={v.localVoice} placeholder="ex. myona.wav" onChange={(e) => update('voice', { localVoice: e.target.value })} /></label>
                <label className="block"><span className="text-sm text-white/80">Modèle (optionnel)</span>
                  <input className="input mt-1" value={v.localModel} onChange={(e) => update('voice', { localModel: e.target.value })} /></label>
              </div>
              <label className="block"><span className="text-sm text-white/80">Syntaxe des sons non verbaux du modèle</span>
                <select className="input mt-1" value={v.localTagStyle} onChange={(e) => update('voice', { localTagStyle: e.target.value as typeof v.localTagStyle })}>
                  <option value="bracket">[sigh] [laugh] — Chatterbox Turbo, Dia</option>
                  <option value="fish">(sighing) (laughing) — Fish Speech / OpenAudio</option>
                  <option value="angle">&lt;sigh&gt; &lt;laugh&gt; — Orpheus</option>
                  <option value="none">Aucune (le modèle ne les gère pas)</option>
                </select></label>
              <button className="btn-ghost" onClick={test}><Icon name="play" className="w-4 h-4" />Tester la voix locale</button>
              {testErr && <ErrorNote>{testErr}</ErrorNote>}
            </div>
          )}
        </Section>
      </Panel>
      <Panel className="p-4 space-y-4">
        <Section title="Voix du navigateur" desc="Synthèse vocale du navigateur : gratuite, sans serveur. La qualité dépend de l'appareil : sous Windows, Edge propose des voix « Natural » très réalistes (Denise, Vivienne, Eloise) ; sur iPhone, installez une voix « Améliorée » dans Réglages › Accessibilité › Contenu énoncé.">
          {!ttsSupported ? <ErrorNote>Ce navigateur ne propose pas de synthèse vocale.</ErrorNote> : (
            <>
              <select className="input" value={v.voiceURI} onChange={(e) => update('voice', { voiceURI: e.target.value })}>
                <option value="">Automatique{auto ? ` (${auto.name})` : ''}</option>
                {voices.map((x) => <option key={x.voiceURI} value={x.voiceURI}>{x.name} — {x.lang}{x.localService ? '' : ' (en ligne)'}</option>)}
              </select>
              {voices.length === 0 && <p className="text-xs text-amber-200/80">Aucune voix française trouvée sur cet appareil.</p>}
              <Slider label="Débit" value={v.rate} min={0.6} max={1.4} step={0.05} format={(x) => `${x.toFixed(2)}×`} onChange={(x) => update('voice', { rate: x })} />
              <Slider label="Hauteur" value={v.pitch} min={0.6} max={1.4} step={0.05} format={(x) => x.toFixed(2)} onChange={(x) => update('voice', { pitch: x })} />
              <button className="btn-ghost" onClick={test}><Icon name="play" className="w-4 h-4" />Écouter un essai</button>
            </>
          )}
        </Section>
      </Panel>
      <SoundsPanel />
      <Panel className="p-4 space-y-2">
        <Section title="Conversation vocale" desc={`Reconnaissance : ${nativeSttSupported ? "intégrée au navigateur (Chrome et Edge envoient l'audio aux serveurs de Google ou Microsoft pour la transcription ; Safari peut le faire sur l'appareil)" : recorderSupported ? 'Whisper (Workers AI, quota gratuit Cloudflare)' : 'indisponible sur ce navigateur'}.`}>
          <Toggle label="Lire automatiquement les réponses" checked={v.autoSpeak} onChange={(x) => update('voice', { autoSpeak: x })} />
          <Toggle label="Interrompre Myona en parlant (mains libres)" hint="Un casque évite que sa propre voix déclenche l'interruption." checked={v.bargeIn} onChange={(x) => update('voice', { bargeIn: x })} />
          {v.bargeIn && <Slider label="Sensibilité de l'interruption" value={v.bargeInSensitivity} onChange={(x) => update('voice', { bargeInSensitivity: x })} />}
          <Slider label="Silence de fin de phrase" value={v.silenceMs} min={500} max={3000} step={100} format={(x) => `${(x / 1000).toFixed(1)} s`} onChange={(x) => update('voice', { silenceMs: x })} />
        </Section>
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ */
async function toWebp(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const max = 1600;
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  for (const q of [0.9, 0.82, 0.72, 0.6]) {
    const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/webp', q));
    if (b && b.size < 1_850_000) return b;
  }
  throw new Error('Image trop lourde même compressée.');
}

type PointKey = 'eyeL' | 'eyeR' | 'mouth' | 'head' | 'chest';
const POINTS: [PointKey, string, string][] = [
  ['eyeL', 'Œil (à droite sur l’image)', '#ff4fb3'], ['eyeR', 'Œil (à gauche sur l’image)', '#ff4fb3'],
  ['mouth', 'Centre des lèvres', '#ffd166'], ['head', 'Centre du visage', '#a64dff'], ['chest', 'Poitrine', '#5ee6c8'],
];

function AvatarTab() {
  const { settings, update } = useSettings();
  const { refreshImage, status } = useAvatar();
  const a = settings.avatar;
  const L = a.landmarks;
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [calib, setCalib] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const drag = useRef<PointKey | null>(null);

  useEffect(() => {
    if (!calib) return;
    let url: string | null = null;
    api.raw('/api/avatar').then((r) => (r.ok ? r : fetch('/avatar/myona.webp'))).then(async (r) => { if (r.ok) { url = URL.createObjectURL(await r.blob()); setPreview(url); } });
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [calib, status]);

  const upload = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true); setMsg(null);
    try {
      const blob = await toWebp(f);
      const r = await api.raw('/api/avatar', { method: 'PUT', body: blob, headers: { 'Content-Type': 'image/webp' } });
      if (!r.ok) throw new Error((await r.json()).error);
      update('avatar', { hasCustomImage: true });
      await refreshImage();
      setMsg('Image enregistrée. Vérifiez le calibrage du visage ci-dessous.');
      setCalib(true);
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  };
  const removeImg = async () => {
    if (!confirm("Supprimer votre image et revenir à l'image de Myona ?")) return;
    await api.del('/api/avatar');
    update('avatar', { hasCustomImage: false });
    await refreshImage();
  };

  const setL = (patch: Partial<Landmarks>) => update('avatar', { landmarks: { ...L, ...patch } });
  const onPointer = (e: React.PointerEvent) => {
    if (!drag.current || !boxRef.current) return;
    const r = boxRef.current.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    setL({ [drag.current]: [x, y] } as Partial<Landmarks>);
  };

  return (
    <div className="space-y-4">
      <Panel className="p-4 space-y-3">
        <Section title="Image de Myona" desc="L'image de Myona est fournie avec l'application. Vous pouvez la remplacer : votre image sera stockée dans votre base D1 et servie uniquement après connexion. WebP/PNG/JPEG, compressée automatiquement.">
          <div className="flex flex-wrap gap-2">
            <label className={`btn-primary cursor-pointer ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
              <Icon name="image" className="w-4 h-4" />{busy ? 'Envoi…' : status === 'missing' ? 'Importer l’image' : 'Remplacer l’image'}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
            </label>
            {a.hasCustomImage && <button className="btn-danger" onClick={removeImg}>Revenir à l'image de Myona</button>}
            <button className="btn-ghost" onClick={() => setCalib((x) => !x)} disabled={status === 'missing'}>{calib ? 'Fermer le calibrage' : 'Calibrer le visage'}</button>
          </div>
          {msg && <p className="text-sm text-lilac">{msg}</p>}
        </Section>
      </Panel>

      {calib && preview && (
        <Panel className="p-4 space-y-3">
          <Section title="Calibrage" desc="Faites glisser chaque repère sur la bonne zone. Les repères par défaut correspondent à l'image de référence de Myona.">
            <div ref={boxRef} className="relative mx-auto max-w-md select-none touch-none" onPointerMove={onPointer} onPointerUp={() => (drag.current = null)} onPointerLeave={() => (drag.current = null)}>
              <img src={preview} alt="" className="w-full rounded-xl" draggable={false} />
              {POINTS.map(([k, label, color]) => (
                <button key={k} title={label} onPointerDown={(e) => { e.preventDefault(); drag.current = k; }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 h-5 w-5 rounded-full border-2 border-white shadow cursor-grab"
                  style={{ left: `${L[k][0] * 100}%`, top: `${L[k][1] * 100}%`, background: color }} />
              ))}
            </div>
            <div className="flex flex-wrap gap-3 text-xs text-white/60">{POINTS.map(([k, label, color]) => <span key={k} className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />{label}</span>)}</div>
            <Slider label="Largeur des yeux" value={Math.round(L.eyeSize[0] * 1000)} min={5} max={100} onChange={(x) => setL({ eyeSize: [x / 1000, L.eyeSize[1]] })} />
            <Slider label="Hauteur des yeux" value={Math.round(L.eyeSize[1] * 1000)} min={3} max={60} onChange={(x) => setL({ eyeSize: [L.eyeSize[0], x / 1000] })} />
            <Slider label="Angle des yeux" value={L.eyeAngle} min={-45} max={45} format={(x) => `${x}°`} onChange={(x) => setL({ eyeAngle: x })} />
            <Slider label="Largeur de la bouche" value={Math.round(L.mouthSize[0] * 1000)} min={10} max={150} onChange={(x) => setL({ mouthSize: [x / 1000, L.mouthSize[1]] })} />
            <Slider label="Hauteur des lèvres" value={Math.round(L.mouthSize[1] * 1000)} min={5} max={80} onChange={(x) => setL({ mouthSize: [L.mouthSize[0], x / 1000] })} />
            <Slider label="Angle de la bouche" value={L.mouthAngle} min={-45} max={45} format={(x) => `${x}°`} onChange={(x) => setL({ mouthAngle: x })} />
            <Slider label="Courbure des lèvres" value={Math.round(L.mouthCurve * 100)} min={-60} max={80} onChange={(x) => setL({ mouthCurve: x / 100 })} />
            <button className="btn-ghost" onClick={() => update('avatar', { landmarks: MYONA_LANDMARKS })}>Rétablir les repères de Myona</button>
          </Section>
        </Panel>
      )}

      <Panel className="p-4 space-y-3">
        <Section title="Animation">
          <Slider label="Amplitude des mouvements" value={a.motion} onChange={(x) => update('avatar', { motion: x })} />
          <Slider label="Respiration" value={a.breathing} onChange={(x) => update('avatar', { breathing: x })} />
          <Slider label="Clignements par minute" value={a.blinkRate} min={0} max={40} onChange={(x) => update('avatar', { blinkRate: x })} />
          <Slider label="Intensité du lip-sync" value={a.lipSyncGain} onChange={(x) => update('avatar', { lipSyncGain: x })} />
          <Toggle label="Son regard suit votre curseur (ou l'inclinaison du téléphone)" checked={a.followPointer} onChange={(x) => update('avatar', { followPointer: x })} />
        </Section>
      </Panel>
      <Panel className="p-4 space-y-3">
        <Section title="Cadrage">
          <Slider label="Zoom" value={a.zoom} min={1} max={2.5} step={0.05} format={(x) => `${x.toFixed(2)}×`} onChange={(x) => update('avatar', { zoom: x })} />
          <Slider label="Point focal horizontal" value={Math.round(a.focus[0] * 100)} onChange={(x) => update('avatar', { focus: [x / 100, a.focus[1]] })} />
          <Slider label="Point focal vertical" value={Math.round(a.focus[1] * 100)} onChange={(x) => update('avatar', { focus: [a.focus[0], x / 100] })} />
          <button className="btn-ghost" onClick={() => update('avatar', { zoom: DEFAULT_SETTINGS.avatar.zoom, focus: DEFAULT_SETTINGS.avatar.focus })}>Cadrage par défaut</button>
        </Section>
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ */
function PrivacyTab({ onWiped }: { onWiped: () => void }) {
  const { settings, update } = useSettings();
  const p = settings.privacy;
  const [stats, setStats] = useState<Record<string, number> | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const loadStats = () => api.get<Record<string, number>>('/api/privacy/stats').then(setStats).catch(() => {});
  useEffect(() => { loadStats(); }, []);

  const exportData = async () => {
    const r = await api.raw('/api/export');
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement('a');
    a.href = url; a.download = `myona-export-${new Date().toISOString().slice(0, 10)}.json`; a.click();
    URL.revokeObjectURL(url);
  };
  const deleteHistory = async () => {
    if (!confirm("Supprimer toutes les conversations ? Les souvenirs et réglages sont conservés.")) return;
    await api.post('/api/privacy/delete-history');
    sessionStorage.clear();
    setMsg('Historique supprimé.');
    loadStats();
  };
  const logoutAll = async () => { await api.post('/api/privacy/logout-all'); onWiped(); };
  const wipe = async () => {
    try { await api.post('/api/privacy/wipe', { confirm: confirmText }); sessionStorage.clear(); localStorage.clear(); onWiped(); }
    catch (e) { setMsg((e as Error).message); }
  };

  return (
    <div className="space-y-4">
      <Panel className="p-4 space-y-2">
        <Section title="Données">
          <Toggle label="Conserver l'historique des conversations" hint="Désactivé : les échanges restent dans le navigateur le temps de la session et ne sont jamais écrits en base." checked={p.saveHistory} onChange={(x) => update('privacy', { saveHistory: x })} />
          <Toggle label="Myona peut proposer des souvenirs" hint="Chaque proposition attend votre validation avant d'être utilisée." checked={p.memorySuggestions} onChange={(x) => update('privacy', { memorySuggestions: x })} />
          <Toggle label="Autoriser les souvenirs intimes" hint="Désactivé : aucune information intime n'est jamais enregistrée." checked={p.allowIntimateMemories} onChange={(x) => update('privacy', { allowIntimateMemories: x })} />
        </Section>
      </Panel>
      <Panel className="p-4 space-y-2">
        <Section title="Fournisseur du modèle" desc="Par défaut, les requêtes envoyées à OpenRouter imposent data_collection=deny : seuls les fournisseurs qui ne conservent pas vos messages et ne s'en servent pas pour l'entraînement sont utilisés. Certains modèles gratuits deviennent alors indisponibles.">
          <Toggle label="Autoriser les fournisseurs qui peuvent conserver ou entraîner (déconseillé)" checked={p.allowTrainingProviders}
            onChange={(x) => { if (!x || confirm('Vos conversations pourront être conservées et utilisées pour entraîner des modèles par certains fournisseurs. Continuer ?')) update('privacy', { allowTrainingProviders: x }); }} />
        </Section>
      </Panel>
      <Panel className="p-4 space-y-3">
        <Section title="Vos données stockées">
          {stats && <div className="grid grid-cols-3 gap-2 text-center text-sm">{[['conversations', 'Conversations'], ['messages', 'Messages'], ['memories', 'Souvenirs'], ['scenarios', 'Scénarios'], ['sessions', 'Sessions'], ['avatar', 'Image']].map(([k, l]) => <div key={k} className="rounded-xl bg-white/5 py-2"><div className="text-lg font-semibold">{stats[k]}</div><div className="text-[11px] text-white/50">{l}</div></div>)}</div>}
          <div className="flex flex-wrap gap-2">
            <button className="btn-ghost" onClick={exportData}><Icon name="download" className="w-4 h-4" />Exporter (JSON)</button>
            <button className="btn-ghost" onClick={deleteHistory}>Effacer l'historique</button>
            <button className="btn-ghost" onClick={logoutAll}>Déconnecter tous les appareils</button>
          </div>
          {msg && <p className="text-sm text-lilac">{msg}</p>}
        </Section>
      </Panel>
      <Panel className="p-4 space-y-3 border-red-400/30">
        <Section title="Effacement complet" desc="Supprime définitivement conversations, souvenirs, scénarios, réglages, image et sessions. Irréversible.">
          <div className="flex gap-2">
            <input className="input" placeholder="Tapez EFFACER" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} />
            <button className="btn-danger shrink-0" disabled={confirmText !== 'EFFACER'} onClick={wipe}><Icon name="trash" className="w-4 h-4" />Tout effacer</button>
          </div>
        </Section>
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ */
interface ModelInfo { id: string; name: string; context: number }
function ModelTab() {
  const { settings, update } = useSettings();
  const m = settings.model;
  const [models, setModels] = useState<ModelInfo[] | null>(null);
  const [configured, setConfigured] = useState<{ openrouter: boolean; custom: boolean } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    api.get<{ models: ModelInfo[]; error?: string; configured: { openrouter: boolean; custom: boolean } }>('/api/models')
      .then((r) => { setModels(r.models); setConfigured(r.configured); if (r.error) setErr(r.error); })
      .catch((e) => setErr(e.message));
  }, []);
  const list = (models ?? []).filter((x) => !q || x.id.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-4">
      <Panel className="p-4 space-y-3">
        <Section title="Fournisseur" desc="Architecture interchangeable : tout service compatible avec l'API OpenAI fonctionne.">
          <div className="grid sm:grid-cols-2 gap-2">
            <button onClick={() => update('model', { provider: 'openrouter' })} className={`rounded-xl p-3 text-left border ${m.provider === 'openrouter' ? 'border-rose bg-rose/15' : 'border-white/10 bg-white/5'}`}>
              <div className="text-sm font-medium">OpenRouter (modèles gratuits)</div>
              <div className="text-xs text-white/50">50 requêtes/jour et 20/min sur les modèles « :free » (1 000/jour après un achat unique de 10 $ de crédits — jamais fait automatiquement). {configured && !configured.openrouter && <b className="text-amber-200">Clé non configurée.</b>}</div>
            </button>
            <button onClick={() => update('model', { provider: 'custom' })} className={`rounded-xl p-3 text-left border ${m.provider === 'custom' ? 'border-rose bg-rose/15' : 'border-white/10 bg-white/5'}`}>
              <div className="text-sm font-medium">Serveur personnalisé</div>
              <div className="text-xs text-white/50">Ollama, LM Studio, vLLM… via CUSTOM_LLM_BASE_URL (accessible depuis Internet). {configured && !configured.custom && <b className="text-amber-200">Non configuré.</b>}</div>
            </button>
          </div>
        </Section>
      </Panel>
      <Panel className="p-4 space-y-3">
        <Section title="Modèle" desc={m.provider === 'openrouter' ? 'Laissez « Automatique » pour que Myona choisisse elle-même trois modèles gratuits disponibles (un principal + deux de secours). La liste gratuite change souvent.' : 'Nom exact du modèle sur votre serveur (ex. : mistral-nemo, llama3.1:8b).'}>
          {m.provider === 'openrouter' ? (
            <>
              <div className="flex gap-2">
                <button onClick={() => update('model', { model: '', fallbacks: [] })} className={`rounded-xl px-3 py-1.5 text-sm border ${!m.model ? 'border-rose bg-rose/20' : 'border-white/10 bg-white/5'}`}>Automatique</button>
                <input className="input" placeholder="Filtrer les modèles gratuits…" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
              {err && <ErrorNote>Liste indisponible : {err}</ErrorNote>}
              <div className="max-h-72 overflow-y-auto scroll-thin space-y-1">
                {models === null ? <p className="text-sm text-white/50">Chargement…</p> : list.map((x) => (
                  <div key={x.id} className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm ${m.model === x.id ? 'bg-rose/20 border border-rose/50' : 'bg-white/5'}`}>
                    <button className="flex-1 text-left min-w-0" onClick={() => update('model', { model: x.id, fallbacks: m.fallbacks.filter((f) => f !== x.id) })}>
                      <div className="truncate">{x.name}</div><div className="text-[11px] text-white/40 truncate">{x.id} · {Math.round(x.context / 1000)}k</div>
                    </button>
                    {m.model && m.model !== x.id && (
                      <button className={`text-[11px] rounded-full px-2 py-0.5 border ${m.fallbacks.includes(x.id) ? 'border-violet bg-violet/30' : 'border-white/15 text-white/60'}`}
                        onClick={() => update('model', { fallbacks: m.fallbacks.includes(x.id) ? m.fallbacks.filter((f) => f !== x.id) : [...m.fallbacks, x.id].slice(0, 2) })}>secours</button>
                    )}
                  </div>
                ))}
              </div>
              {m.model && <p className="text-xs text-white/50">Choisi : <b>{m.model}</b>{m.fallbacks.length ? ` · secours : ${m.fallbacks.join(', ')}` : ''}</p>}
            </>
          ) : (
            <input className="input" placeholder="Nom du modèle" value={m.model} onChange={(e) => update('model', { model: e.target.value })} />
          )}
        </Section>
      </Panel>
      <Panel className="p-4 space-y-3">
        <Section title="Génération">
          <Slider label="Créativité (température)" value={m.temperature} min={0} max={1.5} step={0.05} format={(x) => x.toFixed(2)} onChange={(x) => update('model', { temperature: x })} />
          <Slider label="Longueur maximale (jetons)" value={m.maxTokens} min={100} max={2000} step={50} onChange={(x) => update('model', { maxTokens: x })} />
        </Section>
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ */
const TAG_LABEL: Record<VocalTag, string> = {
  soupir: 'Soupir', rire: 'Rire', gloussement: 'Petit rire', halètement: 'Halètement', gémissement: 'Gémissement', souffle: 'Souffle',
};

function SoundsPanel() {
  const { settings, update } = useSettings();
  const v = settings.voice;
  const [clips, setClips] = useState<SoundClip[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const reload = () => loadClipList(true).then(setClips);
  useEffect(() => { reload(); }, []);

  const play = async (tag: VocalTag) => {
    ctxRef.current ??= new AudioContext();
    await ctxRef.current.resume();
    await playVocal(ctxRef.current, ctxRef.current.destination, tag, Math.max(0.1, v.vocalVolume / 100));
  };
  const upload = async (tag: VocalTag, f?: File) => {
    if (!f) return;
    setErr(null); setBusy(tag);
    try {
      const type = f.type || (f.name.endsWith('.mp3') ? 'audio/mpeg' : f.name.endsWith('.wav') ? 'audio/wav' : '');
      const r = await api.raw(`/api/sounds?tag=${encodeURIComponent(tag)}&name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f, headers: { 'Content-Type': type } });
      if (!r.ok) throw new Error((await r.json()).error);
      await reload();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };
  const remove = async (id: string) => { await api.del(`/api/sounds/${id}`); reload(); };

  return (
    <Panel className="p-4 space-y-3">
      <Section title="Sons de Myona" desc="Les voix du navigateur ne savent pas gémir ni soupirer. Quand Myona écrit (soupir), (gémissement), (rire)…, l'application joue un vrai son entre deux phrases et la bouche suit. Sans extrait importé, un son est synthétisé (souffles crédibles, gémissement et rire plus artificiels). Pour un rendu réaliste, importez vos propres extraits audio (1 à 3 s, 5 maximum par son, tirés au hasard).">
        <Slider label="Volume des sons" value={v.vocalVolume} format={(x) => (x === 0 ? 'muets' : `${x} %`)} onChange={(x) => update('voice', { vocalVolume: x })} />
        {err && <ErrorNote>{err}</ErrorNote>}
        <div className="space-y-2">
          {VOCAL_TAGS.map((tag) => {
            const mine = clips.filter((c) => c.tag === tag);
            return (
              <div key={tag} className="rounded-xl bg-white/5 px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm flex-1">{TAG_LABEL[tag]} <span className="text-xs text-white/40">{mine.length ? `${mine.length} extrait(s)` : 'son synthétisé'}</span></span>
                  <button className="btn-ghost !py-1 !px-2 text-xs" onClick={() => play(tag)}><Icon name="play" className="w-3.5 h-3.5" />Écouter</button>
                  <label className={`btn-ghost !py-1 !px-2 text-xs cursor-pointer ${busy === tag ? 'opacity-50 pointer-events-none' : ''}`}>
                    <Icon name="plus" className="w-3.5 h-3.5" />{busy === tag ? 'Envoi…' : 'Importer'}
                    <input type="file" accept="audio/*" className="hidden" onChange={(e) => { upload(tag, e.target.files?.[0]); e.target.value = ''; }} />
                  </label>
                </div>
                {mine.map((c) => (
                  <div key={c.id} className="flex items-center gap-2 mt-1 text-xs text-white/60">
                    <span className="flex-1 truncate">{c.name} · {Math.round(c.size / 1024)} Ko</span>
                    <button className="text-red-300 hover:text-red-200" onClick={() => remove(c.id)} title="Supprimer"><Icon name="trash" className="w-3.5 h-3.5" /></button>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </Section>
    </Panel>
  );
}
