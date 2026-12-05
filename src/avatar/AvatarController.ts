import type { AvatarSettings, Emotion } from '../../shared/types';

export interface AvatarFrame {
  breath: number;
  headRot: number;
  headOffset: [number, number];
  blinkL: number;
  blinkR: number;
  gaze: [number, number];
  mouthOpen: number;
  smile: number;
  sway: [number, number];
}

interface Expression { smile: number; lids: number; tilt: number; nod: number; breathRate: number; gaze: [number, number] }

// Chaque émotion modifie le sourire, les paupières, l'inclinaison de la tête et le rythme.
const EXPR: Record<Emotion, Expression> = {
  neutre: { smile: 0.1, lids: 0.05, tilt: 0, nod: 0, breathRate: 1, gaze: [0, 0] },
  joie: { smile: 0.75, lids: 0.18, tilt: 0.012, nod: -0.002, breathRate: 1.1, gaze: [0, 0] },
  tendre: { smile: 0.4, lids: 0.2, tilt: 0.03, nod: 0.002, breathRate: 0.85, gaze: [0, 0.03] },
  taquine: { smile: 0.55, lids: 0.12, tilt: -0.025, nod: 0, breathRate: 1.05, gaze: [0.08, 0] },
  seduisante: { smile: 0.35, lids: 0.32, tilt: 0.022, nod: 0.003, breathRate: 0.8, gaze: [0, 0.02] },
  surprise: { smile: 0.0, lids: -0.05, tilt: -0.01, nod: -0.004, breathRate: 1.3, gaze: [0, -0.04] },
  pensive: { smile: 0.05, lids: 0.15, tilt: 0.02, nod: 0, breathRate: 0.9, gaze: [-0.22, -0.18] },
  triste: { smile: -0.35, lids: 0.25, tilt: 0.02, nod: 0.006, breathRate: 0.8, gaze: [0, 0.12] },
};

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Animation procédurale : respiration, clignements, micro-mouvements, émotions, lip-sync. */
export class AvatarController {
  private t = Math.random() * 100;
  private s!: AvatarSettings;
  private emotion: Emotion = 'neutre';
  private cur: Expression = { ...EXPR.neutre };
  private nextBlink = 1.5;
  private blinkT = -1;           // progression du clignement en cours (s)
  private blinkDouble = false;
  private winkT = -1;
  private saccade: [number, number] = [0, 0];
  private nextSaccade = 1;
  private gaze: [number, number] = [0, 0];
  private pointer: [number, number] = [0, 0];
  private pointerSmooth: [number, number] = [0, 0];
  private mouth = 0;
  private mouthSource: () => number = () => 0;
  private speaking = false;
  private listening = false;
  private reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  constructor(s: AvatarSettings) { this.setSettings(s); }

