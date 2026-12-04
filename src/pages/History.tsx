import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useConv } from '../lib/ConversationContext';
import { useSettings } from '../lib/settings';
import { Empty, ErrorNote, Icon, PageShell, Panel } from '../components/ui';
import type { Conversation } from '../../shared/types';

type Row = Conversation & { count: number };

export function History({ onOpen }: { onOpen: () => void }) {
  const conv = useConv();
  const { settings } = useSettings();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [query, setQuery] = useState('');

  const load = () => api.get<Row[]>('/api/conversations').then(setRows).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const open = async (id: string) => { await conv.loadConversation(id); onOpen(); };
  const remove = async (id: string) => {
    if (!confirm('Supprimer définitivement cette conversation ?')) return;
    await api.del(`/api/conversations/${id}`).catch((e) => setError(e.message));
    if (conv.conversationId === id) conv.newConversation();
    load();
  };
  const rename = async (id: string) => {
    await api.patch(`/api/conversations/${id}`, { title }).catch((e) => setError(e.message));
    setEditing(null);
    load();
  };

  const filtered = (rows ?? []).filter((r) => !query || `${r.title} ${r.last ?? ''}`.toLowerCase().includes(query.toLowerCase()));
  const fmt = (t: number) => new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  return (
    <PageShell title="Historique" subtitle="Vos conversations avec Myona, stockées uniquement dans votre base privée."
      actions={<button className="btn-primary" onClick={() => { conv.newConversation(); onOpen(); }}><Icon name="plus" className="w-4 h-4" />Nouvelle</button>}>
      {!settings.privacy.saveHistory && <div className="mb-3"><ErrorNote>L'enregistrement de l'historique est désactivé (Confidentialité) : les nouvelles conversations ne sont pas conservées.</ErrorNote></div>}
      {error && <div className="mb-3"><ErrorNote>{error}</ErrorNote></div>}
      <input className="input mb-3" placeholder="Rechercher…" value={query} onChange={(e) => setQuery(e.target.value)} />
      {rows === null ? <p className="text-white/50 text-sm">Chargement…</p> : filtered.length === 0 ? <Empty>Aucune conversation.</Empty> : (
        <div className="space-y-2">
          {filtered.map((r) => (
            <Panel key={r.id} className={`p-3 flex items-center gap-3 ${conv.conversationId === r.id ? 'neon-ring' : ''}`}>
              <button className="flex-1 min-w-0 text-left" onClick={() => editing !== r.id && open(r.id)}>
                {editing === r.id ? (
                  <form onSubmit={(e) => { e.preventDefault(); rename(r.id); }} className="flex gap-2" onClick={(e) => e.stopPropagation()}>
                    <input autoFocus className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
                    <button className="btn-primary" type="submit"><Icon name="check" className="w-4 h-4" /></button>
                  </form>
                ) : (
                  <>
                    <div className="flex items-center gap-2"><span className="font-medium truncate">{r.title}</span>{r.scenario_id && <span className="text-[10px] uppercase tracking-wide rounded-full bg-violet/25 text-lilac px-2 py-0.5">scénario</span>}</div>
                    <div className="text-xs text-white/50 truncate mt-0.5">{r.last ?? '—'}</div>
                    <div className="text-[11px] text-white/35 mt-1">{fmt(r.updated_at)} · {r.count} messages</div>
                  </>
                )}
              </button>
              <button className="btn-ghost !p-2" title="Renommer" onClick={() => { setEditing(r.id); setTitle(r.title); }}><Icon name="edit" className="w-4 h-4" /></button>
              <button className="btn-danger !p-2" title="Supprimer" onClick={() => remove(r.id)}><Icon name="trash" className="w-4 h-4" /></button>
            </Panel>
          ))}
        </div>
      )}
    </PageShell>
  );
}
