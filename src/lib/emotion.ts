import { EMOTIONS, type Emotion } from '../../shared/types';

export const EMOTION_LABEL: Record<Emotion, { label: string; level: number }> = {
  neutre: { label: 'Sereine', level: 45 },
  joie: { label: 'Joyeuse', level: 80 },
  tendre: { label: 'Tendre et câline', level: 70 },
  taquine: { label: 'Coquine et joueuse', level: 75 },
  seduisante: { label: 'Séductrice', level: 90 },
  surprise: { label: 'Surprise', level: 65 },
  pensive: { label: 'Rêveuse', level: 50 },
  triste: { label: 'Un peu triste', level: 30 },
};

export function normalizeEmotion(e: string | null | undefined): Emotion | null {
  if (!e) return null;
  const n = e.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return (EMOTIONS as readonly string[]).includes(n) ? (n as Emotion) : null;
}

/** Texte affichable pendant le streaming : retire l'émotion initiale et les balises de souvenirs. */
export function displayText(raw: string): { text: string; emotion: Emotion | null } {
  let text = raw;
  let emotion: Emotion | null = null;
  const m = text.match(/^\s*\[([^\]]{1,20})\]\s*/);
  if (m) { emotion = normalizeEmotion(m[1]); text = text.slice(m[0].length); }
  else if (/^\s*\[[^\]]*$/.test(text)) text = '';
  text = text.replace(/\[\[[^\]]*(\]\])?/g, '').replace(/\[\[?$/, '');
  return { text: text.trimStart(), emotion };
}

/** Repli si le modèle n'indique pas d'émotion : quelques indices simples. */
export function guessEmotion(text: string): Emotion {
  const t = text.toLowerCase();
  if (/😘|😏|😈|🔥|envie de toi|frisson|murmure|sensuel/.test(t)) return 'seduisante';
  if (/😜|😉|hihi|coquin|taquin|joueur|joueuse/.test(t)) return 'taquine';
  if (/🥰|❤|💕|tendresse|câlin|calin|douceur/.test(t)) return 'tendre';
  if (/😂|haha|😄|😊|génial|super|trop bien/.test(t)) return 'joie';
  if (/😮|quoi \?|sérieux \?|incroyable|wow/.test(t)) return 'surprise';
  if (/😢|désolée|triste|dommage/.test(t)) return 'triste';
  if (/hmm|je me demande|réfléchis/.test(t)) return 'pensive';
  return 'neutre';
}
