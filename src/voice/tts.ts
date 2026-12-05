// Synthèse vocale, deux moteurs :
//  - « browser » : API Web Speech (gratuite). Lip-sync piloté par le texte (événements « boundary »
//    ou estimation temporelle). Les sons non verbaux sont joués par l'avatar, jamais épelés.
//  - « local »   : serveur vocal sur le PC de l'utilisateur, au format OpenAI /v1/audio/speech
//    (Chatterbox, Kokoro, Orpheus…). Vrai audio -> lip-sync sur l'amplitude réelle du son,
//    et sons non verbaux produits par le modèle.
// Les réponses sont découpées en phrases et lues au fil du streaming.

import type { VoiceSettings } from '../../shared/types';
import { segment, stripOnomatopoeia, toEngineTags, VOCAL_DURATION, VOCAL_RE, type Segment, type VocalTag } from './vocal';
import { playVocal } from './sounds';

export const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

const FEMALE_HINTS = /(denise|vivienne|eloise|éloise|amélie|amelie|audrey|aurélie|aurelie|marie|léa|lea|céline|celine|julie|hortense|brigitte|charline|coralie|virginie|yvette|ariane|chantal|sylvie|female|femme)/i;
const QUALITY_HINTS = /(natural|neural|online|enhanced|premium|google)/i;

export function frenchVoices(): SpeechSynthesisVoice[] {
  if (!ttsSupported) return [];
  return speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('fr'));
}

export function voiceScore(v: SpeechSynthesisVoice): number {
  let s = 0;
  if (QUALITY_HINTS.test(v.name)) s += 4;
  if (FEMALE_HINTS.test(v.name)) s += 3;
  if (/fr-fr/i.test(v.lang)) s += 1;
  if (/male|homme|paul|henri|thomas|claude|daniel|remy|rémy|antoine|guillaume/i.test(v.name) && !FEMALE_HINTS.test(v.name)) s -= 5;
  return s;
}

export function waitForVoices(timeout = 2000): Promise<SpeechSynthesisVoice[]> {
  if (!ttsSupported) return Promise.resolve([]);
  const now = speechSynthesis.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => resolve(speechSynthesis.getVoices());
    speechSynthesis.addEventListener('voiceschanged', done, { once: true });
    setTimeout(done, timeout);
  });
}

export function pickVoice(uri: string): SpeechSynthesisVoice | null {
  const all = frenchVoices();
  if (uri) {
    const v = speechSynthesis.getVoices().find((x) => x.voiceURI === uri);
    if (v) return v;
  }
  return [...all].sort((a, b) => voiceScore(b) - voiceScore(a))[0] ?? null;
}

