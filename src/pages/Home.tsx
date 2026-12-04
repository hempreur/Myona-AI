import { useEffect, useRef, useState } from 'react';
import { useConv } from '../lib/ConversationContext';
import { useAvatar } from '../avatar/AvatarContext';
import { useSettings } from '../lib/settings';
import { EMOTION_LABEL } from '../lib/emotion';
import { Icon } from '../components/ui';
import { sttSupported } from '../voice/stt';
import { ttsSupported } from '../voice/tts';

const STATUS_TEXT = { idle: 'En ligne', listening: 'Je t’écoute…', thinking: 'Réfléchit…', speaking: 'Parle…' } as const;

export function Home({ onLock }: { onLock: () => void }) {
  const c = useConv();
  const { emotion } = useAvatar();
  const { settings } = useSettings();
  const [text, setText] = useState('');
  const [showChat, setShowChat] = useState(true);
  const listRef = useRef<HTMLDivElement>(null);
  const mood = EMOTION_LABEL[emotion];
  const busy = c.status === 'thinking' || c.status === 'speaking';
  const [, setTick] = useState(0);

  // anime la forme d'onde pendant l'écoute
  useEffect(() => {
    if (c.status !== 'listening') return;
    const id = window.setInterval(() => setTick((t) => t + 1), 90);
    return () => window.clearInterval(id);
  }, [c.status]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [c.messages, c.interim]);

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!text.trim()) return;
    c.send(text);
    setText('');
  };

  const greeting = settings.personality.userName ? `Hey ${settings.personality.userName}… ♡` : 'Hey toi… ♡';

  return (
    <div className="absolute inset-0 z-10 pointer-events-none">
      {/* Identité + humeur */}
      <div className="absolute left-3 top-3 sm:left-5 sm:top-5 flex flex-col gap-3 pointer-events-auto w-[min(260px,62vw)]">
        <div className="glass rounded-2xl px-4 py-3">
          <div className="flex items-center gap-3">
            <Icon name="heart" className="w-8 h-8 text-rose drop-shadow-[0_0_8px_rgba(255,79,179,0.9)]" />
            <div>
              <div className="font-[family-name:var(--font-script)] text-3xl leading-none text-white">Myona</div>
              <div className="text-xs text-white/60">Votre compagne virtuelle</div>
            </div>
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-white/70">
            <span className={`h-2 w-2 rounded-full ${c.status === 'idle' ? 'bg-emerald-400' : 'bg-rose animate-pulse'}`} />
            {STATUS_TEXT[c.status]}
          </div>
        </div>
        <div className="glass rounded-2xl px-4 py-3 hidden sm:block">
          <div className="text-xs text-white/60">Mon humeur</div>
          <div className="text-sm text-white flex items-center gap-1.5 mt-0.5"><Icon name="heart" className="w-3.5 h-3.5 text-rose" />{mood.label}</div>
          <div className="mt-2 h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div className="h-full rounded-full bg-gradient-to-r from-rose to-violet transition-all duration-700" style={{ width: `${mood.level}%` }} />
          </div>
        </div>
        {c.scenario && (
          <div className="glass rounded-2xl px-4 py-2 text-xs flex items-center justify-between gap-2">
            <span className="truncate"><span className="text-white/50">Scénario : </span>{c.scenario.title}</span>
            <button className="text-rose-soft hover:text-white shrink-0" onClick={c.newConversation}>Quitter</button>
          </div>
        )}
      </div>

      {/* Verrouillage */}
      <button onClick={onLock} title="Verrouiller l'application" className="pointer-events-auto absolute right-3 top-3 sm:right-5 sm:top-5 glass rounded-full px-4 py-2 text-sm flex items-center gap-2 hover:neon-ring transition">
        <Icon name="lock" className="w-4 h-4" /><span className="hidden sm:inline">Mode : Privé</span><span className="sm:hidden">Privé</span>
      </button>

      {/* Fil de discussion */}
      {showChat && (
        <div className="pointer-events-auto absolute right-3 sm:right-5 bottom-[178px] sm:bottom-[170px] top-auto sm:top-20 w-[calc(100%-24px)] sm:w-[380px] max-h-[36vh] sm:max-h-none flex flex-col">
          <div ref={listRef} className="flex-1 overflow-y-auto scroll-thin space-y-2 pr-1 [mask-image:linear-gradient(to_bottom,transparent,black_24px)]">
            {c.messages.length === 0 && (
              <div className="glass rounded-2xl rounded-bl-sm px-4 py-3 text-sm fade-up">{greeting}<br />Alors, on fait quoi ensemble aujourd'hui ? 😊</div>
            )}
            {c.messages.map((m) => (
              <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'} fade-up`}>
                <div className={`group max-w-[85%] rounded-2xl px-3.5 py-2 text-sm whitespace-pre-wrap ${m.role === 'user' ? 'bg-gradient-to-br from-rose/80 to-violet/80 text-white rounded-br-sm' : 'glass rounded-bl-sm'}`}>
                  {m.content || (m.streaming ? <span className="inline-flex gap-1">{[0, 1, 2].map((i) => <span key={i} className="typing-dot h-1.5 w-1.5 rounded-full bg-white" style={{ animationDelay: `${i * 0.15}s` }} />)}</span> : m.failed ? <span className="text-white/50 italic">Pas de réponse</span> : null)}
                  {m.role === 'assistant' && m.content && !m.streaming && ttsSupported && (
                    <button onClick={() => c.speakMessage(m.content)} className="ml-2 align-middle opacity-0 group-hover:opacity-70 hover:!opacity-100 transition" title="Réécouter"><Icon name="play" className="w-3.5 h-3.5 inline" /></button>
                  )}
                </div>
              </div>
            ))}
            {c.interim && <div className="flex justify-end"><div className="max-w-[85%] rounded-2xl px-3.5 py-2 text-sm bg-white/10 italic text-white/70">{c.interim}</div></div>}
          </div>
        </div>
      )}

      {/* Erreur */}
      {c.error && (
        <div className="pointer-events-auto absolute left-1/2 -translate-x-1/2 top-24 sm:top-5 w-[min(520px,92vw)] glass rounded-2xl border-red-400/40 px-4 py-3 text-sm flex items-start gap-3 fade-up">
          <span className="text-red-200 flex-1">{c.error}</span>
          <button className="btn-ghost !px-2 !py-1 text-xs" onClick={c.retry}>Réessayer</button>
          <button className="text-white/50 hover:text-white" onClick={() => c.setError(null)}><Icon name="x" className="w-4 h-4" /></button>
        </div>
      )}

      {/* Souvenirs proposés : rien n'est gardé sans validation */}
      {c.suggestions.length > 0 && (
        <div className="pointer-events-auto absolute left-3 sm:left-5 top-[118px] sm:top-auto sm:bottom-[170px] w-[min(340px,calc(100%-72px))] space-y-2 z-10">
          {c.suggestions.map((s) => (
            <div key={s.id} className="glass rounded-2xl px-4 py-3 text-sm fade-up">
              <div className="text-xs text-lilac/80 mb-1">Myona voudrait retenir {s.intimate && <span className="text-rose-soft">(intime)</span>}</div>
              <div className="text-white/90">« {s.content} »</div>
              <div className="flex gap-2 mt-2">
                <button className="btn-primary !py-1 text-xs" onClick={() => c.resolveSuggestion(s.id, true)}><Icon name="check" className="w-3.5 h-3.5" />Garder</button>
                <button className="btn-ghost !py-1 text-xs" onClick={() => c.resolveSuggestion(s.id, false)}>Oublier</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Commandes */}
      <div className="pointer-events-auto absolute left-3 right-3 sm:left-5 sm:right-auto sm:w-[min(620px,calc(100%-420px))] bottom-[84px] sm:bottom-[88px] flex items-center gap-3">
        <button
          onClick={() => (c.status === 'listening' ? c.interrupt() : c.listen())}
          disabled={!sttSupported || c.status === 'thinking'}
          title={sttSupported ? 'Parler à Myona' : 'Reconnaissance vocale indisponible'}
          className={`relative shrink-0 h-16 w-16 rounded-full flex items-center justify-center bg-gradient-to-br from-violet/60 to-rose/60 neon-ring transition active:scale-95 disabled:opacity-40 ${c.status === 'listening' ? 'pulse-ring' : ''}`}
        >
          <Icon name={c.status === 'listening' ? 'stop' : 'mic'} className="w-7 h-7" />
        </button>
        <form onSubmit={submit} className="glass flex-1 rounded-2xl flex items-center gap-2 pl-4 pr-2 py-2 min-w-0">
          {c.status === 'listening' ? (
            <div className="flex-1 flex items-center gap-[3px] h-9" aria-label="Niveau du micro">
              {Array.from({ length: 28 }).map((_, i) => (
                <span key={i} className="w-[3px] rounded-full bg-gradient-to-t from-violet to-rose transition-all duration-100" style={{ height: `${8 + Math.abs(Math.sin(i * 1.7 + Date.now() / 160)) * 26 * Math.max(0.15, c.micLevel)}px` }} />
              ))}
            </div>
          ) : (
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Parle-moi…" className="flex-1 min-w-0 bg-transparent outline-none text-sm placeholder-white/45 h-9" maxLength={4000} />
          )}
          {busy ? (
            <button type="button" onClick={c.interrupt} className="h-9 w-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center" title="Interrompre Myona"><Icon name="stop" className="w-4 h-4" /></button>
          ) : (
            <button type="submit" disabled={!text.trim() || c.status === 'listening'} className="h-9 w-9 rounded-xl bg-gradient-to-br from-rose to-violet flex items-center justify-center disabled:opacity-30" title="Envoyer"><Icon name="send" className="w-4 h-4" /></button>
          )}
        </form>
      </div>

      {/* Options rapides */}
      <div className="pointer-events-auto absolute right-3 sm:right-5 bottom-[88px] hidden sm:flex gap-2">
        <button onClick={() => c.setHandsFree(!c.handsFree)} disabled={!sttSupported} className={`glass rounded-full px-3 py-2 text-xs flex items-center gap-1.5 ${c.handsFree ? 'neon-ring text-white' : 'text-white/70'}`}>
          <Icon name="wave" className="w-4 h-4" /> Mains libres {c.handsFree ? 'activé' : ''}
        </button>
        <button onClick={() => setShowChat((v) => !v)} className="glass rounded-full px-3 py-2 text-xs text-white/70 flex items-center gap-1.5"><Icon name="chat" className="w-4 h-4" />{showChat ? 'Masquer' : 'Afficher'}</button>
        <button onClick={c.newConversation} className="glass rounded-full px-3 py-2 text-xs text-white/70 flex items-center gap-1.5"><Icon name="plus" className="w-4 h-4" />Nouvelle</button>
      </div>
      <div className="pointer-events-auto absolute right-3 top-16 flex sm:hidden flex-col gap-2">
        <button onClick={() => c.setHandsFree(!c.handsFree)} disabled={!sttSupported} className={`glass rounded-full h-10 w-10 flex items-center justify-center ${c.handsFree ? 'neon-ring' : ''}`} title="Mains libres"><Icon name="wave" className="w-4 h-4" /></button>
        <button onClick={() => setShowChat((v) => !v)} className="glass rounded-full h-10 w-10 flex items-center justify-center" title="Afficher / masquer la discussion"><Icon name="chat" className="w-4 h-4" /></button>
        <button onClick={c.newConversation} className="glass rounded-full h-10 w-10 flex items-center justify-center" title="Nouvelle conversation"><Icon name="plus" className="w-4 h-4" /></button>
      </div>
    </div>
  );
}
