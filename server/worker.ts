// Point d'entrée Cloudflare Workers : /api/* -> API Hono, le reste -> fichiers statiques (dist).
import { app } from './app';
import type { Env } from './env';

interface WorkerEnv extends Env { ASSETS: Fetcher }

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return app.fetch(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<WorkerEnv>;
