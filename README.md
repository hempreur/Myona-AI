# MYONA — compagne virtuelle IA privée

Application web (PWA) privée : Myona, personnage fictif adulte, animée en temps réel, qui discute par écrit et à la voix, se souvient de ce que vous choisissez de lui confier et garde une personnalité cohérente.

Fonctionne sur navigateur Windows, Android et iPhone (installable comme application). Uniquement des services gratuits et open source.

---

## Ce qui fonctionne réellement dans cette V1

| Fonction | État | Comment |
|---|---|---|
| Avatar animé | ✅ | Votre photo de Myona animée en WebGL (Three.js) : respiration, clignements (parfois doubles), micro-mouvements de tête, regard qui suit le curseur ou l'inclinaison du téléphone, micro-saccades, 8 expressions (sourire, paupières, inclinaison), clin d'œil, lip-sync. Le visage n'est jamais remplacé : chaque pixel affiché vient de l'image d'origine. |
| Conversation écrite | ✅ | Réponses en streaming (SSE), personnalité configurable, contexte des 30 derniers messages. |
| Conversation vocale | ✅ | Reconnaissance vocale du navigateur (secours : Whisper via Workers AI), lecture phrase par phrase pendant la génération, détection de fin de phrase par silence, interruption (bouton ou voix), mode mains libres. |
| Lip-sync | ✅ (approché) | Piloté par le texte prononcé (voyelles ouvertes, m/b/p fermés), recalé sur les événements de mots du navigateur quand ils existent. Ce n'est pas une analyse de l'audio : les navigateurs ne donnent pas accès au son de la synthèse vocale. |
| Mémoire | ✅ | Souvenirs consultables, modifiables, supprimables. Myona peut en *proposer* : rien n'est utilisé sans votre validation. Souvenirs intimes désactivés par défaut. |
| Historique | ✅ | Recherche, renommage, suppression. Mode « sans historique » : rien n'est écrit en base. |
| Scénarios | ✅ | Création / modification / suppression, réplique d'ouverture, 3 modèles de départ. |
| Réglages | ✅ | Personnalité (6 traits, intimité, initiative, limites, consignes), voix, avatar (import d'image, calibrage du visage, animation, cadrage), confidentialité, modèle IA. |
| Confidentialité | ✅ | Mot de passe unique côté serveur, session HttpOnly, anti-CSRF, verrouillage après 5 échecs, export JSON, effacement complet. |
| PWA | ✅ | Installable ; le cache ne contient que l'interface, jamais vos données. |

Aucun bouton décoratif : chaque élément de l'interface déclenche une action réelle.

---

## Services gratuits utilisés et leurs limites

| Service | Rôle | Quota gratuit | Si ça tombe |
|---|---|---|---|
| **OpenRouter** (modèles `:free`) | Conversation | **50 requêtes/jour** et **20/min** sans achat. 1 000/jour si vous achetez un jour au moins 10 $ de crédits (jamais fait automatiquement). Les requêtes échouées comptent. La liste des modèles gratuits change souvent : le mode « Automatique » en choisit 3 disponibles. | Fournisseur « personnalisé » : n'importe quelle API compatible OpenAI (Ollama sur votre PC, LM Studio…). |
| **Cloudflare Workers** (+ fichiers statiques) | Hébergement + API | 100 000 requêtes/jour (Workers Free) | — |
| **Cloudflare D1** | Base de données | 5 Go, 5 M lignes lues/jour, 100 000 lignes écrites/jour | Export JSON à tout moment |
| **Workers AI** (Whisper large v3 turbo) | Reconnaissance vocale de secours (Firefox) | 10 000 neurones/jour ≈ 200 min d'audio/jour | Utilisez Chrome/Edge/Safari (reconnaissance intégrée) |
| **Web Speech API** du navigateur | Voix de Myona + reconnaissance | Gratuit, illimité | — |

**Voix française côté serveur : aucune option gratuite actuellement.** Le modèle MeloTTS de Workers AI (qui parlait français) a été retiré le 20 novembre 2026 ; son remplaçant (Deepgram Aura 2) ne parle qu'anglais et espagnol. Myona utilise donc les voix du système :
- **Windows** : ouvrez Myona dans **Edge** pour les voix neuronales « Microsoft Denise / Vivienne / Eloise Online (Natural) », très réalistes.
- **iPhone** : Réglages › Accessibilité › Contenu énoncé › Voix › Français › téléchargez une voix « Améliorée » ou « Premium ».
- **Android** : voix Google en français (Paramètres › Synthèse vocale).

Pistes pour plus tard : synthèse open source dans le navigateur (Piper, Kokoro) ou service payant — rien de payant n'est branché sans votre accord.

### Confidentialité des fournisseurs
- Les requêtes vers OpenRouter imposent `provider.data_collection = "deny"` : seuls les fournisseurs qui ne conservent pas et n'entraînent pas sur vos messages sont utilisés. Certains modèles gratuits deviennent alors indisponibles ; Myona l'explique clairement. Vous pouvez assouplir cette règle (déconseillé) dans Confidentialité. Activez aussi les mêmes protections dans https://openrouter.ai/settings/privacy.
- La reconnaissance vocale de Chrome et Edge envoie l'audio à Google / Microsoft pour la transcription. Les voix « Online (Natural) » d'Edge sont aussi générées par Microsoft.
- Vos conversations, souvenirs et l'image de Myona sont stockés uniquement dans **votre** base D1.

---

## Installation (Windows)

Prérequis : [Node.js 20+](https://nodejs.org), un compte Cloudflare gratuit, un compte OpenRouter gratuit.

```powershell
git clone https://github.com/hempreur/Myona-AI.git
cd Myona-AI
npm install
npx wrangler login
```

### 1. Base de données
Tableau de bord Cloudflare › **Storage & Databases › D1** › Create `myona-db`, puis dans sa **Console**, exécutez le SQL de `migrations/0001_init.sql` (sans les lignes de commentaire `--`).
Reportez le Database ID dans `wrangler.toml` (déjà fait pour ce dépôt).
En ligne de commande : `npx wrangler d1 create myona-db` puis `npm run db:migrate:remote`.

### 2. Déploiement (depuis le navigateur, sans rien installer)
**Workers & Pages › Create › Import a repository** › `hempreur/Myona-AI` :
- Project name : `myona-ai` (doit correspondre à `name` dans `wrangler.toml`)
- Build command : `npm run build`
- Deploy command : `npx wrangler deploy`

En ligne de commande : `npm run deploy`.

### 3. Secrets
Projet `myona-ai` › **Settings › Variables and Secrets** › ajoutez en type *Secret* :
- `APP_PASSWORD` (10 caractères minimum)
- `OPENROUTER_API_KEY` (https://openrouter.ai/keys)

Puis relancez un déploiement. Aucune clé n'est jamais envoyée au navigateur.

### 4. Utilisation
Ouvrez `https://myona-ai.<votre-sous-domaine>.workers.dev`, connectez-vous et confirmez votre majorité : Myona est déjà là.
Sous Windows, dans **Edge** : menu **…** › Applications › **Installer Myona** pour l'avoir comme une application.

> L'image de Myona est fournie dans `public/avatar/myona.webp` (version sans les panneaux d'interface de la maquette). Vous pouvez la remplacer dans **Réglages › Avatar** : une image importée est stockée dans votre base D1 et servie uniquement après connexion.

### Protection supplémentaire recommandée
Cloudflare Zero Trust › Access (gratuit jusqu'à 50 utilisateurs) : ajoutez une application sur l'adresse de votre Worker, autorisée uniquement pour votre adresse e-mail. Personne ne voit même la page de connexion.

---

## Développement local

```powershell
copy .dev.vars.example .dev.vars   # renseignez APP_PASSWORD et OPENROUTER_API_KEY
npm run db:migrate:local
npm run build
npm run dev:api        # API + interface (Worker local) sur http://localhost:8788
npm run dev            # (optionnel) interface avec rechargement à chaud sur http://localhost:5173
npm test               # tests unitaires
```
La liaison Workers AI est toujours distante : `wrangler login` est nécessaire même en local.

### Utiliser un modèle local (Ollama), gratuit et illimité
1. Installez [Ollama](https://ollama.com), puis `ollama pull mistral-nemo` (ou un autre modèle).
2. En local : `CUSTOM_LLM_BASE_URL=http://localhost:11434/v1` dans `.dev.vars`.
3. En ligne : exposez Ollama avec un tunnel Cloudflare gratuit (`cloudflared tunnel --url http://localhost:11434`) et mettez l'adresse obtenue dans le secret `CUSTOM_LLM_BASE_URL`.
4. Réglages › Modèle IA › Serveur personnalisé, nom du modèle.

---

## Structure

```
server/worker.ts             point d'entrée Cloudflare Workers (/api -> Hono, reste -> interface)
server/                      API Hono : auth, chat SSE, mémoire, scénarios, avatar, STT, confidentialité
  llm/provider.ts            couche LLM interchangeable (API compatible OpenAI)
  persona.ts                 personnalité de Myona (prompt système) + analyse des réponses
migrations/                  schéma D1
shared/types.ts              types et réglages par défaut (repères du visage de Myona)
src/avatar/                  rendu WebGL, shader de déformation, animation procédurale
src/voice/                   synthèse (file de phrases + lip-sync), reconnaissance, détection de voix
src/lib/useConversation.ts   boucle texte / voix / mains libres / interruption
src/pages/                   écrans
docs/ARCHITECTURE.md         détails techniques
```
