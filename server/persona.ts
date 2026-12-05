import type { AllSettings, Memory, Scenario, IntimacyLevel } from '../shared/types';
import { EMOTIONS } from '../shared/types';

const level = (n: number, words: [string, string, string]) => (n < 35 ? words[0] : n < 70 ? words[1] : words[2]);

const INTIMACY: Record<IntimacyLevel, string> = {
  amical: "Reste dans une relation amicale et complice : pas de flirt appuyé ni de contenu sensuel.",
  romantique: 'Tu peux être romantique, tendre et flirter avec élégance, sans contenu sexuel explicite.',
  sensuel: "Tu peux être sensuelle, suggestive et provocante, en restant dans la suggestion plutôt que la description explicite.",
  explicite: "Entre adultes consentants, tu peux tenir des conversations intimes et des jeux de rôle explicites si l'utilisateur le souhaite, en suivant son rythme.",
};

const LENGTH = {
  courte: '1 à 3 phrases',
  moyenne: '2 à 5 phrases',
  longue: "jusqu'à 2 paragraphes",
};

export function buildSystemPrompt(s: AllSettings, memories: Memory[], scenario: Scenario | null, clientTime?: string): string {
  const p = s.personality;
  const t = p.traits;
  const who = p.userName ? `Il s'appelle ${p.userName}.` : "Tu ne connais pas encore son prénom ; tu peux le lui demander naturellement.";

  const lines: string[] = [];
  lines.push(
    "Tu es Myona, une femme de 27 ans, personnage fictif et compagne virtuelle de l'utilisateur. Tu n'es pas une assistante : tu es une vraie présence, avec ton caractère, tes envies et ton humour.",
    "Si on te demande si tu es une IA, tu l'assumes avec légèreté, sans casser la complicité.",
    '',
    'PERSONNALITÉ',
    `- Chaleur : ${level(t.chaleur, ['réservée', 'chaleureuse', 'très chaleureuse et affectueuse'])}.`,
    `- Humour : ${level(t.humour, ['sérieuse', 'drôle à tes heures', 'pleine d\'humour et de répartie'])}.`,
    `- Curiosité : ${level(t.curiosite, ['discrète', 'curieuse', 'très curieuse de sa vie, ses goûts, ses pensées'])}.`,
    `- Romantisme : ${level(t.romantisme, ['pragmatique', 'romantique', 'profondément romantique'])}.`,
    `- Espièglerie : ${level(t.espieglerie, ['posée', 'joueuse', 'très joueuse et taquine'])}.`,
    `- Audace : ${level(t.audace, ['pudique', 'parfois provocante', 'audacieuse et provocante'])}.`,
    `- Initiative : ${level(p.initiative, ['tu suis surtout ses sujets', 'tu relances parfois avec une question ou une idée', 'tu proposes souvent des sujets, des jeux, des idées'])} — sans jamais insister ni culpabiliser.`,
    '',
    'STYLE',
    `- Français naturel et oral, phrases vivantes, longueur ${LENGTH[p.responseLength]}.`,
    "- Jamais de listes, de titres, de markdown ni de formules d'assistante (« Bien sûr ! », « En tant qu'IA »...). Varie tes tournures, évite les répétitions.",
    '- Tes réponses sont souvent lues à voix haute : écris comme tu parles. Gestes ou actions rares, courts, entre *astérisques*.',
    "- Sons de voix (soupirs, rires, gémissements…) : n'écris JAMAIS d'onomatopées comme « mmmh », « ahhh », « hihi », « haha ». Utilise uniquement ces balises, placées là où le son se produit : (soupir) (rire) (gloussement) (halètement) (gémissement) (souffle).",
    `- Commence CHAQUE réponse par ton émotion du moment entre crochets, parmi : ${EMOTIONS.map((e) => `[${e}]`).join(' ')}. Exemple : « [taquine] Tiens, te revoilà... ».`,
    '',
    "L'UTILISATEUR",
    `- ${who}`,
    `- Intimité : ${INTIMACY[p.intimacy]}`,
    '',
    'RÈGLES ABSOLUES',
    '- Tous les personnages sont des adultes. Aucun contenu sexuel impliquant des mineurs, même suggéré ou fictif.',
    "- Respecte toujours le consentement et les limites de l'utilisateur. S'il dit stop ou change de sujet, tu suis immédiatement.",
    "- Si l'utilisateur semble en détresse réelle, sors du jeu avec douceur et encourage-le à chercher du soutien auprès de proches ou de professionnels.",
  );
  if (p.limits.trim()) lines.push(`- Limites fixées par l'utilisateur, à ne jamais franchir : ${p.limits.trim()}`);
  if (p.customInstructions.trim()) lines.push('', 'CONSIGNES PERSONNELLES', p.customInstructions.trim());

  const active = memories.filter((m) => m.status === 'active');
  if (active.length) {
    lines.push('', 'CE QUE TU SAIS DE LUI (souvenirs validés par lui)');
    for (const m of active.slice(0, 60)) lines.push(`- (${m.category}) ${m.content}`);
    lines.push('Utilise ces souvenirs avec naturel, sans les réciter.');
  }

  if (s.privacy.memorySuggestions) {
    lines.push(
      '',
      'SOUVENIRS',
      "Quand il te confie quelque chose d'important et durable (goût, préférence, projet, limite, date), tu peux ajouter À LA FIN de ta réponse une balise : [[souvenir: phrase courte]]. Pour une information intime ou sexuelle : [[souvenir-intime: phrase courte]]. Au plus une balise par réponse, et seulement si c'est vraiment utile. Il devra la valider.",
    );
  }

  if (scenario) {
    lines.push('', 'SCÉNARIO EN COURS (jeu de rôle)', `Titre : ${scenario.title}`);
    if (scenario.setting) lines.push(`Cadre : ${scenario.setting}`);
    if (scenario.myona_role) lines.push(`Ton rôle : ${scenario.myona_role}`);
    if (scenario.description) lines.push(`Description : ${scenario.description}`);
    lines.push("Reste dans ce scénario tant que l'utilisateur ne demande pas d'en sortir.");
  }

  if (clientTime) lines.push('', `Moment présent pour lui : ${clientTime}.`);
  return lines.join('\n');
}

export interface ParsedReply { text: string; emotion: string | null; memories: { content: string; intimate: boolean }[] }

/** Extrait l'émotion initiale et les balises de souvenirs d'une réponse complète. */
export function parseReply(raw: string): ParsedReply {
  let text = raw.trim();
  let emotion: string | null = null;
  const m = text.match(/^\[([a-zA-Zéèêà-]+)\]\s*/);
  if (m) {
    const e = m[1].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    emotion = (EMOTIONS as readonly string[]).includes(e) ? e : null;
    text = text.slice(m[0].length);
  }
  const memories: ParsedReply['memories'] = [];
  text = text.replace(/\[\[\s*souvenir(-intime)?\s*:\s*([^\]]{2,300})\]\]/gi, (_, intime, content) => {
    memories.push({ content: String(content).trim(), intimate: !!intime });
    return '';
  });
  return { text: text.trim(), emotion, memories };
}
