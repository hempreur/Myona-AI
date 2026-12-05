import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AvatarRenderer } from './AvatarRenderer';
import { useSettings } from '../lib/settings';
import { api } from '../lib/api';
import type { Emotion } from '../../shared/types';

interface Ctx {
  renderer: React.MutableRefObject<AvatarRenderer | null>;
  status: 'loading' | 'ready' | 'missing' | 'nogl';
  emotion: Emotion;
  setEmotion: (e: Emotion) => void;
  refreshImage: () => Promise<void>;
}

const AvatarCtx = createContext<Ctx | null>(null);

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

/** Avatar plein écran, toujours monté en arrière-plan de l'application. */
export function AvatarProvider({ children }: { children: ReactNode }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<AvatarRenderer | null>(null);
  const urlRef = useRef<string | null>(null);
  const [status, setStatus] = useState<Ctx['status']>('loading');
  const [emotion, setEmotionState] = useState<Emotion>('neutre');
  const { settings, loaded } = useSettings();

  const refreshImage = useCallback(async () => {
    const r = renderer.current;
    if (!r) return;
    setStatus('loading');
    try {
      // image importée (privée, en base) sinon image par défaut fournie avec l'application
      let res = await api.raw(`/api/avatar?t=${Date.now()}`);
      if (!res.ok) res = await fetch('/avatar/myona.webp');
      const blob = res.ok ? await res.blob() : null;
      if (renderer.current !== r) return; // rendu remplacé entre-temps
      if (!blob || !blob.size) { setStatus('missing'); return; }
      const url = URL.createObjectURL(blob);
      await r.setImage(url);
      if (renderer.current !== r) { URL.revokeObjectURL(url); return; }
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = url;
      setStatus('ready');
    } catch {
      if (renderer.current === r) setStatus('missing');
    }
  }, []);

  useEffect(() => {
    if (!loaded || !canvasRef.current) return;
    if (!webglAvailable()) { setStatus('nogl'); return; }
    const r = new AvatarRenderer(canvasRef.current, settings.avatar);
    renderer.current = r;
    refreshImage().catch(() => setStatus('missing'));

    // le regard suit le pointeur (ordinateur) ou l'inclinaison (téléphone)
    const onMove = (e: PointerEvent) => r.controller.setPointer((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.gamma == null || e.beta == null) return;
      r.controller.setPointer(e.gamma / 30, (e.beta - 45) / 30);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('deviceorientation', onTilt);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('deviceorientation', onTilt);
      r.dispose();
      renderer.current = null;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  useEffect(() => { renderer.current?.applySettings(settings.avatar); }, [settings.avatar]);

  const setEmotion = useCallback((e: Emotion) => {
    setEmotionState(e);
    renderer.current?.controller.setEmotion(e);
    if (e === 'taquine' && Math.random() < 0.5) setTimeout(() => renderer.current?.controller.wink(), 600);
  }, []);

  return (
    <AvatarCtx.Provider value={{ renderer, status, emotion, setEmotion, refreshImage }}>
      <div className="fixed inset-0 z-0 bg-ink">
        <canvas ref={canvasRef} className="h-full w-full block" />
        {/* halo néon d'ambiance */}
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_80%_10%,rgba(166,77,255,0.18),transparent_55%),radial-gradient(ellipse_at_10%_90%,rgba(255,79,179,0.14),transparent_50%)]" />
        {status === 'missing' && (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center">
            <div className="glass rounded-2xl p-6 max-w-sm">
              <p className="font-[family-name:var(--font-script)] text-4xl text-rose neon-text">Myona</p>
              <p className="mt-3 text-sm text-white/70">Aucune image d'avatar n'est encore enregistrée. Importez l'image de Myona dans <b>Réglages › Avatar</b> : elle reste privée, stockée dans votre base et servie uniquement après connexion.</p>
            </div>
          </div>
        )}
        {status === 'nogl' && (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white/60">WebGL n'est pas disponible sur ce navigateur : l'avatar animé ne peut pas s'afficher.</div>
        )}
      </div>
      {children}
    </AvatarCtx.Provider>
  );
}

export function useAvatar() {
  const c = useContext(AvatarCtx);
  if (!c) throw new Error('AvatarProvider manquant');
  return c;
}
