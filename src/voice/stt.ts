// Reconnaissance vocale :
//  1) API Web Speech du navigateur (Chrome, Edge, Safari, Android) — gratuite ;
//  2) secours (Firefox...) : enregistrement local + détection de silence + Whisper
//     via Workers AI côté serveur (quota gratuit Cloudflare : 10 000 neurones/jour).

import { api } from '../lib/api';

type SR = any;
const SRClass: SR = typeof window !== 'undefined' ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition : null;

export const nativeSttSupported = !!SRClass;
export const recorderSupported = typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
export const sttSupported = nativeSttSupported || recorderSupported;

export interface ListenOptions {
  silenceMs: number;
  onInterim?: (text: string) => void;
  onLevel?: (level: number) => void;
  signal?: AbortSignal;
}

export class SttError extends Error {}

/** Écoute une phrase complète et renvoie sa transcription (chaîne vide si rien n'a été dit). */
export function listenOnce(opts: ListenOptions): Promise<string> {
  return nativeSttSupported ? listenNative(opts) : listenRecorder(opts);
}

function listenNative(opts: ListenOptions): Promise<string> {
  return new Promise((resolve, reject) => {
    const rec: SR = new SRClass();
    rec.lang = 'fr-FR';
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 1;
    let finalText = '';
    let interim = '';
    let silenceTimer = 0;
    let noSpeechTimer = 0;
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(silenceTimer);
      clearTimeout(noSpeechTimer);
      try { rec.stop(); } catch { /* déjà arrêté */ }
      resolve((finalText + ' ' + interim).trim());
    };
    // détection de fin de phrase : silence après le dernier résultat
    const armSilence = () => { clearTimeout(silenceTimer); silenceTimer = window.setTimeout(finish, opts.silenceMs); };

    rec.onresult = (e: any) => {
      clearTimeout(noSpeechTimer);
      interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript + ' ';
        else interim += r[0].transcript;
      }
      opts.onInterim?.((finalText + interim).trim());
      opts.onLevel?.(0.6);
      armSilence();
    };
    rec.onerror = (e: any) => {
      if (settled) return;
      if (e.error === 'no-speech' || e.error === 'aborted') return finish();
      settled = true;
      const msg = e.error === 'not-allowed' || e.error === 'service-not-allowed'
        ? 'Micro refusé : autorisez le micro pour ce site dans le navigateur.'
        : e.error === 'network' ? 'La reconnaissance vocale du navigateur a besoin d’une connexion Internet.' : `Reconnaissance vocale : ${e.error}`;
      reject(new SttError(msg));
    };
    rec.onend = () => finish();
    opts.signal?.addEventListener('abort', () => { finalText = ''; interim = ''; finish(); });
    noSpeechTimer = window.setTimeout(finish, 12000);
    try { rec.start(); } catch (e) { reject(new SttError((e as Error).message)); }
  });
}

async function listenRecorder(opts: ListenOptions): Promise<string> {
  if (!recorderSupported) throw new SttError('Reconnaissance vocale non disponible sur ce navigateur.');
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch {
    throw new SttError('Micro refusé : autorisez le micro pour ce site.');
  }
  const ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(stream);
  const an = ctx.createAnalyser();
  an.fftSize = 1024;
  src.connect(an);
  const data = new Float32Array(an.fftSize);
  const rec = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.start(250);

  let spoke = false;
  let lastVoice = performance.now();
  const started = performance.now();
  await new Promise<void>((done) => {
    const tick = () => {
      if (opts.signal?.aborted) return done();
      an.getFloatTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += v * v;
      const rms = Math.sqrt(sum / data.length);
      opts.onLevel?.(Math.min(1, rms * 12));
      const t = performance.now();
      if (rms > 0.02) { spoke = true; lastVoice = t; }
      if ((spoke && t - lastVoice > opts.silenceMs) || (!spoke && t - started > 10000) || t - started > 60000) return done();
      requestAnimationFrame(tick);
    };
    tick();
  });
  await new Promise<void>((r) => { rec.onstop = () => r(); rec.stop(); });
  stream.getTracks().forEach((t) => t.stop());
  ctx.close();
  if (!spoke || opts.signal?.aborted) return '';
  const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
  opts.onInterim?.('Transcription…');
  const r = await api.raw('/api/stt', { method: 'POST', body: blob, headers: { 'Content-Type': blob.type } });
  const j = await r.json();
  if (!r.ok) throw new SttError(j.error ?? 'Transcription impossible.');
  return String(j.text ?? '');
}

/**
 * Détecteur de voix pour interrompre Myona pendant qu'elle parle (barge-in).
 * Fonctionne mieux avec un casque : la voix de Myona sortant des haut-parleurs peut être captée.
 */
export class VoiceActivityDetector {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private raf = 0;
  level = 0;

  async start(sensitivity: number, onVoice: () => void) {
    this.stop();
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false } });
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaStreamSource(this.stream);
    const an = this.ctx.createAnalyser();
    an.fftSize = 1024;
    src.connect(an);
    const data = new Float32Array(an.fftSize);
    const threshold = 0.09 - (sensitivity / 100) * 0.07; // 0.02 (très sensible) .. 0.09
    let above = 0;
    let last = performance.now();
    const tick = () => {
      an.getFloatTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += v * v;
      const rms = Math.sqrt(sum / data.length);
      this.level = Math.min(1, rms * 10);
      const t = performance.now();
      above = rms > threshold ? above + (t - last) : Math.max(0, above - (t - last) * 2);
      last = t;
      if (above > 280) { above = 0; onVoice(); return; }
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close().catch(() => {});
    this.stream = null;
    this.ctx = null;
    this.level = 0;
  }
}
