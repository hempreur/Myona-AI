import type { Env } from '../env';

export interface ModelInfo { id: string; name: string; context: number; free: boolean; reasoning: boolean }

let cache: { at: number; list: ModelInfo[] } | null = null;
const TTL = 15 * 60 * 1000;

/** Liste publique des modèles OpenRouter (aucune clé nécessaire), mise en cache 15 min. */
export async function listOpenRouterModels(env: Env): Promise<ModelInfo[]> {
  if (cache && Date.now() - cache.at < TTL) return cache.list;
  const base = (env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1').replace(/\/$/, '');
  const res = await fetch(`${base}/models`);
  if (!res.ok) throw new Error(`OpenRouter /models a répondu ${res.status}`);
  const j = (await res.json()) as { data?: any[] };
  const list: ModelInfo[] = (j.data ?? [])
    .filter((m) => {
      const out: string[] = m.architecture?.output_modalities ?? ['text'];
      return out.includes('text');
    })
    .map((m) => ({
      id: String(m.id),
      name: String(m.name ?? m.id),
      context: Number(m.context_length ?? 0),
      free: String(m.id).endsWith(':free'),
      // modèle qui « réfléchit » avant de répondre (consomme du budget de jetons)
      reasoning: Array.isArray(m.supported_parameters) && m.supported_parameters.includes('reasoning'),
    }));
  cache = { at: Date.now(), list };
  return list;
}

// Modèles réputés peu restrictifs pour une compagne adulte, puis grandes familles conversationnelles.
const UNCENSORED = /(venice|dolphin|uncensored|abliterated|hermes)/i;
const PREFERRED = /(llama|mistral|qwen|deepseek|gemma|glm|kimi|nemotron)/i;
const rank = (m: ModelInfo) => (UNCENSORED.test(m.id) ? 4 : 0) + (m.reasoning ? 0 : 2) + (PREFERRED.test(m.id) ? 1 : 0);

/** Choisit jusqu'à 3 modèles gratuits conversationnels (le premier + 2 secours). */
export async function pickFreeModels(env: Env): Promise<string[]> {
  const list = await listOpenRouterModels(env);
  return list
    .filter((m) => m.free && m.context >= 8000 && !/(coder|code|toolcall|vision|embed|guard)/i.test(m.id))
    .sort((a, b) => rank(b) - rank(a) || b.context - a.context)
    .slice(0, 3)
    .map((m) => m.id);
}

/** Le modèle « réfléchit »-il avant de répondre ? (inconnu -> false) */
export async function isReasoningModel(env: Env, id: string): Promise<boolean> {
  try {
    return (await listOpenRouterModels(env)).some((m) => m.id === id && m.reasoning);
  } catch {
    return false;
  }
}
