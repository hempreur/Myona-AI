// Sons non verbaux : Myona les écrit sous forme de balises françaises, par ex. « (soupir) ».
// - voix du navigateur : la balise n'est jamais lue, l'avatar la joue (souffle, paupières, bouche) ;
// - serveur vocal local : la balise est traduite dans la syntaxe du modèle, qui produit le vrai son.

export const VOCAL_TAGS = ['soupir', 'rire', 'gloussement', 'halètement', 'gémissement', 'souffle'] as const;
export type VocalTag = (typeof VOCAL_TAGS)[number];

export type TagStyle = 'none' | 'fish' | 'bracket' | 'angle';

const MAP: Record<Exclude<TagStyle, 'none'>, Record<VocalTag, string>> = {
  // Fish Speech / OpenAudio
  fish: { soupir: '(sighing)', rire: '(laughing)', gloussement: '(chuckling)', halètement: '(panting)', gémissement: '(groaning)', souffle: '(panting)' },
  // Chatterbox Turbo, Dia…
  bracket: { soupir: '[sigh]', rire: '[laugh]', gloussement: '[chuckle]', halètement: '[gasp]', gémissement: '[groan]', souffle: '[sigh]' },
  // Orpheus
  angle: { soupir: '<sigh>', rire: '<laugh>', gloussement: '<chuckle>', halètement: '<gasp>', gémissement: '<groan>', souffle: '<sigh>' },
};

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const BY_NORM = new Map(VOCAL_TAGS.map((t) => [norm(t), t] as const));

/** Balise vocale : (soupir), [soupir], *soupir*, *soupire*… */
export const VOCAL_RE = /[([*]\s*(soupirs?|soupire|rires?|rit|gloussements?|glousse|halètements?|haletements?|halète|halete|gémissements?|gemissements?|gémit|gemit|souffles?)\s*[)\]*]/gi;

export function tagOf(word: string): VocalTag | null {
  const w = norm(word).replace(/s$/, '');
  if (BY_NORM.has(w)) return BY_NORM.get(w)!;
  if (w.startsWith('soupir')) return 'soupir';
  if (w === 'rit' || w.startsWith('rire')) return 'rire';
  if (w.startsWith('glouss')) return 'gloussement';
  if (w.startsWith('halet')) return 'halètement';
  if (w.startsWith('gemi')) return 'gémissement';
  if (w.startsWith('souffle')) return 'souffle';
  return null;
}

/** Onomatopées que les voix de synthèse épellent lettre par lettre (« mmmh », « ahhh », « hihi »). */
const ONOMATOPOEIA = /(^|[\s,.;!?…«"'(])(m{2,}h*|m+h+m*|h+m{2,}|a{2,}h*|ah{2,}|o{2,}h*|oh{2,}|ha(?:ha)+h?|hi(?:hi)+|h[ée](?:h[ée])+|pff+|rr+)(?=$|[\s,.;!?…»"')])/gi;

export function stripOnomatopoeia(text: string): string {
  return text.replace(ONOMATOPOEIA, '$1').replace(/\s+([,.;…])/g, '$1').replace(/[,;]+\s*([!?.…])/g, ' $1').replace(/^[\s,.;…]+/, '').replace(/\s{2,}/g, ' ').trim();
}

export type Segment = { kind: 'text'; text: string } | { kind: 'vocal'; tag: VocalTag };

/** Découpe une phrase en morceaux de texte et sons non verbaux. */
export function segment(text: string): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const m of text.matchAll(VOCAL_RE)) {
    const tag = tagOf(m[1]);
    const before = text.slice(last, m.index);
    if (before.trim()) out.push({ kind: 'text', text: before });
    if (tag) out.push({ kind: 'vocal', tag });
    last = (m.index ?? 0) + m[0].length;
  }
  const rest = text.slice(last);
  if (rest.trim()) out.push({ kind: 'text', text: rest });
  return out;
}

/** Traduit les balises françaises dans la syntaxe du moteur vocal local. */
export function toEngineTags(text: string, style: TagStyle): string {
  return text.replace(VOCAL_RE, (_, w) => {
    const tag = tagOf(w);
    return tag && style !== 'none' ? ` ${MAP[style][tag]} ` : ' ';
  }).replace(/\s{2,}/g, ' ').trim();
}

export const VOCAL_DURATION: Record<VocalTag, number> = {
  soupir: 1100, rire: 1000, gloussement: 700, halètement: 1300, gémissement: 1300, souffle: 800,
};
