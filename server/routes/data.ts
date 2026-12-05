import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { getAllSettings, isSettingsKey, putSettings } from '../settings';
import { listOpenRouterModels } from '../llm/models';
import { bool, newId, now, str, toBase64 } from '../util';

export const dataRoutes = new Hono<AppEnv>();

/* ---------- Réglages ---------- */
dataRoutes.get('/settings', async (c) => c.json(await getAllSettings(c.env.DB)));

dataRoutes.put('/settings/:key', async (c) => {
  const key = c.req.param('key');
  if (!isSettingsKey(key)) return c.json({ error: 'Réglage inconnu.' }, 400);
  const value = await c.req.json().catch(() => null);
  return c.json(await putSettings(c.env.DB, key, value));
});

/* ---------- Modèles ---------- */
dataRoutes.get('/models', async (c) => {
  try {
    const list = await listOpenRouterModels(c.env);
    return c.json({ models: list.filter((m) => m.free), configured: { openrouter: !!c.env.OPENROUTER_API_KEY, custom: !!c.env.CUSTOM_LLM_BASE_URL } });
  } catch (e) {
    return c.json({ models: [], error: (e as Error).message, configured: { openrouter: !!c.env.OPENROUTER_API_KEY, custom: !!c.env.CUSTOM_LLM_BASE_URL } });
  }
});

