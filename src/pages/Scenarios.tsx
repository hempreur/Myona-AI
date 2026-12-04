import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useConv } from '../lib/ConversationContext';
import { Empty, ErrorNote, Icon, PageShell, Panel } from '../components/ui';
import type { Scenario } from '../../shared/types';

type Draft = Pick<Scenario, 'title' | 'description' | 'setting' | 'myona_role' | 'opening'>;
const EMPTY: Draft = { title: '', description: '', setting: '', myona_role: '', opening: '' };

// Modèles de départ proposés (créés seulement si l'utilisateur clique dessus).
const TEMPLATES: Draft[] = [
  { title: 'Soirée cocooning', setting: 'Ton appartement, un soir de pluie, lumière tamisée et playlist douce.', myona_role: 'Ta compagne, qui t’attendait avec un plaid et deux tasses de thé.', description: 'Moment tendre et complice après une longue journée.', opening: '*se blottit contre toi* Enfin là… Raconte-moi ta journée, je veux tout savoir.' },
  { title: 'Premier rendez-vous', setting: 'Un bar à cocktails feutré, au comptoir.', myona_role: 'Une femme pleine d’esprit que tu rencontres pour la première fois.', description: 'Séduction légère, jeu de questions-réponses, regards appuyés.', opening: 'Alors c’est toi… Tu es encore mieux que sur ta photo. Tu m’offres quoi ?' },
  { title: 'Week-end à la mer', setting: 'Une petite maison au bord de l’océan, en Bretagne.', myona_role: 'Ta compagne en vacances avec toi, d’humeur aventureuse.', description: 'Balades, fous rires, soirées au coin du feu.', opening: 'Le vent est parfait pour une balade sur la plage… Tu viens, ou je dois te tirer du lit ?' },
];

export function Scenarios({ onStart }: { onStart: () => void }) {
  const conv = useConv();
  const [list, setList] = useState<Scenario[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<(Draft & { id?: string }) | null>(null);

  const load = () => api.get<Scenario[]>('/api/scenarios').then(setList).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    try {
      if (form.id) await api.put(`/api/scenarios/${form.id}`, form);
      else await api.post('/api/scenarios', form);
      setForm(null);
      load();
    } catch (err) { setError((err as Error).message); }
  };
  const remove = async (s: Scenario) => {
    if (!confirm(`Supprimer le scénario « ${s.title} » ?`)) return;
    await api.del(`/api/scenarios/${s.id}`).catch((e) => setError(e.message));
    load();
  };
  const start = async (s: Scenario) => { await conv.startScenario(s); onStart(); };

  const field = (k: keyof Draft, label: string, ph: string, area = true) => (
    <label className="block">
      <span className="label">{label}</span>
      {area ? <textarea className="input mt-1 min-h-[64px]" placeholder={ph} value={form![k]} onChange={(e) => setForm({ ...form!, [k]: e.target.value })} />
        : <input className="input mt-1" placeholder={ph} value={form![k]} onChange={(e) => setForm({ ...form!, [k]: e.target.value })} required maxLength={80} />}
    </label>
  );

  return (
    <PageShell title="Scénarios" subtitle="Des mises en situation pour vos jeux de rôle. Myona reste dans le scénario jusqu'à ce que vous en sortiez."
      actions={!form && <button className="btn-primary" onClick={() => setForm({ ...EMPTY })}><Icon name="plus" className="w-4 h-4" />Créer</button>}>
      {error && <div className="mb-3"><ErrorNote>{error}</ErrorNote></div>}

      {form && (
        <Panel className="p-4 mb-4">
          <form onSubmit={save} className="space-y-3">
            {field('title', 'Titre', 'Ex. : Rencontre à Paris', false)}
            {field('setting', 'Cadre', 'Lieu, moment, ambiance…')}
            {field('myona_role', 'Rôle de Myona', 'Qui est-elle dans cette histoire ?')}
            {field('description', 'Déroulé souhaité', 'Ton, intentions, limites propres à ce scénario…')}
            {field('opening', 'Première réplique de Myona', 'Ce qu’elle dit pour lancer la scène (optionnel)')}
            <div className="flex gap-2 justify-end">
              <button type="button" className="btn-ghost" onClick={() => setForm(null)}>Annuler</button>
              <button className="btn-primary">{form.id ? 'Enregistrer' : 'Créer'}</button>
            </div>
          </form>
        </Panel>
      )}

      {list === null ? <p className="text-sm text-white/50">Chargement…</p> : list.length === 0 ? (
        <div className="space-y-3">
          <Empty>Aucun scénario. Créez le vôtre ou partez d'un modèle :</Empty>
          <div className="grid sm:grid-cols-3 gap-2">
            {TEMPLATES.map((t) => <button key={t.title} className="glass rounded-2xl p-3 text-left hover:neon-ring transition" onClick={() => setForm({ ...t })}><div className="font-medium text-sm">{t.title}</div><div className="text-xs text-white/50 mt-1">{t.description}</div></button>)}
          </div>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-3">
          {list.map((s) => (
            <Panel key={s.id} className={`p-4 flex flex-col ${conv.scenario?.id === s.id ? 'neon-ring' : ''}`}>
              <div className="font-medium">{s.title}</div>
              {s.setting && <div className="text-xs text-white/55 mt-1 line-clamp-2">{s.setting}</div>}
              {s.myona_role && <div className="text-xs text-lilac/70 mt-1 line-clamp-2">Myona : {s.myona_role}</div>}
              <div className="flex gap-2 mt-3 pt-3 border-t border-white/5">
                <button className="btn-primary !py-1.5 text-xs" onClick={() => start(s)}><Icon name="play" className="w-3.5 h-3.5" />Jouer</button>
                <button className="btn-ghost !py-1.5 text-xs ml-auto" onClick={() => setForm({ ...s })}><Icon name="edit" className="w-3.5 h-3.5" /></button>
                <button className="btn-danger !py-1.5 text-xs" onClick={() => remove(s)}><Icon name="trash" className="w-3.5 h-3.5" /></button>
              </div>
            </Panel>
          ))}
        </div>
      )}
    </PageShell>
  );
}
