// Synthèse vocale via l'API Web Speech du navigateur (gratuite, locale ou fournie par le système).
// Les réponses sont découpées en phrases et lues au fil du streaming.
// Le lip-sync est piloté par le texte : position dans la phrase (événements « boundary »
// quand le navigateur les fournit, sinon estimation temporelle) -> ouverture de bouche.

import type { VoiceSettings } from '../../shared/types';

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

/** Nettoie le texte pour la lecture : retire gestes *...*, balises, emojis, markdown. */
export function cleanForSpeech(text: string): string {
  return text
    .replace(/\[\[[^\]]*\]\]?/g, '')
    .replace(/^\s*\[[^\]]{1,20}\]\s*/, '')
    .replace(/\*[^*]{0,200}\*/g, ' ')
    .replace(/[_#>`~]/g, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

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
  if (/[,;:]/.test(c)) return 0.0;
  if (/[.!?…]/.test(c)) return 0.0;
  return 0.08;
}

interface Item { text: string; resolve: () => void }

/** File de phrases lues l'une après l'autre, interruptible à tout moment. */
export class SpeechQueue {
  private queue: Item[] = [];
  private current: { text: string; start: number; cursor: number; cursorTime: number; boundaries: boolean; cps: number } | null = null;
  private settings: VoiceSettings;
  private keepAlive = 0;
  speaking = false;
  onStateChange: (speaking: boolean) => void = () => {};

  constructor(settings: VoiceSettings) { this.settings = settings; }
  setSettings(s: VoiceSettings) { this.settings = s; }

  enqueue(text: string): Promise<void> {
    const clean = cleanForSpeech(text);
    if (!clean || !ttsSupported) return Promise.resolve();
    return new Promise((resolve) => {
      this.queue.push({ text: clean, resolve });
      if (!this.current) this.next();
    });
  }

  private setSpeaking(v: boolean) {
    if (this.speaking !== v) { this.speaking = v; this.onStateChange(v); }
  }

  private next() {
    const item = this.queue.shift();
    if (!item) { this.current = null; this.setSpeaking(false); clearInterval(this.keepAlive); return; }
    const u = new SpeechSynthesisUtterance(item.text);
    const v = pickVoice(this.settings.voiceURI);
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'fr-FR';
    u.rate = this.settings.rate;
    u.pitch = this.settings.pitch;
    const cps = 14 * this.settings.rate; // caractères par seconde estimés
    const cur = { text: item.text, start: performance.now(), cursor: 0, cursorTime: performance.now(), boundaries: false, cps };
    this.current = cur;
    u.onstart = () => { cur.start = cur.cursorTime = performance.now(); this.setSpeaking(true); };
    u.onboundary = (e) => { cur.boundaries = true; cur.cursor = e.charIndex; cur.cursorTime = performance.now(); };
    const finish = () => { item.resolve(); if (this.current === cur) this.next(); };
    u.onend = finish;
    u.onerror = finish;
    this.setSpeaking(true);
    speechSynthesis.speak(u);
    // Contournement Chrome : la synthèse peut se figer sur les longues sessions.
    clearInterval(this.keepAlive);
    this.keepAlive = window.setInterval(() => { if (speechSynthesis.speaking && !speechSynthesis.paused) { speechSynthesis.pause(); speechSynthesis.resume(); } }, 10000);
  }

  /** Ouverture de bouche instantanée (0..1) pour le lip-sync. */
  mouthLevel(): number {
    const c = this.current;
    if (!c || !this.speaking) return 0;
    const t = performance.now();
    const pos = c.cursor + ((t - c.cursorTime) / 1000) * c.cps;
    const i = Math.floor(pos);
    if (i >= c.text.length) return 0;
    const frac = pos - i;
    const a = mouthForChar(c.text[i] ?? ' ');
    const b = mouthForChar(c.text[i + 1] ?? ' ');
    const jitter = 0.9 + Math.sin(t / 37) * 0.1;
    return (a + (b - a) * frac) * jitter;
  }

  cancel() {
    const pending = this.queue.splice(0);
    pending.forEach((p) => p.resolve());
    this.current = null;
    clearInterval(this.keepAlive);
    if (ttsSupported) speechSynthesis.cancel();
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
    return out.filter((s) => cleanForSpeech(s).length > 0);
  }
  flush(): string[] {
    const rest = this.buf.replace(/\[\[[\s\S]*$/, '').trim();
    this.buf = '';
    return rest && cleanForSpeech(rest) ? [rest] : [];
  }
}
