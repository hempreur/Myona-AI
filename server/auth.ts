import { Hono, type MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { AppEnv } from './env';
import { constantTimeEqual, now, randomToken, sha256Hex } from './util';

const COOKIE = 'myona_session';
const SESSION_MS = 30 * 24 * 3600 * 1000;
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;
const MIN_PASSWORD = 10;

function clientIp(req: Request): string {
  return req.headers.get('CF-Connecting-IP') ?? req.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ?? 'local';
}

function isSecure(req: Request) {
  return new URL(req.url).protocol === 'https:';
}

/** Vérifie la session (cookie HttpOnly) et protège contre le CSRF via un en-tête personnalisé. */
export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.header('X-Myona') !== '1') {
    return c.json({ error: 'Requête refusée (protection CSRF).' }, 403);
  }
  const token = getCookie(c, COOKIE);
  if (!token) return c.json({ error: 'Non authentifié.' }, 401);
  const hash = await sha256Hex(token);
  const row = await c.env.DB.prepare('SELECT expires_at FROM sessions WHERE token_hash = ?').bind(hash).first<{ expires_at: number }>();
  if (!row || row.expires_at < now()) {
    if (row) await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(hash).run();
    deleteCookie(c, COOKIE, { path: '/' });
    return c.json({ error: 'Session expirée.' }, 401);
  }
  await next();
};

export const authRoutes = new Hono<AppEnv>();

authRoutes.get('/me', async (c) => {
  const configured = (c.env.APP_PASSWORD ?? '').length >= MIN_PASSWORD;
  const token = getCookie(c, COOKIE);
  let authenticated = false;
  if (token) {
    const row = await c.env.DB.prepare('SELECT expires_at FROM sessions WHERE token_hash = ?')
      .bind(await sha256Hex(token))
      .first<{ expires_at: number }>();
    authenticated = !!row && row.expires_at > now();
  }
  return c.json({ authenticated, configured });
});

authRoutes.post('/login', async (c) => {
  if (c.req.header('X-Myona') !== '1') return c.json({ error: 'Requête refusée.' }, 403);
  const expected = c.env.APP_PASSWORD ?? '';
  if (expected.length < MIN_PASSWORD) {
    return c.json({ error: `Mot de passe non configuré côté serveur (secret APP_PASSWORD, ${MIN_PASSWORD} caractères minimum).` }, 503);
  }
  const ip = clientIp(c.req.raw);
  const db = c.env.DB;
  const t = now();
  const att = await db.prepare('SELECT failures, first_failure_at, locked_until FROM login_attempts WHERE ip = ?').bind(ip)
    .first<{ failures: number; first_failure_at: number; locked_until: number }>();
  if (att && att.locked_until > t) {
    const min = Math.ceil((att.locked_until - t) / 60000);
    return c.json({ error: `Trop de tentatives. Réessayez dans ${min} min.` }, 429);
  }

  let body: { password?: unknown };
  try { body = await c.req.json(); } catch { body = {}; }
  const given = typeof body.password === 'string' ? body.password : '';
  const ok = constantTimeEqual(await sha256Hex(given), await sha256Hex(expected));

  if (!ok) {
    const failures = att && t - att.first_failure_at < LOCK_MS ? att.failures + 1 : 1;
    const first = att && t - att.first_failure_at < LOCK_MS ? att.first_failure_at : t;
    const locked = failures >= MAX_FAILURES ? t + LOCK_MS : 0;
    await db.prepare('INSERT INTO login_attempts (ip, failures, first_failure_at, locked_until) VALUES (?, ?, ?, ?) ON CONFLICT(ip) DO UPDATE SET failures = excluded.failures, first_failure_at = excluded.first_failure_at, locked_until = excluded.locked_until')
      .bind(ip, failures, first, locked).run();
    await new Promise((r) => setTimeout(r, 600)); // ralentit la force brute
    return c.json({ error: 'Mot de passe incorrect.' }, 401);
  }

  await db.prepare('DELETE FROM login_attempts WHERE ip = ?').bind(ip).run();
  await db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(t).run();
  const token = randomToken();
  await db.prepare('INSERT INTO sessions (token_hash, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?)')
    .bind(await sha256Hex(token), t, t + SESSION_MS, (c.req.header('User-Agent') ?? '').slice(0, 200)).run();
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    secure: isSecure(c.req.raw),
    sameSite: 'Strict',
    path: '/',
    maxAge: SESSION_MS / 1000,
  });
  return c.json({ ok: true });
});

authRoutes.post('/logout', async (c) => {
  if (c.req.header('X-Myona') !== '1') return c.json({ error: 'Requête refusée.' }, 403);
  const token = getCookie(c, COOKIE);
  if (token) await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
  deleteCookie(c, COOKIE, { path: '/' });
  return c.json({ ok: true });
});
