import { describe, expect, it } from 'vitest';
import { parseReply, buildSystemPrompt } from '../server/persona';
import { sanitize } from '../server/settings';
import { SentenceSplitter, cleanForSpeech } from '../src/voice/tts';
import { displayText } from '../src/lib/emotion';
import { DEFAULT_SETTINGS } from '../shared/types';

describe('parseReply', () => {
  it("extrait l'émotion et les souvenirs", () => {
    const r = parseReply('[taquine] Coucou toi ! [[souvenir: Il aime le jazz]]');
    expect(r.emotion).toBe('taquine');
    expect(r.text).toBe('Coucou toi !');
    expect(r.memories).toEqual([{ content: 'Il aime le jazz', intimate: false }]);
  });
  it('reconnaît les souvenirs intimes et les émotions accentuées', () => {
    const r = parseReply('[séduisante] Hmm… [[souvenir-intime: secret]]');
    expect(r.emotion).toBe('seduisante');
    expect(r.memories[0].intimate).toBe(true);
  });
  it('ignore une émotion inconnue', () => {
    expect(parseReply('[furieuse] Non.').emotion).toBeNull();
  });
});

describe('sanitize', () => {
  it('borne les valeurs et ignore les champs inconnus', () => {
    const v = sanitize('voice', { rate: 99, pitch: -3, evil: 'x', voiceURI: 12 }) as any;
    expect(v.rate).toBe(1.4);
    expect(v.pitch).toBe(0.6);
    expect(v.evil).toBeUndefined();
    expect(v.voiceURI).toBe('');
  });
  it('refuse un niveau d’intimité inconnu', () => {
    expect(sanitize('personality', { intimacy: 'nimporte' }).intimacy).toBe(DEFAULT_SETTINGS.personality.intimacy);
  });
  it('nettoie les identifiants de modèles', () => {
    expect(sanitize('model', { model: 'meta/llama:free"; DROP' }).model).toBe('meta/llama:freeDROP');
  });
});

describe('voix', () => {
  it('découpe le flux en phrases sans lire les balises', () => {
    const s = new SentenceSplitter();
    const out: string[] = [];
    for (const c of ['[joie] Sal', 'ut toi ! Comment ', 'vas-tu ? Moi ça va', ' bien. [[souvenir: test. ok]]']) out.push(...s.push(c));
    out.push(...s.flush());
    expect(out.map(cleanForSpeech)).toEqual(['Salut toi !', 'Comment vas-tu ?', 'Moi ça va bien.']);
  });
  it('retire gestes et emojis', () => {
    expect(cleanForSpeech('*sourit* Coucou 😘 toi')).toBe('Coucou toi');
  });
  it('masque les balises pendant le streaming', () => {
    expect(displayText('[tendre] Bonjour [[souv').text).toBe('Bonjour ');
    expect(displayText('[ten').text).toBe('');
  });
});

describe('persona', () => {
  it('inclut les limites, les souvenirs actifs et exclut les souvenirs en attente', () => {
    const s = structuredClone(DEFAULT_SETTINGS);
    s.personality.limits = 'pas de jalousie';
    const p = buildSystemPrompt(s, [
      { id: '1', category: 'gout', content: 'aime le jazz', intimate: 0, status: 'active', source: 'user', created_at: 0, updated_at: 0 },
      { id: '2', category: 'gout', content: 'SECRET', intimate: 0, status: 'pending', source: 'suggestion', created_at: 0, updated_at: 0 },
    ], null);
    expect(p).toContain('pas de jalousie');
    expect(p).toContain('aime le jazz');
    expect(p).not.toContain('SECRET');
    expect(p).toContain('adultes');
  });
});
