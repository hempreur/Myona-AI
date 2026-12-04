import { Hono } from 'hono';
import type { AppEnv } from '../env';
import type { Memory, Scenario } from '../../shared/types';
import { getAllSettings } from '../settings';
import { buildSystemPrompt, parseReply } from '../persona';
import { LLMError, streamChat, type ChatMessage } from '../llm/provider';
import { newId, now, str } from '../util';

export const chatRoutes = new Hono<AppEnv>();

const MAX_HISTORY_MSGS = 30;
const MAX_HISTORY_CHARS = 14000;

function trimHistory(msgs: ChatMessage[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  let total = 0;
  for (let i = msgs.length - 1; i >= 0 && out.length < MAX_HISTORY_MSGS; i--) {
    total += msgs[i].content.length;
    if (total > MAX_HISTORY_CHARS && out.length > 2) break;
    out.unshift(msgs[i]);
  }
  return out;
}

/**
 * POST /api/chat — réponse de Myona en streaming (Server-Sent Events).
 * Événements : meta {conversationId}, delta {t}, done {emotion, memories, messageId}, error {message}
 */
chatRoutes.post('/', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const userText = str(body.message, 4000).trim();
  if (!userText) return c.json({ error: 'Message vide.' }, 400);

  const db = c.env.DB;
  const settings = await getAllSettings(db);
  if (!settings.profile.adultConfirmed) return c.json({ error: 'Confirmez votre majorité dans la configuration initiale.' }, 403);
  const persist = settings.privacy.saveHistory;

  let conversationId = str(body.conversationId, 64) || null;
  let scenarioId = str(body.scenarioId, 64) || null;
  let history: ChatMessage[] = [];

  if (persist) {
    if (conversationId) {
      const conv = await db.prepare('SELECT id, scenario_id FROM conversations WHERE id = ?').bind(conversationId).first<{ id: string; scenario_id: string | null }>();
      if (!conv) return c.json({ error: 'Conversation introuvable.' }, 404);
      scenarioId = conv.scenario_id;
      const { results } = await db.prepare('SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT ?')
        .bind(conversationId, MAX_HISTORY_MSGS).all<ChatMessage>();
      history = (results ?? []).reverse();
    } else {
      conversationId = newId();
      const t = now();
      await db.prepare('INSERT INTO conversations (id, title, scenario_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
        .bind(conversationId, userText.slice(0, 60), scenarioId, t, t).run();
    }
  } else {
    // Mode éphémère : l'historique vient du navigateur et rien n'est écrit en base.
    const h = Array.isArray(body.history) ? body.history : [];
    history = h
      .filter((m: any) => (m?.role === 'user' || m?.role === 'assistant') && typeof m?.content === 'string')
      .map((m: any) => ({ role: m.role, content: String(m.content).slice(0, 4000) }));
    conversationId = null;
  }

  const [{ results: mems }, scenario] = await Promise.all([
    db.prepare("SELECT * FROM memories WHERE status = 'active' ORDER BY updated_at DESC LIMIT 60").all<Memory>(),
    scenarioId ? db.prepare('SELECT * FROM scenarios WHERE id = ?').bind(scenarioId).first<Scenario>() : Promise.resolve(null),
  ]);

  const system = buildSystemPrompt(settings, mems ?? [], scenario, str(body.clientTime, 80) || undefined);
  const messages: ChatMessage[] = [{ role: 'system', content: system }, ...trimHistory(history), { role: 'user', content: userText }];

  const userMsgId = newId();
  if (persist && conversationId) {
    await db.prepare('INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(userMsgId, conversationId, 'user', userText, now()).run();
  }

  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const enc = new TextEncoder();
  let clientGone = false;
  const send = async (event: string, data: unknown) => {
    if (clientGone) return;
    try { await writer.write(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)); } catch { clientGone = true; }
  };

  const appUrl = new URL(c.req.url).origin;
  const pump = (async () => {
    await send('meta', { conversationId });
    let raw = '';
    try {
      for await (const delta of streamChat(c.env, { messages, settings: settings.model, allowTraining: settings.privacy.allowTrainingProviders, appUrl })) {
        raw += delta;
        await send('delta', { t: delta });
      }
      const parsed = parseReply(raw);
      if (!parsed.text) throw new LLMError('Le modèle a renvoyé une réponse vide. Réessayez ou changez de modèle.');

      const suggestions: { id: string; content: string; intimate: boolean }[] = [];
      let messageId: string | null = null;
      if (persist && conversationId) {
        messageId = newId();
        const t = now();
        await db.batch([
          db.prepare('INSERT INTO messages (id, conversation_id, role, content, emotion, created_at) VALUES (?, ?, ?, ?, ?, ?)')
            .bind(messageId, conversationId, 'assistant', parsed.text, parsed.emotion, t),
          db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').bind(t, conversationId),
        ]);
      }
      if (settings.privacy.memorySuggestions) {
        for (const m of parsed.memories.slice(0, 1)) {
          // Un souvenir intime n'est JAMAIS écrit si l'utilisateur ne l'a pas autorisé.
          if (m.intimate && !settings.privacy.allowIntimateMemories) continue;
          const dup = await db.prepare('SELECT 1 FROM memories WHERE lower(content) = lower(?) LIMIT 1').bind(m.content).first();
          if (dup) continue;
          const id = newId();
          const t = now();
          await db.prepare("INSERT INTO memories (id, category, content, intimate, status, source, created_at, updated_at) VALUES (?, ?, ?, ?, 'pending', 'suggestion', ?, ?)")
            .bind(id, m.intimate ? 'intime' : 'general', m.content, m.intimate ? 1 : 0, t, t).run();
          suggestions.push({ id, content: m.content, intimate: m.intimate });
        }
      }
      await send('done', { text: parsed.text, emotion: parsed.emotion, memories: suggestions, messageId });
    } catch (e) {
      const message = e instanceof LLMError ? e.message : `Erreur inattendue : ${(e as Error).message}`;
      // Le message de l'utilisateur reste enregistré : il pourra réessayer.
      await send('error', { message });
    } finally {
      try { await writer.close(); } catch { /* client parti */ }
    }
  })();
  c.executionCtx.waitUntil(pump);

  return new Response(readable, {
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' },
  });
});

/** POST /api/chat/start — démarre une conversation de scénario avec sa réplique d'ouverture (sans appel au modèle). */
chatRoutes.post('/start', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const scenarioId = str(body.scenarioId, 64);
  const db = c.env.DB;
  const sc = await db.prepare('SELECT * FROM scenarios WHERE id = ?').bind(scenarioId).first<Scenario>();
  if (!sc) return c.json({ error: 'Scénario introuvable.' }, 404);
  const settings = await getAllSettings(db);
  if (!settings.privacy.saveHistory) return c.json({ conversationId: null, scenario: sc, opening: sc.opening });
  const id = newId();
  const t = now();
  const stmts = [db.prepare('INSERT INTO conversations (id, title, scenario_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').bind(id, sc.title, sc.id, t, t)];
  if (sc.opening.trim()) {
    stmts.push(db.prepare("INSERT INTO messages (id, conversation_id, role, content, emotion, created_at) VALUES (?, ?, 'assistant', ?, 'seduisante', ?)").bind(newId(), id, sc.opening.trim(), t));
  }
  await db.batch(stmts);
  return c.json({ conversationId: id, scenario: sc, opening: sc.opening });
});
