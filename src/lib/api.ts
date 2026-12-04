// Client HTTP : cookie de session HttpOnly + en-tête anti-CSRF. Aucune clé côté navigateur.

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };

async function raw(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('X-Myona', '1');
  const res = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  if (res.status === 401 && !path.startsWith('/api/auth/')) onUnauthorized();
  return res;
}

async function json<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && typeof init.body === 'string') headers.set('Content-Type', 'application/json');
  const res = await raw(path, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((data as any).error ?? `Erreur ${res.status}`, res.status);
  return data as T;
}

export const api = {
  raw,
  get: <T>(p: string) => json<T>(p),
  post: <T>(p: string, body?: unknown) => json<T>(p, { method: 'POST', body: JSON.stringify(body ?? {}) }),
  put: <T>(p: string, body?: unknown) => json<T>(p, { method: 'PUT', body: JSON.stringify(body ?? {}) }),
  patch: <T>(p: string, body?: unknown) => json<T>(p, { method: 'PATCH', body: JSON.stringify(body ?? {}) }),
  del: <T>(p: string) => json<T>(p, { method: 'DELETE' }),
};

export interface ChatDone { text: string; emotion: string | null; memories: { id: string; content: string; intimate: boolean }[]; messageId: string | null }

export interface ChatHandlers {
  onMeta?: (d: { conversationId: string | null }) => void;
  onDelta?: (t: string) => void;
  onDone?: (d: ChatDone) => void;
  onError?: (message: string) => void;
}

/** Envoie un message et lit la réponse SSE au fil de l'eau. */
export async function streamChat(body: Record<string, unknown>, h: ChatHandlers, signal?: AbortSignal): Promise<void> {
  let res: Response;
  try {
    res = await raw('/api/chat', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' }, signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') return;
    h.onError?.('Connexion impossible avec le serveur.');
    return;
  }
  if (!res.ok || !res.body) {
    const j = await res.json().catch(() => ({}));
    h.onError?.((j as any).error ?? `Erreur ${res.status}`);
    return;
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  let gotEnd = false;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      let idx: number;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        let event = 'message';
        let data = '';
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) data += line.slice(5).trim();
        }
        if (!data) continue;
        const d = JSON.parse(data);
        if (event === 'meta') h.onMeta?.(d);
        else if (event === 'delta') h.onDelta?.(d.t);
        else if (event === 'done') { gotEnd = true; h.onDone?.(d); }
        else if (event === 'error') { gotEnd = true; h.onError?.(d.message); }
      }
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') return;
  }
  if (!gotEnd && !signal?.aborted) h.onError?.('La réponse a été interrompue.');
}
