import { createContext, useContext, type ReactNode } from 'react';
import { useConversation, type ConversationApi } from './useConversation';

const Ctx = createContext<ConversationApi | null>(null);

export function ConversationProvider({ children }: { children: ReactNode }) {
  const conv = useConversation();
  return <Ctx.Provider value={conv}>{children}</Ctx.Provider>;
}

export function useConv() {
  const c = useContext(Ctx);
  if (!c) throw new Error('ConversationProvider manquant');
  return c;
}
