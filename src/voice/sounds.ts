// Sons non verbaux réels joués entre les phrases (voix du navigateur) :
//  1) extraits audio importés par l'utilisateur pour chaque son (Réglages › Voix) ;
//  2) à défaut, synthèse procédurale Web Audio (souffle, soupir, halètement, gémissement, rire).

import { api } from '../lib/api';
import type { VocalTag } from './vocal';

export interface SoundClip { id: string; tag: VocalTag; name: string; size: number }

const cache = new Map<string, AudioBuffer>();
let clips: SoundClip[] | null = null;

export async function loadClipList(force = false): Promise<SoundClip[]> {
  if (clips && !force) return clips;
  try { clips = await api.get<SoundClip[]>('/api/sounds'); } catch { clips = []; }
  return clips;
}

async function clipBuffer(ctx: AudioContext, clip: SoundClip): Promise<AudioBuffer | null> {
  const hit = cache.get(clip.id);
  if (hit) return hit;
  try {
    const r = await api.raw(`/api/sounds/${clip.id}`);
    if (!r.ok) return null;
    const buf = await ctx.decodeAudioData(await r.arrayBuffer());
    cache.set(clip.id, buf);
    return buf;
  } catch { return null; }
}

/** Joue un son pour la balise donnée et résout à la fin. */
export async function playVocal(ctx: AudioContext, out: AudioNode, tag: VocalTag, volume = 0.8): Promise<void> {
  const list = (await loadClipList()).filter((c) => c.tag === tag);
  if (list.length) {
    const buf = await clipBuffer(ctx, list[Math.floor(Math.random() * list.length)]);
    if (buf) {
      const src = ctx.createBufferSource();
      const g = ctx.createGain();
      g.gain.value = volume;
      src.buffer = buf;
      src.connect(g).connect(out);
      return new Promise((res) => { src.onended = () => res(); src.start(); });
    }
  }
  return synth(ctx, out, tag, volume);
}

/* ---------------- synthèse procédurale ---------------- */

function noiseBuffer(ctx: AudioContext, sec: number): AudioBuffer {
  const b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * sec), ctx.sampleRate);
  const d = b.getChannelData(0);
  let last = 0;
  for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = w * 0.6 + last * 3; }
  return b;
}

/** Souffle filtré (inspiration / expiration). */
function breath(ctx: AudioContext, out: AudioNode, t0: number, dur: number, gain: number, bright = 1400) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx, dur + 0.1);
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = bright; bp.Q.value = 0.6;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 4200;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain * 3.2, t0 + dur * 0.35); // niveau aligné sur la voix
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  bp.frequency.setValueAtTime(bright, t0);
  bp.frequency.linearRampToValueAtTime(bright * 0.7, t0 + dur);
  src.connect(bp).connect(lp).connect(g).connect(out);
  src.start(t0); src.stop(t0 + dur + 0.05);
}

/** Voix féminine « bouche fermée / entrouverte » : source glottale + formants + souffle. */
function hum(ctx: AudioContext, out: AudioNode, t0: number, dur: number, gain: number, f0: [number, number, number], open: number) {
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(f0[0], t0);
  osc.frequency.linearRampToValueAtTime(f0[1], t0 + dur * 0.4);
  osc.frequency.linearRampToValueAtTime(f0[2], t0 + dur);
  const vib = ctx.createOscillator(); vib.frequency.value = 5.2;
  const vibG = ctx.createGain(); vibG.gain.value = 4;
  vib.connect(vibG).connect(osc.frequency);
  // conduit vocal : « m » (nasal, fermé) -> « a/o » selon l'ouverture
  const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 300 + 450 * open; f1.Q.value = 5;
  const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 900 + 400 * open; f2.Q.value = 7;
  const nasal = ctx.createBiquadFilter(); nasal.type = 'lowpass'; nasal.frequency.value = 700 + 2200 * open;
  const mix = ctx.createGain(); mix.gain.value = 1;
  const g1 = ctx.createGain(); g1.gain.value = 1;
  const g2 = ctx.createGain(); g2.gain.value = 0.35 + 0.4 * open;
  osc.connect(f1).connect(g1).connect(mix);
  osc.connect(f2).connect(g2).connect(mix);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.exponentialRampToValueAtTime(gain * 7, t0 + dur * 0.3); // les formants étroits absorbent beaucoup d'énergie
  env.gain.setValueAtTime(gain * 6, t0 + dur * 0.7);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  mix.connect(nasal).connect(env).connect(out);
  osc.start(t0); vib.start(t0); osc.stop(t0 + dur + 0.05); vib.stop(t0 + dur + 0.05);
  breath(ctx, out, t0, dur, gain * 0.35, 1800); // souffle mêlé à la voix
}

function synth(ctx: AudioContext, out: AudioNode, tag: VocalTag, volume: number): Promise<void> {
  const t = ctx.currentTime + 0.02;
  const v = volume;
  let dur = 1;
  const pitch = 0.92 + Math.random() * 0.16;
  switch (tag) {
    case 'souffle': breath(ctx, out, t, 0.8, 0.22 * v, 1200); dur = 0.85; break;
    case 'soupir':
      breath(ctx, out, t, 0.45, 0.12 * v, 1700); // inspiration
      breath(ctx, out, t + 0.45, 1.0, 0.28 * v, 1100); // longue expiration
      hum(ctx, out, t + 0.5, 0.6, 0.05 * v, [230 * pitch, 210 * pitch, 180 * pitch], 0.2);
      dur = 1.5; break;
    case 'halètement':
      for (let i = 0; i < 4; i++) breath(ctx, out, t + i * 0.32, 0.26, (i % 2 ? 0.16 : 0.24) * v, i % 2 ? 1900 : 1300);
      dur = 1.35; break;
    case 'gémissement':
      hum(ctx, out, t, 1.3, 0.16 * v, [205 * pitch, 265 * pitch, 215 * pitch], 0.15 + Math.random() * 0.35);
      dur = 1.35; break;
    case 'rire':
    case 'gloussement': {
      const n = tag === 'rire' ? 5 : 3;
      for (let i = 0; i < n; i++) {
        const f = (300 - i * 12) * pitch;
        hum(ctx, out, t + i * 0.17, 0.13, (tag === 'rire' ? 0.13 : 0.08) * v, [f, f * 1.05, f * 0.95], tag === 'rire' ? 0.85 : 0.3);
        breath(ctx, out, t + i * 0.17, 0.12, 0.08 * v, 1600);
      }
      dur = n * 0.17 + 0.15; break;
    }
  }
  return new Promise((res) => setTimeout(res, dur * 1000));
}
