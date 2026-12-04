import { Hono } from 'hono';
import type { AppEnv } from './env';
import { authRoutes, requireAuth } from './auth';
import { chatRoutes } from './routes/chat';
import { dataRoutes } from './routes/data';

export const app = new Hono<AppEnv>().basePath('/api');

app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'no-referrer');
  if (!c.res.headers.get('Cache-Control')) c.header('Cache-Control', 'no-store');
});

app.get('/health', (c) => c.json({ ok: true }));
app.route('/auth', authRoutes);

// Tout le reste exige une session valide (déclaré AVANT les routes protégées).
app.use('*', async (c, next) => {
  if (c.req.path === '/api/health' || c.req.path.startsWith('/api/auth/')) return next();
  return requireAuth(c, next);
});
app.route('/chat', chatRoutes);
app.route('/', dataRoutes);

app.notFound((c) => c.json({ error: 'Route inconnue.' }, 404));
app.onError((err, c) => {
  console.error(err);
  return c.json({ error: 'Erreur serveur.' }, 500);
});
