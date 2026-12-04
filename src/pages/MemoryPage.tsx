import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useSettings } from '../lib/settings';
import { Empty, ErrorNote, Icon, PageShell, Panel } from '../components/ui';
import type { Memory } from '../../shared/types';

const CATS: Record<string, string> = {
  preference: 'Préférence', gout: 'Goût', limite: 'Limite', fait: 'Fait', moment: 'Moment', intime: 'Intime', general: 'Général',
};

export function MemoryPage() {
  const { settings } = useSettings();
  const [items, setItems] = useState<Memory[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState({ content: '', category: 'preference', intimate: false });
  const [edit, setEdit] = useState<{ id: string; content: string; category: string } | null>(null);
  const [filter, setFilter] = useState('');

  const load = () => api.get<Memory[]>('/api/memories').then(setItems).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.post('/api/memories', { ...draft, intimate: draft.intimate || draft.category === 'intime' });
      setDraft({ content: '', category: draft.category, intimate: false });
      load();
    } catch (err) { setError((err as Error).message); }
  };
  const save = async () => {
    if (!edit) return;
    await api.patch(`/api/memories/${edit.id}`, { content: edit.content, category: edit.category, intimate: edit.category === 'intime' || undefined }).catch((e) => setError(e.message));
    setEdit(null);
    load();
  };
  const approve = async (m: Memory) => { await api.patch(`/api/memories/${m.id}`, { status: 'active' }).catch((e) => setError(e.message)); load(); };
  const remove = async (m: Memory) => { await api.del(`/api/memories/${m.id}`).catch((e) => setError(e.message)); load(); };

  const pending = (items ?? []).filter((m) => m.status === 'pending');
  const active = (items ?? []).filter((m) => m.status === 'active' && (!filter || m.category === filter));
  const intimateAllowed = settings.privacy.allowIntimateMemories;

  return (
    <PageShell title="Mémoire" subtitle="Ce que Myona sait de vous. Rien n'est retenu sans votre accord ; tout est modifiable et supprimable.">
      {error && <div className="mb-3"><ErrorNote>{error}</ErrorNote></div>}

      <Panel className="p-4 mb-4">
        <form onSubmit={add} className="space-y-3">
          <div className="label">Ajouter un souvenir</div>
          <textarea className="input min-h-[70px]" placeholder="Ex. : J'adore le jazz et les balades de nuit." value={draft.content} maxLength={500} onChange={(e) => setDraft({ ...draft, content: e.target.value })} />
          <div className="flex flex-wrap gap-2 items-center">
            <select className="input !w-auto" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
              {Object.entries(CATS).filter(([k]) => k !== 'intime' || intimateAllowed).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <button className="btn-primary ml-auto" disabled={!draft.content.trim()}><Icon name="plus" className="w-4 h-4" />Ajouter</button>
          </div>
          {!intimateAllowed && <p className="text-xs text-white/45">Les souvenirs intimes sont désactivés. Vous pouvez les autoriser dans Réglages › Confidentialité.</p>}
        </form>
      </Panel>

      {pending.length > 0 && (
        <div className="mb-5">
          <div className="label mb-2">En attente de votre validation</div>
          <div className="space-y-2">
            {pending.map((m) => (
              <Panel key={m.id} className="p-3 flex items-center gap-3 border-rose/30">
                <div className="flex-1 text-sm">{m.content}{m.intimate ? <span className="ml-2 text-xs text-rose-soft">(intime)</span> : null}</div>
                <button className="btn-primary !py-1 text-xs" onClick={() => approve(m)}><Icon name="check" className="w-3.5 h-3.5" />Garder</button>
                <button className="btn-ghost !py-1 text-xs" onClick={() => remove(m)}>Oublier</button>
              </Panel>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2 mb-3">
        {['', ...Object.keys(CATS)].map((k) => (
          <button key={k || 'all'} onClick={() => setFilter(k)} className={`rounded-full px-3 py-1 text-xs border ${filter === k ? 'border-rose bg-rose/20' : 'border-white/10 bg-white/5 text-white/70'}`}>{k ? CATS[k] : 'Tous'}</button>
        ))}
      </div>

      {items === null ? <p className="text-sm text-white/50">Chargement…</p> : active.length === 0 ? <Empty>Aucun souvenir pour l'instant.</Empty> : (
        <div className="space-y-2">
          {active.map((m) => (
            <Panel key={m.id} className="p-3">
              {edit?.id === m.id ? (
                <div className="space-y-2">
                  <textarea className="input" value={edit.content} maxLength={500} onChange={(e) => setEdit({ ...edit, content: e.target.value })} />
                  <div className="flex gap-2">
                    <select className="input !w-auto" value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>
                      {Object.entries(CATS).filter(([k]) => k !== 'intime' || intimateAllowed || m.category === 'intime').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                    <button className="btn-primary ml-auto" onClick={save}>Enregistrer</button>
                    <button className="btn-ghost" onClick={() => setEdit(null)}>Annuler</button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 text-[10px] uppercase tracking-wide rounded-full bg-violet/25 text-lilac px-2 py-0.5 shrink-0">{CATS[m.category] ?? m.category}</span>
                  <div className="flex-1 text-sm">{m.content}</div>
                  <button className="btn-ghost !p-1.5" title="Modifier" onClick={() => setEdit({ id: m.id, content: m.content, category: m.category })}><Icon name="edit" className="w-4 h-4" /></button>
                  <button className="btn-danger !p-1.5" title="Supprimer" onClick={() => remove(m)}><Icon name="trash" className="w-4 h-4" /></button>
                </div>
              )}
            </Panel>
          ))}
        </div>
      )}
    </PageShell>
  );
}