/** Retire balises techniques, emojis et markdown (garde les balises vocales). */
function stripTechnical(text: string): string {
  return text
    .replace(/\[\[[^\]]*\]\]?/g, '')
    .replace(/^\s*\[[^\]]{1,20}\]\s*/, '')
    .replace(/[_#>`~]/g, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Texte réellement prononçable : sans gestes *...*, balises vocales ni onomatopées. */
export function cleanForSpeech(text: string): string {
  return stripOnomatopoeia(stripTechnical(text).replace(VOCAL_RE, ' ').replace(/\*[^*]{0,200}\*/g, ' ')).replace(/\s+/g, ' ').trim();
}

const speakable = (s: string) => cleanForSpeech(s).length > 0 || new RegExp(VOCAL_RE.source, 'i').test(s);

function mouthForChar(ch: string): number {
  const c = ch.toLowerCase();
  if ('aàâ'.includes(c)) return 1;
  if ('oôö'.includes(c)) return 0.8;
  if ('eéèêë'.includes(c)) return 0.62;
  if ('iîïy'.includes(c)) return 0.45;
  if ('uùûü'.includes(c)) return 0.4;
  if ('mbp'.includes(c)) return 0.02;
  if ('fv'.includes(c)) return 0.15;
  if (/[a-zç]/.test(c)) return 0.28;
  return 0.04;
}

type Item = { seg: Segment; resolve: () => void; audio?: Promise<AudioBuffer | null> };

/** File de phrases lues l'une après l'autre, interruptible à tout moment. */
export class SpeechQueue {
  private queue: Item[] = [];
  private settings: VoiceSettings;
  private keepAlive = 0;
  private busy = false;
  private gen = 0; // incrémenté à chaque annulation
  // lip-sync « texte » (navigateur)
  private textCur: { text: string; cursor: number; cursorTime: number; cps: number } | null = null;
  // lip-sync « audio » (serveur local)
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private data = new Float32Array(512);
  private vocalTimer = 0;
  speaking = false;
  lastError: string | null = null;
  onStateChange: (speaking: boolean) => void = () => {};
  onVocal: (tag: VocalTag) => void = () => {};
  onError: (msg: string) => void = () => {};

  private vocalPlaying = false;

  constructor(settings: VoiceSettings) {
    this.settings = settings;
    // Le navigateur n'autorise le son qu'après une interaction : on « déverrouille » l'audio au premier geste.
    const unlock = () => { this.ensureCtx(); };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
  }
  setSettings(s: VoiceSettings) { this.settings = s; }

  private get local() { return this.settings.engine === 'local' && !!this.settings.localUrl; }

  enqueue(text: string): Promise<void> {
    const t = stripTechnical(text);
    if (!t) return Promise.resolve();
    const segs = this.local
      ? [{ kind: 'text', text: t } as Segment] // le modèle local gère lui-même les sons
      : segment(t).filter((s) => s.kind === 'vocal' || cleanForSpeech(s.text));
    if (!segs.length || (!this.local && !ttsSupported)) return Promise.resolve();
    const all = segs.map((seg) => new Promise<void>((resolve) => {
      const item: Item = { seg, resolve };
      if (this.local && seg.kind === 'text') item.audio = this.fetchAudio(seg.text, this.gen); // pré-chargement
      this.queue.push(item);
    }));
    if (!this.busy) this.next();
    return Promise.all(all).then(() => {});
  }

  private setSpeaking(v: boolean) {
    if (this.speaking !== v) { this.speaking = v; this.onStateChange(v); }
  }

  private next() {
    const item = this.queue.shift();
    if (!item) { this.busy = false; this.textCur = null; this.setSpeaking(false); clearInterval(this.keepAlive); return; }
    this.busy = true;
    this.setSpeaking(true);
    const gen = this.gen;
    const done = () => { item.resolve(); if (gen === this.gen) this.next(); };
    if (item.seg.kind === 'vocal') {
      this.onVocal(item.seg.tag);
      const vol = (this.settings.vocalVolume ?? 80) / 100;
      if (vol > 0) {
        // vrai son (extrait importé ou synthèse), la bouche suit l'amplitude
        const ctx = this.ensureCtx();
        this.vocalPlaying = true;
        const safety = window.setTimeout(() => { this.vocalPlaying = false; done(); }, 8000);
        playVocal(ctx, this.analyser!, item.seg.tag, vol).catch(() => {}).finally(() => {
          clearTimeout(safety);
          this.vocalPlaying = false;
          if (gen === this.gen) done();
        });
      } else {
        this.vocalTimer = window.setTimeout(done, VOCAL_DURATION[item.seg.tag] / Math.max(0.6, this.settings.rate));
      }
      return;
    }
    if (this.local) this.playLocal(item, done, gen);
    else this.speakBrowser(item.seg.text, done);
  }

  /* ---------- moteur navigateur ---------- */
  private speakBrowser(text: string, done: () => void) {
    const clean = cleanForSpeech(text);
    if (!clean) return done();
    const u = new SpeechSynthesisUtterance(clean);
    const v = pickVoice(this.settings.voiceURI);
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'fr-FR';
    u.rate = this.settings.rate;
    u.pitch = this.settings.pitch;
    const cur = { text: clean, cursor: 0, cursorTime: performance.now(), cps: 14 * this.settings.rate };
    this.textCur = cur;
    u.onstart = () => { cur.cursorTime = performance.now(); };
    u.onboundary = (e) => { cur.cursor = e.charIndex; cur.cursorTime = performance.now(); };
    u.onend = () => { this.textCur = null; done(); };
    u.onerror = () => { this.textCur = null; done(); };
    speechSynthesis.speak(u);
    // Contournement Chrome : la synthèse peut se figer sur les longues sessions.
    clearInterval(this.keepAlive);
    this.keepAlive = window.setInterval(() => { if (speechSynthesis.speaking && !speechSynthesis.paused) { speechSynthesis.pause(); speechSynthesis.resume(); } }, 10000);
  }

  /* ---------- moteur local ---------- */
  private ensureCtx() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.data = new Float32Array(this.analyser.fftSize);
      this.analyser.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  private async fetchAudio(text: string, gen: number): Promise<AudioBuffer | null> {
    const s = this.settings;
    const input = toEngineTags(stripOnomatopoeia(text.replace(/\*[^*]{0,200}\*/g, ' ')), s.localTagStyle).replace(/\s+/g, ' ').trim();
    if (!input) return null;
    try {
      const res = await fetch(s.localUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: s.localModel || undefined, input, voice: s.localVoice || undefined, response_format: 'wav', speed: s.rate, language: 'fr', language_id: 'fr' }),
      });
      if (!res.ok) throw new Error(`serveur vocal : HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      if (gen !== this.gen) return null;
      return await this.ensureCtx().decodeAudioData(buf);
    } catch (e) {
      if (gen === this.gen) {
        this.lastError = `Voix locale injoignable (${(e as Error).message}). Vérifiez que le serveur vocal tourne sur ${s.localUrl}.`;
        this.onError(this.lastError);
      }
      return null;
    }
  }

  private async playLocal(item: Item, done: () => void, gen: number) {
    const buffer = await item.audio;
    if (gen !== this.gen) return;
    if (!buffer) return done();
    const ctx = this.ensureCtx();
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.analyser!);
    this.source = src;
    src.onended = () => { if (this.source === src) this.source = null; done(); };
    src.start();
  }

  /** Ouverture de bouche instantanée (0..1) pour le lip-sync. */
  mouthLevel(): number {
    if (!this.speaking) return 0;
    if ((this.source || this.vocalPlaying) && this.analyser) {
      this.analyser.getFloatTimeDomainData(this.data);
      let sum = 0;
      for (const v of this.data) sum += v * v;
      return Math.min(1, Math.sqrt(sum / this.data.length) * 6);
    }
    const c = this.textCur;
    if (!c) return 0;
    const t = performance.now();
    const pos = c.cursor + ((t - c.cursorTime) / 1000) * c.cps;
    const i = Math.floor(pos);
    if (i >= c.text.length) return 0;
    const frac = pos - i;
    const a = mouthForChar(c.text[i] ?? ' ');
    const b = mouthForChar(c.text[i + 1] ?? ' ');
    return (a + (b - a) * frac) * (0.9 + Math.sin(t / 37) * 0.1);
  }

  cancel() {
    this.gen++;
    const pending = this.queue.splice(0);
    pending.forEach((p) => p.resolve());
    clearTimeout(this.vocalTimer);
    clearInterval(this.keepAlive);
    this.textCur = null;
    this.vocalPlaying = false;
    if (this.ctx) { this.ctx.close().catch(() => {}); this.ctx = null; this.analyser = null; } // coupe aussi les sons en cours
    if (this.source) { try { this.source.stop(); } catch { /* déjà arrêté */ } this.source = null; }
    if (ttsSupported) speechSynthesis.cancel();
    this.busy = false;
    this.setSpeaking(false);
  }
}

/** Découpe progressivement un flux de texte en phrases prêtes à être lues. */
export class SentenceSplitter {
  private buf = '';
  push(chunk: string): string[] {
    this.buf += chunk;
    const out: string[] = [];
    // on attend la fin de la balise d'émotion initiale avant de lire
    if (/^\s*\[[^\]]*$/.test(this.buf)) return out;
    // une balise de souvenir [[...]] n'est jamais lue : on ne découpe qu'avant elle
    const open = this.buf.indexOf('[[');
    const region = open >= 0 ? this.buf.slice(0, open) : this.buf;
    const re = /[^.!?…\n]*[.!?…]+["»)]?\s+|[^\n]*\n+/y;
    let last = 0;
    let m: RegExpExecArray | null;
    while (last < region.length && (re.lastIndex = last, (m = re.exec(region)))) {
      if (!m[0].length) break;
      const s = m[0].trim();
      if (s) out.push(s);
      last = re.lastIndex;
    }
    this.buf = this.buf.slice(last);
    return out.filter(speakable);
  }
  flush(): string[] {
    const rest = this.buf.replace(/\[\[[\s\S]*$/, '').trim();
    this.buf = '';
    return rest && speakable(rest) ? [rest] : [];
  }
}
