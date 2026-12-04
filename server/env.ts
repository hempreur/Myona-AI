export interface Env {
  DB: D1Database;
  AI?: Ai;
  APP_PASSWORD?: string;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_BASE_URL?: string;
  LLM_PROVIDER?: string;
  CUSTOM_LLM_BASE_URL?: string;
  CUSTOM_LLM_API_KEY?: string;
}

export type AppEnv = { Bindings: Env };