/* ---------- Conversations ---------- */
dataRoutes.get('/conversations', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT c.*, (SELECT content FROM messages m WHERE m.conversation_id = c.id ORDER BY created_at DESC LIMIT 1) AS last,
            (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS count
     FROM conversations c ORDER BY updated_at DESC LIMIT 200`,
  ).all();
  return c.json(results ?? []);
});

dataRoutes.get('/conversations/:id', async (c) => {
  const id = c.req.param('id');
  const conv = await c.env.DB.prepare('SELECT * FROM conversations WHERE id = ?').bind(id).first();
  if (!conv) return c.json({ error: 'Introuvable.' }, 404);
  const { results } = await c.env.DB.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC').bind(id).all();
  return c.json({ conversation: conv, messages: results ?? [] });
});

dataRoutes.patch('/conversations/:id', async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const title = str(b.title, 80).trim();
  if (!title) return c.json({ error: 'Titre vide.' }, 400);
  await c.env.DB.prepare('UPDATE conversations SET title = ? WHERE id = ?').bind(title, c.req.param('id')).run();
  return c.json({ ok: true });
});

dataRoutes.delete('/conversations/:id', async (c) => {
  const id = c.req.param('id');
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM messages WHERE conversation_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM conversations WHERE id = ?').bind(id),
  ]);
  return c.json({ ok: true });
});

dataRoutes.delete('/messages/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM messages WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

/* ---------- Mémoire ---------- */
const CATEGORIES = ['preference', 'gout', 'limite', 'fait', 'moment', 'intime', 'general'];

dataRoutes.get('/memories', async (c) => {
  const { results } = await c.env.DB.prepare("SELECT * FROM memories ORDER BY status = 'pending' DESC, updated_at DESC").all();
  return c.json(results ?? []);
});

dataRoutes.post('/memories', async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const content = str(b.content, 500).trim();
  if (!content) return c.json({ error: 'Souvenir vide.' }, 400);
  const category = CATEGORIES.includes(String(b.category)) ? String(b.category) : 'general';
  const intimate = bool(b.intimate, category === 'intime');
  const settings = await getAllSettings(c.env.DB);
  if (intimate && !settings.privacy.allowIntimateMemories) {
    return c.json({ error: "L'enregistrement de souvenirs intimes est désactivé (Confidentialité)." }, 403);
  }
  const id = newId();
  const t = now();
  await c.env.DB.prepare("INSERT INTO memories (id, category, content, intimate, status, source, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', 'user', ?, ?)")
    .bind(id, category, content, intimate ? 1 : 0, t, t).run();
  return c.json({ id });
});

dataRoutes.patch('/memories/:id', async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = c.req.param('id');
  const cur = await c.env.DB.prepare('SELECT * FROM memories WHERE id = ?').bind(id).first<{ content: string; category: string; intimate: number; status: string }>();
  if (!cur) return c.json({ error: 'Introuvable.' }, 404);
  const content = b.content !== undefined ? str(b.content, 500).trim() : cur.content;
  const category = b.category !== undefined && CATEGORIES.includes(String(b.category)) ? String(b.category) : cur.category;
  const intimate = b.intimate !== undefined ? (bool(b.intimate, false) ? 1 : 0) : cur.intimate;
  const status = b.status === 'active' || b.status === 'pending' ? b.status : cur.status;
  if (!content) return c.json({ error: 'Souvenir vide.' }, 400);
  await c.env.DB.prepare('UPDATE memories SET content = ?, category = ?, intimate = ?, status = ?, updated_at = ? WHERE id = ?')
    .bind(content, category, intimate, status, now(), id).run();
  return c.json({ ok: true });
});

dataRoutes.delete('/memories/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM memories WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

/* ---------- Scénarios ---------- */
function scenarioFields(b: Record<string, unknown>) {
  return {
    title: str(b.title, 80).trim(),
    description: str(b.description, 1500),
    setting: str(b.setting, 1000),
    myona_role: str(b.myona_role, 1000),
    opening: str(b.opening, 1500),
  };
}

dataRoutes.get('/scenarios', async (c) => {
  const { results } = await c.env.DB.prepare('SELECT * FROM scenarios ORDER BY updated_at DESC').all();
  return c.json(results ?? []);
});

dataRoutes.post('/scenarios', async (c) => {
  const f = scenarioFields((await c.req.json().catch(() => ({}))) as Record<string, unknown>);
  if (!f.title) return c.json({ error: 'Titre requis.' }, 400);
  const id = newId();
  const t = now();
  await c.env.DB.prepare('INSERT INTO scenarios (id, title, description, setting, myona_role, opening, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, f.title, f.description, f.setting, f.myona_role, f.opening, t, t).run();
  return c.json({ id });
});

dataRoutes.put('/scenarios/:id', async (c) => {
  const f = scenarioFields((await c.req.json().catch(() => ({}))) as Record<string, unknown>);
  if (!f.title) return c.json({ error: 'Titre requis.' }, 400);
  await c.env.DB.prepare('UPDATE scenarios SET title = ?, description = ?, setting = ?, myona_role = ?, opening = ?, updated_at = ? WHERE id = ?')
    .bind(f.title, f.description, f.setting, f.myona_role, f.opening, now(), c.req.param('id')).run();
  return c.json({ ok: true });
});

dataRoutes.delete('/scenarios/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM scenarios WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});

/* ---------- Avatar (image privée, servie uniquement aux sessions authentifiées) ---------- */
const MAX_AVATAR = 1_900_000; // limite D1 : 2 Mo par ligne

dataRoutes.get('/avatar', async (c) => {
  const row = await c.env.DB.prepare('SELECT mime, data, updated_at FROM avatar WHERE id = 1').first<{ mime: string; data: ArrayBuffer | number[]; updated_at: number }>();
  if (!row) return c.json({ error: 'Aucune image.' }, 404);
  // D1 renvoie les BLOB sous forme de tableau d'octets
  const bytes = row.data instanceof ArrayBuffer ? new Uint8Array(row.data) : new Uint8Array(row.data);
  return new Response(bytes, { headers: { 'Content-Type': row.mime, 'Cache-Control': 'private, max-age=3600', ETag: `"${row.updated_at}"` } });
});

dataRoutes.put('/avatar', async (c) => {
  const mime = (c.req.header('Content-Type') ?? '').split(';')[0];
  if (!['image/webp', 'image/png', 'image/jpeg'].includes(mime)) return c.json({ error: 'Format accepté : WebP, PNG ou JPEG.' }, 415);
  const buf = await c.req.arrayBuffer();
  if (buf.byteLength > MAX_AVATAR) return c.json({ error: 'Image trop lourde (1,9 Mo maximum).' }, 413);
  await c.env.DB.prepare('INSERT INTO avatar (id, mime, data, updated_at) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_at = excluded.updated_at')
    .bind(mime, buf, now()).run();
  return c.json({ ok: true });
});

dataRoutes.delete('/avatar', async (c) => {
  await c.env.DB.prepare('DELETE FROM avatar WHERE id = 1').run();
  return c.json({ ok: true });
});

/* ---------- Reconnaissance vocale de secours (Workers AI Whisper) ---------- */
dataRoutes.post('/stt', async (c) => {
  if (!c.env.AI) return c.json({ error: 'Workers AI non disponible.' }, 503);
  const buf = new Uint8Array(await c.req.arrayBuffer());
  if (!buf.byteLength) return c.json({ error: 'Audio vide.' }, 400);
  if (buf.byteLength > 4_000_000) return c.json({ error: 'Audio trop long.' }, 413);
  try {
    const r = (await c.env.AI.run('@cf/openai/whisper-large-v3-turbo' as any, { audio: toBase64(buf), language: 'fr', vad_filter: true } as any)) as { text?: string };
    return c.json({ text: (r?.text ?? '').trim() });
  } catch (e) {
    return c.json({ error: `Transcription impossible : ${(e as Error).message}` }, 502);
  }
});

/* ---------- Confidentialité ---------- */
dataRoutes.get('/privacy/stats', async (c) => {
  const q = (sql: string) => c.env.DB.prepare(sql).first<{ n: number }>().then((r) => r?.n ?? 0);
  const [conversations, messages, memories, scenarios, sessions, avatar] = await Promise.all([
    q('SELECT COUNT(*) AS n FROM conversations'), q('SELECT COUNT(*) AS n FROM messages'), q('SELECT COUNT(*) AS n FROM memories'),
    q('SELECT COUNT(*) AS n FROM scenarios'), q('SELECT COUNT(*) AS n FROM sessions'), q('SELECT COUNT(*) AS n FROM avatar'),
  ]);
  return c.json({ conversations, messages, memories, scenarios, sessions, avatar });
});

dataRoutes.get('/export', async (c) => {
  const all = async (sql: string) => (await c.env.DB.prepare(sql).all()).results ?? [];
  const data = {
    exported_at: new Date().toISOString(),
    settings: await getAllSettings(c.env.DB),
    conversations: await all('SELECT * FROM conversations'),
    messages: await all('SELECT * FROM messages ORDER BY created_at'),
    memories: await all('SELECT * FROM memories'),
    scenarios: await all('SELECT * FROM scenarios'),
  };
  return new Response(JSON.stringify(data, null, 2), {
    headers: { 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="myona-export.json"', 'Cache-Control': 'no-store' },
  });
});

dataRoutes.post('/privacy/delete-history', async (c) => {
  await c.env.DB.batch([c.env.DB.prepare('DELETE FROM messages'), c.env.DB.prepare('DELETE FROM conversations')]);
  return c.json({ ok: true });
});

dataRoutes.post('/privacy/logout-all', async (c) => {
  await c.env.DB.prepare('DELETE FROM sessions').run();
  return c.json({ ok: true });
});

/** Effacement complet : tout est supprimé, y compris les sessions (déconnexion). */
dataRoutes.post('/privacy/wipe', async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  if (b.confirm !== 'EFFACER') return c.json({ error: 'Tapez EFFACER pour confirmer.' }, 400);
  const db = c.env.DB;
  await ensureSounds(db);
  await db.batch(['messages', 'conversations', 'memories', 'scenarios', 'settings', 'avatar', 'sounds', 'sessions'].map((t) => db.prepare(`DELETE FROM ${t}`)));
  return c.json({ ok: true });
});

/* ---------- Sons non verbaux importés (soupir, gémissement, rire…) ---------- */
const SOUND_TAGS = ['soupir', 'rire', 'gloussement', 'halètement', 'gémissement', 'souffle'];
const MAX_SOUND = 1_000_000;
const SOUND_MIME = ['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/ogg', 'audio/webm', 'audio/mp4', 'audio/aac', 'audio/x-m4a'];

// Table créée à la volée : aucune migration manuelle nécessaire.
async function ensureSounds(db: D1Database) {
  await db.prepare('CREATE TABLE IF NOT EXISTS sounds (id TEXT PRIMARY KEY, tag TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, data BLOB NOT NULL, created_at INTEGER NOT NULL)').run();
}

dataRoutes.get('/sounds', async (c) => {
  await ensureSounds(c.env.DB);
  const { results } = await c.env.DB.prepare('SELECT id, tag, name, length(data) AS size FROM sounds ORDER BY tag, created_at').all();
  return c.json(results ?? []);
});

dataRoutes.get('/sounds/:id', async (c) => {
  await ensureSounds(c.env.DB);
  const row = await c.env.DB.prepare('SELECT mime, data FROM sounds WHERE id = ?').bind(c.req.param('id')).first<{ mime: string; data: ArrayBuffer | number[] }>();
  if (!row) return c.json({ error: 'Introuvable.' }, 404);
  const bytes = row.data instanceof ArrayBuffer ? new Uint8Array(row.data) : new Uint8Array(row.data);
  return new Response(bytes, { headers: { 'Content-Type': row.mime, 'Cache-Control': 'private, max-age=86400' } });
});

dataRoutes.post('/sounds', async (c) => {
  await ensureSounds(c.env.DB);
  const tag = c.req.query('tag') ?? '';
  const name = (c.req.query('name') ?? 'son').slice(0, 80);
  const mime = (c.req.header('Content-Type') ?? '').split(';')[0];
  if (!SOUND_TAGS.includes(tag)) return c.json({ error: 'Type de son inconnu.' }, 400);
  if (!SOUND_MIME.includes(mime)) return c.json({ error: 'Format audio accepté : MP3, WAV, OGG, WebM, M4A.' }, 415);
  const buf = await c.req.arrayBuffer();
  if (!buf.byteLength) return c.json({ error: 'Fichier vide.' }, 400);
  if (buf.byteLength > MAX_SOUND) return c.json({ error: 'Fichier trop lourd (1 Mo maximum, quelques secondes suffisent).' }, 413);
  const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM sounds WHERE tag = ?').bind(tag).first<{ n: number }>();
  if ((n?.n ?? 0) >= 5) return c.json({ error: '5 extraits maximum par son.' }, 400);
  const id = newId();
  await c.env.DB.prepare('INSERT INTO sounds (id, tag, name, mime, data, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, tag, name, mime, buf, now()).run();
  return c.json({ id });
});

dataRoutes.delete('/sounds/:id', async (c) => {
  await ensureSounds(c.env.DB);
  await c.env.DB.prepare('DELETE FROM sounds WHERE id = ?').bind(c.req.param('id')).run();
  return c.json({ ok: true });
});