  setSettings(s: AvatarSettings) { this.s = s; }
  setEmotion(e: Emotion) { if (EXPR[e]) this.emotion = e; }
  getEmotion() { return this.emotion; }
  setMouthSource(fn: () => number) { this.mouthSource = fn; }
  setSpeaking(v: boolean) { this.speaking = v; }
  setListening(v: boolean) { this.listening = v; }
  /** Position normalisée -1..1 du pointeur (ou inclinaison du téléphone). */
  setPointer(x: number, y: number) { this.pointer = [Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y))]; }
  wink() { this.winkT = 0; }
  private vocalKind: string | null = null;
  private vocalT = 0;
  /** Son non verbal joué par l'avatar (voix du navigateur) : souffle, paupières, bouche. */
  vocal(kind: string) { this.vocalKind = kind; this.vocalT = 0; }

  private blinkCurve(t: number): number {
    // fermeture rapide (70 ms), ouverture plus lente (150 ms)
    if (t < 0) return 0;
    if (t < 0.07) return t / 0.07;
    if (t < 0.1) return 1;
    if (t < 0.25) return 1 - (t - 0.1) / 0.15;
    return 0;
  }

  update(dt: number): AvatarFrame {
    this.t += dt;
    const t = this.t;
    const s = this.s;
    const motion = (s.motion / 100) * (this.reduced ? 0.3 : 1);
    const target = EXPR[this.emotion];
    const k = ease(2.5, dt);
    for (const key of ['smile', 'lids', 'tilt', 'nod', 'breathRate'] as const) this.cur[key] = lerp(this.cur[key], target[key], k);
    this.cur.gaze = [lerp(this.cur.gaze[0], target.gaze[0], k), lerp(this.cur.gaze[1], target.gaze[1], k)];

    // respiration (plus rapide en parlant)
    const rate = this.cur.breathRate * (this.speaking ? 1.25 : 1);
    const breathPhase = t * ((2 * Math.PI) / 4.4) * rate;
    let breath = (Math.sin(breathPhase) * 0.5 + 0.5) * (s.breathing / 100);

    // clignements naturels à intervalles irréguliers, parfois doubles
    this.nextBlink -= dt;
    if (this.blinkT < 0 && this.nextBlink <= 0 && s.blinkRate > 0) {
      this.blinkT = 0;
      this.blinkDouble = Math.random() < 0.15;
      const mean = 60 / s.blinkRate;
      this.nextBlink = mean * (0.4 + Math.random() * 1.2);
    }
    let blink = 0;
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      blink = this.blinkCurve(this.blinkT);
      if (this.blinkDouble && this.blinkT > 0.25) blink = this.blinkCurve(this.blinkT - 0.3);
      if (this.blinkT > (this.blinkDouble ? 0.6 : 0.3)) this.blinkT = -1;
    }
    let wink = 0;
    if (this.winkT >= 0) {
      this.winkT += dt;
      wink = this.winkT < 0.12 ? this.winkT / 0.12 : this.winkT < 0.45 ? 1 : this.winkT < 0.65 ? 1 - (this.winkT - 0.45) / 0.2 : 0;
      if (this.winkT > 0.65) this.winkT = -1;
    }
    let lids = Math.max(0, this.cur.lids);

    // regard : micro-saccades + suivi du pointeur + direction émotionnelle
    this.nextSaccade -= dt;
    if (this.nextSaccade <= 0) {
      this.saccade = [(Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.08];
      this.nextSaccade = 0.8 + Math.random() * 2.2;
    }
    const kp = ease(3, dt);
    this.pointerSmooth = [lerp(this.pointerSmooth[0], this.pointer[0], kp), lerp(this.pointerSmooth[1], this.pointer[1], kp)];
    const follow = s.followPointer ? 1 : 0;
    const gx = this.saccade[0] + this.cur.gaze[0] + this.pointerSmooth[0] * 0.18 * follow;
    const gy = this.saccade[1] + this.cur.gaze[1] + this.pointerSmooth[1] * 0.12 * follow;
    const kg = ease(18, dt);
    this.gaze = [lerp(this.gaze[0], gx, kg), lerp(this.gaze[1], gy, kg)];

    // son non verbal en cours (soupir, rire, gémissement…)
    let vMouth = 0, vLids = 0, vBreath = 0, vSmile = 0, vNod = 0;
    if (this.vocalKind) {
      this.vocalT += dt;
      const d = 1.2;
      const env = Math.sin(Math.min(1, this.vocalT / d) * Math.PI); // monte puis redescend
      switch (this.vocalKind) {
        case 'soupir': vMouth = 0.18 * env; vLids = 0.35 * env; vBreath = 0.8 * env; vNod = 0.004 * env; break;
        case 'souffle': vMouth = 0.15 * env; vLids = 0.25 * env; vBreath = 0.6 * env; break;
        case 'halètement': vMouth = (0.22 + 0.12 * Math.abs(Math.sin(this.vocalT * 14))) * env; vLids = 0.3 * env; vBreath = 0.5 * env * Math.abs(Math.sin(this.vocalT * 7)); break;
        case 'gémissement': vMouth = 0.32 * env; vLids = 0.6 * env; vBreath = 0.6 * env; vNod = -0.004 * env; break;
        case 'rire': case 'gloussement': vMouth = (0.2 + 0.25 * Math.abs(Math.sin(this.vocalT * 16))) * env; vSmile = 0.6 * env; vLids = 0.25 * env; vNod = 0.003 * Math.sin(this.vocalT * 16) * env; break;
      }
      if (this.vocalT > d) this.vocalKind = null;
    }

    // bouche : lip-sync avec attaque rapide et relâchement plus doux
    const raw = Math.max(vMouth, this.speaking ? Math.min(1, this.mouthSource() * (0.4 + (s.lipSyncGain / 100) * 1.2)) : 0);
    this.mouth = lerp(this.mouth, raw, ease(raw > this.mouth ? 28 : 14, dt));

    // tête : bruit lent (somme de sinus) + suivi + hochements pendant la parole
    const n1 = Math.sin(t * 0.31) * 0.6 + Math.sin(t * 0.73 + 1.3) * 0.3 + Math.sin(t * 1.37 + 0.4) * 0.1;
    const n2 = Math.sin(t * 0.27 + 2.1) * 0.6 + Math.sin(t * 0.61 + 0.7) * 0.3 + Math.sin(t * 1.11 + 2.4) * 0.1;
    const talk = this.speaking ? this.mouth * 0.004 + Math.sin(t * 5.3) * 0.0012 * this.mouth : 0;
    const attentive = this.listening ? 0.004 : 0;
    const headRot = (n1 * 0.022 + this.cur.tilt + this.pointerSmooth[0] * 0.012 * follow) * motion;
    const headOffset: [number, number] = [
      (n2 * 0.0035 + this.pointerSmooth[0] * 0.003 * follow) * motion,
      (n1 * 0.0025 + this.cur.nod + talk - attentive + this.pointerSmooth[1] * 0.002 * follow) * motion - breath * 0.002,
    ];
    const sway: [number, number] = [(-this.pointerSmooth[0] * 0.004 * follow + n2 * 0.0012) * motion, (-this.pointerSmooth[1] * 0.003 * follow) * motion];

    breath = Math.min(1, breath + vBreath);
    lids = Math.min(0.85, lids + vLids);
    headOffset[1] += vNod * motion;
    const smile = Math.min(1, this.cur.smile + vSmile) * (1 - this.mouth * 0.35);
    return {
      breath,
      headRot,
      headOffset,
      blinkL: Math.min(1, Math.max(blink, lids)),
      blinkR: Math.min(1, Math.max(blink, lids, wink)),
      gaze: this.gaze,
      mouthOpen: this.mouth,
      smile,
      sway,
    };
  }
}
