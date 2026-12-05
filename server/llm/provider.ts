// Couche LLM interchangeable : tout fournisseur exposant l'API « chat completions »
// compatible OpenAI (OpenRouter, Ollama, LM Studio, vLLM, Groq...) fonctionne.

import type { Env } from '../env';
import type { ModelSettings } from '../../shared/types';
import { isReasoningModel, pickFreeModels } from './models';

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }

export interface StreamOptions {
  messages: ChatMessage[];
  settings: ModelSettings;
  allowTraining: boolean;
  signal?: AbortSignal;
  appUrl: string;
}

export class LLMError extends Error {
  constructor(message: string, public status = 502) { super(message); }
}

interface ProviderConfig { baseUrl: string; apiKey: string; isOpenRouter: boolean }

function config(env: Env, provider: ModelSettings['provider']): ProviderConfig {
  if (provider === 'custom') {
    const baseUrl = env.CUSTOM_LLM_BASE_URL;
    if (!baseUrl) throw new LLMError('Fournisseur personnalisé non configuré (CUSTOM_LLM_BASE_URL manquant).', 503);
    return { baseUrl: baseUrl.replace(/\/$/, ''), apiKey: env.CUSTOM_LLM_API_KEY ?? '', isOpenRouter: false };
  }
  if (!env.OPENROUTER_API_KEY) throw new LLMError('Clé OpenRouter absente : ajoutez le secret OPENROUTER_API_KEY.', 503);
  return { baseUrl: (env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1').replace(/\/$/, ''), apiKey: env.OPENROUTER_API_KEY, isOpenRouter: true };
}

function explain(status: number, raw: string, cfg: ProviderConfig, allowTraining: boolean): string {
  let msg = raw;
  try {
    const j = JSON.parse(raw);
    msg = j?.error?.message ?? j?.message ?? raw;
  } catch { /* texte brut */ }
  msg = String(msg).slice(0, 300);
  if (status === 401) return 'Clé API refusée par le fournisseur. Vérifiez le secret configuré.';
  if (status === 402) return 'Le fournisseur demande des crédits pour ce modèle. Choisissez un modèle gratuit (:free) dans Réglages › Modèle IA.';
  if (status === 429) return 'Quota gratuit atteint (OpenRouter : 50 requêtes/jour et 20/min sur les modèles :free) ou modèle saturé. Réessayez plus tard ou changez de modèle.';
  if (cfg.isOpenRouter && !allowTraining && /data policy|no endpoints|guardrail|privacy/i.test(msg)) {
    return "Aucun fournisseur de ce modèle ne respecte la règle « pas de conservation ni d'entraînement ». Choisissez un autre modèle gratuit, ou assouplissez cette règle dans Confidentialité (déconseillé).";
  }
  if (status === 404) return `Modèle introuvable ou indisponible : ${msg}`;
  return `Erreur du fournisseur (${status}) : ${msg}`;
}

/** Lance une génération en streaming et renvoie un itérateur de fragments de texte. */
export async function* streamChat(env: Env, opts: StreamOptions): AsyncGenerator<string> {
  const { settings } = opts;
  const cfg = config(env, settings.provider);

  let model = settings.model;
  let fallbacks = settings.fallbacks;
  if (cfg.isOpenRouter && !model) {
    const picked = await pickFreeModels(env);
    if (!picked.length) throw new LLMError('Aucun modèle gratuit disponible sur OpenRouter pour le moment.', 503);
    [model, ...fallbacks] = picked;
  }
  if (!model) throw new LLMError('Aucun modèle choisi (Réglages › Modèle IA).', 400);

  const body: Record<string, unknown> = {
    model,
    messages: opts.messages,
    stream: true,
    temperature: settings.temperature,
    max_tokens: settings.maxTokens,
  };
  if (cfg.isOpenRouter) {
    // Les modèles qui réfléchissent partagent la limite de jetons entre réflexion et réponse :
    // réflexion minimale, masquée, et marge supplémentaire pour que la réponse ne soit jamais vide.
    const chain = [model, ...fallbacks];
    const reasons = await Promise.all(chain.map((m) => isReasoningModel(env, m)));
    if (reasons.some(Boolean)) {
      body.reasoning = { effort: 'low', exclude: true };
      body.max_tokens = settings.maxTokens + 2500;
    }
    const list = [model, ...fallbacks.filter((m) => m && m !== model)].slice(0, 3);
    if (list.length > 1) body.models = list; // routage de secours documenté par OpenRouter
    body.provider = { data_collection: opts.allowTraining ? 'allow' : 'deny' };
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
  if (cfg.isOpenRouter) {
    headers['HTTP-Referer'] = opts.appUrl;
    headers['X-Title'] = 'Myona';
  }

  let res: Response;
  try {
    res = await fetch(`${cfg.baseUrl}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(body), signal: opts.signal });
  } catch (e) {
    throw new LLMError(`Impossible de joindre le fournisseur LLM (${(e as Error).message}).`, 502);
  }
  if (!res.ok || !res.body) {
    throw new LLMError(explain(res.status, await res.text().catch(() => ''), cfg, opts.allowTraining), res.status === 429 ? 429 : 502);
  }

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  let produced = false;
  let finish: string | null = null;
  let usedModel = model;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith('data:')) continue; // commentaires SSE (« : OPENROUTER PROCESSING »)
      const data = line.slice(5).trim();
      if (data === '[DONE]') break;
      let j: any;
      try { j = JSON.parse(data); } catch { continue; }
      if (j.error) throw new LLMError(explain(j.error.code ?? 502, JSON.stringify(j), cfg, opts.allowTraining));
      if (j.model) usedModel = j.model;
      finish = j.choices?.[0]?.finish_reason ?? finish;
      const delta = j.choices?.[0]?.delta?.content;
      if (typeof delta === 'string' && delta) { produced = true; yield delta; }
    }
  }
  if (!produced) {
    throw new LLMError(
      finish === 'length'
        ? `Le modèle ${usedModel} a épuisé sa limite de jetons sans répondre. Augmentez « Longueur maximale » (Réglages › Modèle IA) ou choisissez un autre modèle.`
        : `Le modèle ${usedModel} a renvoyé une réponse vide${finish ? ` (${finish})` : ''}. Réessayez ou choisissez un autre modèle dans Réglages › Modèle IA.`,
    );
  }
}
