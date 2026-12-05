import { useCallback, useEffect, useRef, useState } from 'react';
import { api, streamChat } from './api';
import { useSettings } from './settings';
import { useAvatar } from '../avatar/AvatarContext';
import { displayText, guessEmotion, normalizeEmotion } from './emotion';
import { SentenceSplitter, SpeechQueue, ttsSupported } from '../voice/tts';
import { listenOnce, sttSupported, VoiceActivityDetector } from '../voice/stt';
import type { Message, Scenario } from '../../shared/types';

export interface UiMessage { id: string; role: 'user' | 'assistant'; content: string; emotion?: string | null; streaming?: boolean; failed?: boolean }
export interface Suggestion { id: string; content: string; intimate: boolean }
export type Status = 'idle' | 'listening' | 'thinking' | 'speaking';

const CONV_KEY = 'myona.conversation';

export function useConversation() {
  const { settings } = useSettings();
  const avatar = useAvatar();
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(() => sessionStorage.getItem(CONV_KEY));
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [status, setStatus] = useState<Status>('idle');
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [handsFree, setHandsFreeState] = useState(false);
  const [micLevel, setMicLevel] = useState(0);

  const queue = useRef<SpeechQueue>(new SpeechQueue(settings.voice));
  const vad = useRef(new VoiceActivityDetector());
  const abortRef = useRef<AbortController | null>(null);
  const listenAbort = useRef<AbortController | null>(null);
  const handsFreeRef = useRef(false);
  const generating = useRef(false);
  const lastUserText = useRef('');
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const convRef = useRef(conversationId);
  convRef.current = conversationId;
  const scenarioRef = useRef(scenario);
  scenarioRef.current = scenario;

  useEffect(() => { queue.current.setSettings(settings.voice); }, [settings.voice]);

  // branche le lip-sync de la synthèse vocale sur l'avatar
  useEffect(() => {
    const q = queue.current;
    avatar.renderer.current?.controller.setMouthSource(() => q.mouthLevel());
    q.onVocal = (tag) => avatar.renderer.current?.controller.vocal(tag);
    q.onError = (msg) => setError(msg);
    q.onStateChange = (speaking) => {
      avatar.renderer.current?.controller.setSpeaking(speaking);
      if (speaking) setStatus('speaking');
      else if (!generating.current) setStatus((s) => (s === 'speaking' ? 'idle' : s));
    };
  }, [avatar.renderer, avatar.status]);

  useEffect(() => {
    if (conversationId) sessionStorage.setItem(CONV_KEY, conversationId);
    else sessionStorage.removeItem(CONV_KEY);
  }, [conversationId]);

  const loadConversation = useCallback(async (id: string) => {
    try {
      const r = await api.get<{ conversation: { id: string; scenario_id: string | null }; messages: Message[] }>(`/api/conversations/${id}`);
      setConversationId(id);
      setMessages(r.messages.map((m) => ({ id: m.id, role: m.role, content: m.content, emotion: m.emotion })));
      setScenario(r.conversation.scenario_id ? await api.get<Scenario[]>('/api/scenarios').then((l) => l.find((s) => s.id === r.conversation.scenario_id) ?? null) : null);
      const lastA = [...r.messages].reverse().find((m) => m.role === 'assistant');
      avatar.setEmotion(normalizeEmotion(lastA?.emotion) ?? 'neutre');
      setError(null);
    } catch {
      setConversationId(null);
      setMessages([]);
    }
  }, [avatar]);

  // reprise de la conversation en cours après un rechargement
  useEffect(() => {
    if (conversationId && settings.privacy.saveHistory) loadConversation(conversationId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopSpeaking = useCallback(() => {
    queue.current.cancel();
    vad.current.stop();
  }, []);

  const interrupt = useCallback(() => {
    stopSpeaking();
    abortRef.current?.abort();
    listenAbort.current?.abort();
    generating.current = false;
    setStatus('idle');
  }, [stopSpeaking]);

  const listenRef = useRef<() => Promise<void>>(async () => {});

  /** Démarre l'écoute de l'interruption vocale pendant que Myona parle. */
  const armBargeIn = useCallback(() => {
    const v = settingsRef.current.voice;
    if (!handsFreeRef.current || !v.bargeIn) return;
    vad.current.start(v.bargeInSensitivity, () => {
      queue.current.cancel();
      vad.current.stop();
      listenRef.current();
    }).catch(() => { /* micro indisponible : pas d'interruption vocale */ });
  }, []);

  const send = useCallback(async (text: string, opts: { speak?: boolean } = {}) => {
    const message = text.trim();
    if (!message || generating.current) return;
    stopSpeaking();
    setError(null);
    lastUserText.current = message;
    const speak = ttsSupported && (opts.speak || settingsRef.current.voice.autoSpeak || handsFreeRef.current);
    const userMsg: UiMessage = { id: `u-${Date.now()}`, role: 'user', content: message };
    const asstId = `a-${Date.now()}`;
    setMessages((m) => [...m, userMsg, { id: asstId, role: 'assistant', content: '', streaming: true }]);
    setStatus('thinking');
    generating.current = true;

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const splitter = new SentenceSplitter();
    let raw = '';
    let emotionSet = false;
    let spoke = false;
    let vadArmed = false;
    const speakChunks = (chunks: string[]) => {
      if (!speak) return;
      for (const c of chunks) {
        spoke = true;
        const p = queue.current.enqueue(c);
        if (!vadArmed) { vadArmed = true; armBargeIn(); }
        void p;
      }
    };

    const ephemeral = !settingsRef.current.privacy.saveHistory;
    const body: Record<string, unknown> = {
      message,
      conversationId: ephemeral ? null : convRef.current,
      scenarioId: scenarioRef.current?.id ?? null,
      clientTime: new Date().toLocaleString('fr-FR', { weekday: 'long', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'long' }),
    };
    if (ephemeral) body.history = messagesRef.current.filter((m) => !m.failed && m.content).map((m) => ({ role: m.role, content: m.content }));

    await streamChat(body, {
      onMeta: (d) => { if (d.conversationId) setConversationId(d.conversationId); },
      onDelta: (t) => {
        raw += t;
        const d = displayText(raw);
        if (!emotionSet && d.emotion) { emotionSet = true; avatar.setEmotion(d.emotion); }
        setMessages((m) => m.map((x) => (x.id === asstId ? { ...x, content: d.text } : x)));
        speakChunks(splitter.push(t));
      },
      onDone: (d) => {
        const emo = normalizeEmotion(d.emotion) ?? guessEmotion(d.text);
        avatar.setEmotion(emo);
        setMessages((m) => m.map((x) => (x.id === asstId ? { ...x, id: d.messageId ?? asstId, content: d.text, emotion: emo, streaming: false } : x)));
        speakChunks(splitter.flush());
        if (d.memories.length) setSuggestions((s) => [...s, ...d.memories]);
      },
      onError: (msg) => {
        setError(msg);
        setMessages((m) => m.map((x) => (x.id === asstId ? { ...x, content: '', streaming: false, failed: true } : x)));
      },
    }, ctrl.signal);

    generating.current = false;
    abortRef.current = null;
    if (!queue.current.speaking) setStatus('idle');

    // mains libres : quand Myona a fini de parler, on réécoute
    if (handsFreeRef.current && !ctrl.signal.aborted) {
      if (spoke) await waitUntilSilent(queue.current);
      vad.current.stop();
      if (handsFreeRef.current && !queue.current.speaking) listenRef.current();
    } else {
      vad.current.stop();
    }
  }, [avatar, armBargeIn, stopSpeaking]);

  const listen = useCallback(async () => {
    if (!sttSupported) { setError('La reconnaissance vocale n’est pas disponible sur ce navigateur.'); return; }
    if (generating.current) return;
    stopSpeaking();
    listenAbort.current?.abort();
    const ctrl = new AbortController();
    listenAbort.current = ctrl;
    setStatus('listening');
    setInterim('');
    avatar.renderer.current?.controller.setListening(true);
    try {
      const text = await listenOnce({
        silenceMs: settingsRef.current.voice.silenceMs,
        onInterim: setInterim,
        onLevel: setMicLevel,
        signal: ctrl.signal,
      });
      avatar.renderer.current?.controller.setListening(false);
      setInterim('');
      setMicLevel(0);
      if (ctrl.signal.aborted) { setStatus('idle'); return; }
      if (text) await send(text, { speak: true });
      else if (handsFreeRef.current) setTimeout(() => handsFreeRef.current && listenRef.current(), 300);
      else setStatus('idle');
    } catch (e) {
      avatar.renderer.current?.controller.setListening(false);
      setStatus('idle');
      setError((e as Error).message);
      handsFreeRef.current = false;
      setHandsFreeState(false);
    }
  }, [avatar, send, stopSpeaking]);
  listenRef.current = listen;

  const setHandsFree = useCallback((on: boolean) => {
    handsFreeRef.current = on;
    setHandsFreeState(on);
    if (on) listen();
    else { listenAbort.current?.abort(); vad.current.stop(); }
  }, [listen]);

  const retry = useCallback(() => {
    if (!lastUserText.current) return;
    setMessages((m) => {
      const copy = [...m];
      while (copy.length && (copy[copy.length - 1].failed || copy[copy.length - 1].role === 'user')) copy.pop();
      return copy;
    });
    // le message utilisateur a déjà été enregistré côté serveur : on renvoie simplement le texte
    send(lastUserText.current);
  }, [send]);

  const newConversation = useCallback(() => {
    interrupt();
    setConversationId(null);
    setScenario(null);
    setMessages([]);
    setError(null);
    avatar.setEmotion('neutre');
  }, [interrupt, avatar]);

  const startScenario = useCallback(async (sc: Scenario) => {
    interrupt();
    setError(null);
    try {
      const r = await api.post<{ conversationId: string | null; opening: string }>('/api/chat/start', { scenarioId: sc.id });
      setConversationId(r.conversationId);
      setScenario(sc);
      const opening = r.opening.trim();
      setMessages(opening ? [{ id: `o-${Date.now()}`, role: 'assistant', content: opening, emotion: 'seduisante' }] : []);
      avatar.setEmotion('seduisante');
      if (opening && settingsRef.current.voice.autoSpeak) queue.current.enqueue(opening);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [interrupt, avatar]);

  const resolveSuggestion = useCallback(async (id: string, keep: boolean) => {
    setSuggestions((s) => s.filter((x) => x.id !== id));
    try {
      if (keep) await api.patch(`/api/memories/${id}`, { status: 'active' });
      else await api.del(`/api/memories/${id}`);
    } catch (e) { setError((e as Error).message); }
  }, []);

  const speakMessage = useCallback((text: string) => { stopSpeaking(); queue.current.enqueue(text); }, [stopSpeaking]);

  useEffect(() => () => { queue.current.cancel(); vad.current.stop(); abortRef.current?.abort(); listenAbort.current?.abort(); }, []);

  return {
    messages, conversationId, scenario, status, interim, error, suggestions, handsFree, micLevel,
    send, listen, interrupt, stopSpeaking, setHandsFree, retry, newConversation, startScenario, loadConversation,
    resolveSuggestion, speakMessage, setError,
  };
}

function waitUntilSilent(q: SpeechQueue): Promise<void> {
  return new Promise((resolve) => {
    const check = () => (q.speaking ? setTimeout(check, 150) : resolve());
    setTimeout(check, 200);
  });
}

export type ConversationApi = ReturnType<typeof useConversation>;
