import { DEFAULT_SETTINGS, MYONA_LANDMARKS, type AllSettings, type SettingsKey, type Landmarks } from '../shared/types';
import { bool, clamp, now, str } from './util';

const KEYS: SettingsKey[] = ['personality', 'voice', 'avatar', 'privacy', 'model', 'profile'];

export function isSettingsKey(k: string): k is SettingsKey {
  return (KEYS as string[]).includes(k);
}

export async function getAllSettings(db: D1Database): Promise<AllSettings> {
  const { results } = await db.prepare('SELECT key, value FROM settings').all<{ key: string; value: string }>();
  const out = structuredClone(DEFAULT_SETTINGS) as AllSettings;
  for (const r of results ?? []) {
    if (!isSettingsKey(r.key)) continue;
    try {
      (out as unknown as Record<string, unknown>)[r.key] = sanitize(r.key, JSON.parse(r.value));
    } catch {
      /* valeur corrompue : on garde le défaut */
    }
  }
  return out;
}

export async function putSettings<K extends SettingsKey>(db: D1Database, key: K, value: unknown): Promise<AllSettings[K]> {
  const clean = sanitize(key, value);
  await db
    .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .bind(key, JSON.stringify(clean), now())
    .run();
  return clean;
}

const pt = (v: unknown, d: [number, number]): [number, number] =>
  Array.isArray(v) && v.length === 2 ? [clamp(v[0], 0, 1, d[0]), clamp(v[1], 0, 1, d[1])] : d;

function sanitizeLandmarks(v: any): Landmarks {
  const d = MYONA_LANDMARKS;
  v = v && typeof v === 'object' ? v : {};
  return {
    eyeL: pt(v.eyeL, d.eyeL),
    eyeR: pt(v.eyeR, d.eyeR),
    eyeSize: pt(v.eyeSize, d.eyeSize),
    eyeAngle: clamp(v.eyeAngle, -60, 60, d.eyeAngle),
    irisRadius: clamp(v.irisRadius, 0, 0.2, d.irisRadius),
    mouth: pt(v.mouth, d.mouth),
    mouthSize: pt(v.mouthSize, d.mouthSize),
    mouthAngle: clamp(v.mouthAngle, -60, 60, d.mouthAngle),
    mouthCurve: clamp(v.mouthCurve, -1, 1, d.mouthCurve),
    head: pt(v.head, d.head),
    headSize: pt(v.headSize, d.headSize),
    chest: pt(v.chest, d.chest),
    chestSize: pt(v.chestSize, d.chestSize),
  };
}

/** Valide et borne chaque réglage : rien d'inattendu n'est stocké. */
export function sanitize<K extends SettingsKey>(key: K, v: any): AllSettings[K] {
  v = v && typeof v === 'object' ? v : {};
  const D = DEFAULT_SETTINGS;
  let r: unknown;
  switch (key) {
    case 'personality': {
      const d = D.personality;
      const t = v.traits ?? {};
      r = {
        userName: str(v.userName, 40, d.userName),
        traits: Object.fromEntries(Object.entries(d.traits).map(([k, dv]) => [k, clamp(t[k], 0, 100, dv)])),
        intimacy: ['amical', 'romantique', 'sensuel', 'explicite'].includes(v.intimacy) ? v.intimacy : d.intimacy,
        initiative: clamp(v.initiative, 0, 100, d.initiative),
        responseLength: ['courte', 'moyenne', 'longue'].includes(v.responseLength) ? v.responseLength : d.responseLength,
        limits: str(v.limits, 2000, d.limits),
        customInstructions: str(v.customInstructions, 3000, d.customInstructions),
      };
      break;
    }
    case 'voice': {
      const d = D.voice;
      r = {
        engine: v.engine === 'local' ? 'local' : 'browser',
        localUrl: /^https?:\/\/[^\s]{3,300}$/.test(String(v.localUrl ?? '')) ? String(v.localUrl) : d.localUrl,
        localModel: str(v.localModel, 120, d.localModel),
        localVoice: str(v.localVoice, 200, d.localVoice),
        localTagStyle: ['none', 'fish', 'bracket', 'angle'].includes(v.localTagStyle) ? v.localTagStyle : d.localTagStyle,
        vocalVolume: clamp(v.vocalVolume, 0, 100, d.vocalVolume),
        voiceURI: str(v.voiceURI, 300, d.voiceURI),
        rate: clamp(v.rate, 0.6, 1.4, d.rate),
        pitch: clamp(v.pitch, 0.6, 1.4, d.pitch),
        autoSpeak: bool(v.autoSpeak, d.autoSpeak),
        handsFree: bool(v.handsFree, d.handsFree),
        bargeIn: bool(v.bargeIn, d.bargeIn),
        bargeInSensitivity: clamp(v.bargeInSensitivity, 0, 100, d.bargeInSensitivity),
        silenceMs: clamp(v.silenceMs, 500, 3000, d.silenceMs),
      };
      break;
    }
    case 'avatar': {
      const d = D.avatar;
      r = {
        landmarks: sanitizeLandmarks(v.landmarks),
        focus: pt(v.focus, d.focus),
        zoom: clamp(v.zoom, 1, 2.5, d.zoom),
        motion: clamp(v.motion, 0, 100, d.motion),
        breathing: clamp(v.breathing, 0, 100, d.breathing),
        blinkRate: clamp(v.blinkRate, 0, 40, d.blinkRate),
        followPointer: bool(v.followPointer, d.followPointer),
        lipSyncGain: clamp(v.lipSyncGain, 0, 100, d.lipSyncGain),
        hasCustomImage: bool(v.hasCustomImage, d.hasCustomImage),
      };
      break;
    }
    case 'privacy': {
      const d = D.privacy;
      r = {
        saveHistory: bool(v.saveHistory, d.saveHistory),
        memorySuggestions: bool(v.memorySuggestions, d.memorySuggestions),
        allowIntimateMemories: bool(v.allowIntimateMemories, d.allowIntimateMemories),
        allowTrainingProviders: bool(v.allowTrainingProviders, d.allowTrainingProviders),
      };
      break;
    }
    case 'model': {
      const d = D.model;
      const id = (x: unknown) => str(x, 200).replace(/[^\w\-./:@]/g, '');
      r = {
        provider: v.provider === 'custom' ? 'custom' : 'openrouter',
        model: id(v.model),
        fallbacks: Array.isArray(v.fallbacks) ? v.fallbacks.map(id).filter(Boolean).slice(0, 3) : d.fallbacks,
        temperature: clamp(v.temperature, 0, 1.5, d.temperature),
        maxTokens: Math.round(clamp(v.maxTokens, 100, 2000, d.maxTokens)),
      };
      break;
    }
    case 'profile':
      r = { adultConfirmed: bool(v.adultConfirmed, false) };
      break;
  }
  return r as AllSettings[K];
}
