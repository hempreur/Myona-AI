# Architecture de MYONA

```
Navigateur (React + TS + Tailwind + Three.js, PWA)
 ├─ AvatarRenderer   WebGL : 1 plan plein écran + shader de déformation de la photo
 ├─ AvatarController animation procédurale (respiration, clignements, regard, émotions, lip-sync)
 ├─ SpeechQueue      Web Speech synthesis, phrase par phrase, lip-sync par le texte
 ├─ listenOnce       Web Speech recognition (ou MediaRecorder -> /api/stt)
 └─ useConversation  texte / voix / mains libres / interruption
        │  cookie de session HttpOnly + en-tête X-Myona (anti-CSRF)
        ▼
Cloudflare Worker (Hono) /api/*  +  fichiers statiques (dist)
 ├─ auth             mot de passe unique (secret), sessions hachées en D1, verrouillage
 ├─ chat             SSE : prompt système + souvenirs validés + scénario + historique -> LLM
 ├─ data             réglages, conversations, souvenirs, scénarios, avatar, export, effacement
 └─ stt              Workers AI Whisper (secours)
        │
        ├─ D1 (SQLite)       toutes les données
        ├─ Workers AI        transcription de secours
        └─ LLM               OpenRouter :free  |  API compatible OpenAI (Ollama…)
```

## Avatar : animer une photo sans la remplacer

Une seule image ne contient pas de 3D. Plutôt qu'un avatar générique, l'image de Myona est affichée sur un plan WebGL et un *fragment shader* calcule, pour chaque pixel affiché, quel pixel d'origine montrer (cartographie inverse). Résultat : le visage reste exactement le sien.

Zones déformées (repères calibrables dans Réglages › Avatar) :
- **Poitrine** : dilatation et élévation douces → respiration.
- **Tête** : rotation autour du cou + translation, atténuées vers les bords → mouvements, inclinaisons, hochements.
- **Yeux** : la bande de peau entre le pli et les cils est étirée vers le bas jusqu'à la paupière inférieure (cils gardés à l'échelle 1:1, sourcils immobiles) → clignement, paupières mi-closes, clin d'œil. L'intérieur visible glisse légèrement → regard.
- **Bouche** : la ligne des lèvres (courbe) s'ouvre ; la lèvre inférieure et la mâchoire descendent, la rangée de dents supérieure est montrée puis un fond de bouche sombre → lip-sync. Coins relevés/abaissés → sourire / tristesse.

Limites connues : pas de rotation 3D réelle de la tête (quelques degrés seulement), pas de mouvement des mains. Pour aller plus loin : génération d'un modèle 3D/VRM sculpté d'après la photo, ou modèles d'animation de portrait (LivePortrait) exécutés sur un GPU — non gratuits en hébergement.

## Conversation

1. Le client envoie `{message, conversationId, scenarioId, clientTime}` (ou `history` en mode sans historique).
2. Le serveur construit le prompt : identité de Myona, traits, intimité, limites de l'utilisateur, règles absolues (adultes uniquement, consentement), souvenirs **validés**, scénario.
3. Le modèle répond en commençant par une émotion `[taquine]` et peut ajouter `[[souvenir: …]]`.
4. Le flux est relayé en SSE ; le client affiche le texte nettoyé, règle l'expression dès que l'émotion arrive et lit chaque phrase terminée.
5. À la fin, le serveur enregistre la réponse et crée les souvenirs proposés en statut `pending` (jamais pour un souvenir intime si ce n'est pas autorisé).

Changer de modèle : `server/llm/provider.ts` parle le format « chat completions » d'OpenAI, donc OpenRouter, Ollama, LM Studio, vLLM, Groq… fonctionnent sans changement de code.

## Voix

- **Synthèse** : `SpeechSynthesisUtterance` par phrase (évite le gel de Chrome sur les textes longs) ; la voix française la plus naturelle est choisie automatiquement (Natural / Online / Enhanced, prénoms féminins).
- **Lip-sync** : position estimée dans la phrase (≈14 caractères/s × débit), recalée sur `onboundary` ; chaque caractère donne une ouverture (a > o > e > i/u, m/b/p fermés) ; lissage attaque/relâchement dans le contrôleur.
- **Fin de phrase** : silence configurable (1,1 s par défaut) après le dernier résultat de reconnaissance.
- **Interruption** : bouton, ou détection d'énergie vocale au micro (avec annulation d'écho) pendant que Myona parle en mode mains libres.

## Sécurité

- Secrets uniquement côté serveur (`wrangler pages secret`), jamais dans le frontend ni le dépôt.
- Jeton de session aléatoire 256 bits ; seul son SHA-256 est stocké ; cookie `HttpOnly; Secure; SameSite=Strict`.
- Requêtes modifiantes refusées sans l'en-tête `X-Myona: 1` (impossible à envoyer depuis un autre site sans CORS).
- 5 échecs de connexion → verrouillage 15 min par IP.
- Toutes les valeurs de réglages sont validées et bornées côté serveur.
- En-têtes : CSP stricte, `X-Frame-Options: DENY`, `noindex`.
- L'image de l'avatar est servie uniquement aux sessions authentifiées.
