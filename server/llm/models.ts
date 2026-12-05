import type { Env } from '../env';

export interface ModelInfo { id: string; name: string; context: number; free: boolean }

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
    }));
  cache = { at: Date.now(), list };
  return list;
}

// Modèles réputés peu restrictifs pour une compagne adulte, puis grandes familles conversationnelles.
const UNCENSORED = /(venice|dolphin|uncensored|abliterated|hermes)/i;
const PREFERRED = /(llama|mistral|qwen|deepseek|gemma|glm|kimi|nemotron)/i;
const rank = (id: string) => (UNCENSORED.test(id) ? 2 : PREFERRED.test(id) ? 1 : 0);

/** Choisit jusqu'à 3 modèles gratuits conversationnels (le premier + 2 secours). */
export async function pickFreeModels(env: Env): Promise<string[]> {
  const list = await listOpenRouterModels(env);
  return list
    .filter((m) => m.free && m.context >= 8000 && !/(coder|code|toolcall|vision|embed|guard)/i.test(m.id))
    .sort((a, b) => rank(b.id) - rank(a.id) || b.context - a.context)
    .slice(0, 3)
    .map((m) => m.id);
}
