# Mémo Technique Exhaustif — Agent Vocal & Multimodal Gemini Live API

> **Destination** : Documentation de référence pour tout agent de code ou développeur intervenant sur l'agent conversationnel en direct **Gemini Live** de l'application *E-audit — Manuel de Formation Interactif*.  
> **Principe** : Toutes les informations ci-dessous reflètent l'état exact du code source vérifié dans le dépôt.

---

## 1. Vue d'ensemble et Périmètre

L'application intègre **deux dispositifs audio Gemini distincts** qu'il ne faut pas confondre :

1. **Agent conversationnel en temps réel (`Gemini Live API`)** — *Objet principal de ce mémo* :
   - Discussion vocale bidirectionnelle en direct (streaming audio entrant/sortant) + saisie texte + **vision d'écran périodique** (captures DOM envoyées au modèle) + sensibilisation au contexte pédagogique affiché (`section`, `linkedName`).
   - Architecture WebSocket temps réel : Navigateur ↔ Proxy Express/WS (`server.ts`) ↔ API Google Gemini Live (`v1beta`).
   - **Désactivé par défaut** (`DEFAULT_SWITCH_SETTINGS.geminiLive.defaultEnabled = false`).

2. **Système E-learning pré-généré (hors temps réel)** — *Système compagnon* :
   - Script CLI local `scripts/generate-elearning-audio.ts` (`npm run tts:generate`) qui génère des fichiers `.wav` statiques via l'endpoint REST `generateContent` avec `responseModalities: ['AUDIO']`.
   - Lecteur client `src/hooks/useSlideAudioPlayer.ts` (lit les `.wav` avec repli sur `window.speechSynthesis`).
   - **Exclusion mutuelle** : lorsque Gemini Live est activé, le lecteur E-learning pré-généré se coupe automatiquement.

### Stack et Dépendances Clés (`package.json`)

| Composant | Package / Version | Rôle |
|---|---|---|
| SDK Gemini | `@google/genai` (`^3.7.0`) | Connexion `live.connect()` en `v1beta` côté serveur |
| Serveur HTTP & WS | `express` (`^4.21.2`), `ws` (`^8.23.1`), `@types/ws` (`^8.18.2`) | Serveur unifié port `3000`, endpoint `/api/health` et upgrade WS `/api/gemini-live` |
| Runtime TypeScript serveur | `tsx` (`^4.21.0`) | Exécution directe de `server.ts` (`npm run dev`) |
| Capture visuelle DOM | `modern-screenshot` (`^4.7.0`) | Capture DOM → Canvas → JPEG base64 (`domToCanvas`) |
| Variables d'environnement | `dotenv` (`^17.2.3`) | Chargement `.env.local` puis `.env` côté Node |
| Frontend | `react` (`^19.0.1`), `vite` (`^8.3.0`), `lucide-react` (`^0.546.0`) | UI, contextes React, contrôle audio WebAudio |

### Métadonnées & Permissions (`metadata.json`)

```json
{
  "requestFramePermissions": ["microphone"],
  "majorCapabilities": ["MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API"]
}
```
- L'iframe AI Studio autorise le microphone via `requestFramePermissions: ["microphone"]`.
- La clé API reste **exclusivement côté serveur** (`MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API`).

---

## 2. Architecture Complète

### 2.1 Schéma des Flux (Navigateur ↔ Backend ↔ Google Gemini Live)

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ NAVIGATEUR (React SPA — Port 3000 via Express + Vite middleware)             │
│                                                                              │
│  src/main.tsx                                                                │
│   └─ <ScreenRecorderProvider>  (switchSettings, currentMeta, fullscreen)     │
│       └─ <GeminiLiveProvider>  (src/contexts/GeminiLiveContext.tsx)          │
│           ├─ Micro (getUserMedia 16kHz mono)                                 │
│           │   └─ AudioContext(16k) -> ScriptProcessor(4096) -> Gain(0)       │
│           │       └─ float32ToPcm16Base64() ──> WS { type: 'audio', data }   │
│           ├─ Vision DOM (intervalle 1500ms <= 1 FPS + chgt de slide/prompt)  │
│           │   └─ domToCanvas(dialog || #root) -> JPEG(0.68, <=960px)         │
│           │       └─ ─────────────────────────> WS { type: 'video', data }   │
│           ├─ Contexte & Texte                                                │
│           │   └─ { type: 'start' | 'contextUpdate' | 'text' | 'stop' }       │
│           ├─ Sortie Audio                                                    │
│           │   └─ WS { type: 'audio' } -> pcm16Base64ToFloat32()              │
│           │       └─ AudioContext(24k) -> file AudioBufferSourceNode         │
│           └─ UI : <GeminiLiveDock /> (src/components/GeminiLiveDock.tsx)     │
│                   + Switchs dans App.tsx, ElearningAudioBar.tsx,             │
│                     CourseSlideWindow.tsx, SwitchSettingsModal.tsx           │
└───────────────────────────────────────▲──────────────────────────────────────┘
                                        │ WebSocket (/api/gemini-live)
                                        │ HTTP GET   (/api/health)
┌───────────────────────────────────────▼──────────────────────────────────────┐
│ SERVEUR NODE/EXPRESS (server.ts — Port 3000, bind 0.0.0.0)                   │
│                                                                              │
│  - Express + vite.middlewares (dev) ou express.static('dist') (prod)         │
│  - WebSocketServer({ noServer: true }) sur httpServer.on('upgrade')          │
│    filtré strictement sur url.pathname === '/api/gemini-live'                │
│  - Pool de clients GoogleGenAI (apiVersion: 'v1beta')                        │
│    construit depuis GEMINI_LIVE_API_KEYS + GEMINI_API_KEY                    │
│  - Rotation round-robin (liveClientCursor) + retry sur erreurs quota/clé     │
│  - buildSystemInstruction(context) injecté au start & sur contextUpdate      │
└───────────────────────────────────────▲──────────────────────────────────────┘
                                        │ SDK @google/genai (v1beta live.connect)
┌───────────────────────────────────────▼──────────────────────────────────────┐
│ GOOGLE GEMINI LIVE API (Bidirectionnel Temps Réel)                           │
│  - Modèle actif : 'gemini-4-live' (+ thinkingConfig selon profil)            │
│  - responseModalities: [Modality.AUDIO], voix prebuilt 'Zephyr'              │
│  - inputAudioTranscription: {}, outputAudioTranscription: {}                 │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 2.2 Inventaire des Fichiers Concernés

| Fichier | Rôle exact |
|---|---|
| `/server.ts` | Serveur Express + Vite/static + proxy WebSocket `/api/gemini-live` + `/api/health` + pool multi-clés + gestion d'erreurs + `buildSystemInstruction`. |
| `/src/contexts/GeminiLiveContext.tsx` | État React de l'agent Live, cycle de vie WebSocket, capture micro 16 kHz, lecture audio 24 kHz, capture vision DOM `modern-screenshot`, file de transcriptions, reconnexion. |
| `/src/components/GeminiLiveDock.tsx` | Fenêtre flottante en bas à droite (`z-[65]`, `data-recorder-ignore="true"`), sélection de modèle, statut temps réel, mute micro, toggle vision écran, transcriptions, champ texte, bouton *Réessayer la connexion*. |
| `/src/utils/pcmAudio.ts` | Conversion PCM 16-bit little-endian ↔ Float32 (`float32ToPcm16Base64`, `pcm16Base64ToFloat32`). |
| `/src/main.tsx` | Monte `<ScreenRecorderProvider>` puis `<GeminiLiveProvider>` autour de `<App />`. |
| `/src/contexts/ScreenRecorderContext.tsx` | Héberge `switchSettings.geminiLive` (`defaultEnabled: false, visible: true`), persisté dans `localStorage` (`eaudit_switch_settings_v1`), et expose `currentMeta` (`{ section, linkedName }`). |
| `/src/components/SwitchSettingsModal.tsx` | Permet à l'utilisateur de régler `defaultEnabled` et `visible` pour le switch `geminiLive` (et preset *YouTube épuré* qui le désactive et le masque). |
| `/src/components/ElearningAudioBar.tsx` | Affiche le switch *Live Gemini* et le `<select>` du modèle dans les barres audio des menus coulissants. |
| `/src/components/CourseSlideWindow.tsx` | Affiche le switch *Live Gemini* dans l'en-tête des fenêtres de cours. |
| `/src/App.tsx` | Affiche le switch *Live Gemini* dans la barre supérieure et monte `<GeminiLiveDock />`. |
| `/src/hooks/useSlideAudioPlayer.ts` | Coupe le lecteur E-learning pré-généré lorsque `liveEnabled === true` (`const effectiveEnabled = enabled && !liveEnabled;`). |
| `/.env.example` | Documente `GEMINI_API_KEY` et `GEMINI_LIVE_API_KEYS` (ainsi que `GEMINI_TTS_API_KEYS` pour le script batch). |
| `/vite.config.ts` | Configuration Vite (`DISABLE_HMR=true` supporté pour éviter les rechargements intempestifs). |
| `/scripts/generate-elearning-audio.ts` | Script batch séparé de génération des `.wav` E-learning (référence utile pour ses mécanismes avancés de rotation de clés et cooldown). |

---

## 3. Contrats d'Interface et Pipelines Détaillés

### 3.1 Endpoint HTTP `/api/health` (`server.ts:170-186`)

Retourne un JSON de diagnostic utilisé pour vérifier la configuration serveur :
```json
{
  "ok": true,
  "hasApiKey": true,
  "liveKeyCount": 2,
  "liveEndpoint": "/api/gemini-live",
  "models": [
    { "id": "gemini-4-live", "label": "Gemini 4 Live", "default": true },
    { "id": "gemini-3.8-live", "label": "Gemini 3.8 Live", "default": false },
    { "id": "gemini-3.8-live-thinking", "label": "Gemini 3.8 Live Extended Thinking", "default": false }
  ]
}
```

### 3.2 Protocole WebSocket `/api/gemini-live`

Connexion ouverte depuis le client via :
```ts
const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const ws = new WebSocket(`${protocol}//${window.location.host}/api/gemini-live`);
```

#### Messages Client → Serveur (`ClientLiveMessage` dans `server.ts:33-40`)

| `type` | Champs | Effet côté serveur |
|---|---|---|
| `'start'` | `modelProfile?`, `voiceName?` (`'Zephyr'`), `context?` (`{ section, linkedName, details }`) | Ferme l'éventuelle session précédente, choisit une clé dans le pool, appelle `slot.client.live.connect(...)`. |
| `'audio'` | `data` (Base64 PCM16 mono 16 kHz) | Transmet `session.sendRealtimeInput({ audio: { data, mimeType: 'audio/pcm;rate=16000' } })`. |
| `'video'` | `data` (Base64 JPEG sans préfixe `data:...`) | Transmet `session.sendRealtimeInput({ video: { data, mimeType: 'image/jpeg' } })`. |
| `'text'` | `text` (string) | Transmet `session.sendRealtimeInput({ text })`. |
| `'contextUpdate'` | `context` (`LiveContextPayload`) | Appelle `session.sendContextUpdate({ systemInstruction: buildSystemInstruction(msg.context) })`. |
| `'stop'` | — | Ferme la session Gemini (`session.close()`) et émet `{ type: 'closed', reason: 'Arrêté par utilisateur' }`. |

#### Messages Serveur → Client (`server.ts:280-370`, `GeminiLiveContext.tsx:444-500`)

| `type` | Champs | Effet côté client |
|---|---|---|
| `'ready'` | `modelProfile`, `modelLabel` | `sessionReadyRef = true`, passe `connectionState` à `'connected'`, capture immédiatement une frame d'écran et démarre l'intervalle vision (`1500 ms`). |
| `'audio'` | `data` (Base64 PCM16 24 kHz) | Décodé via `pcm16Base64ToFloat32` et planifié dans la file WebAudio 24 kHz (`play24kPcmChunk`), passe en `'speaking'`. |
| `'inputTranscript'` | `text` | Concaténé au dernier item `'user'` de `transcripts` (historique borné aux ~25 derniers tours via `prev.slice(-24)`). |
| `'outputTranscript'` | `text` | Concaténé au dernier item `'model'` de `transcripts`. |
| `'interrupted'` | — | Appelle `stopOutputPlaybackQueue()` (arrête tous les `AudioBufferSourceNode` en cours/planifiés) et remet `connectionState` à `'connected'`. |
| `'interactionStatus'` | `status` (`'IN_PROGRESS'` \| `'IDLE'`) | `'IN_PROGRESS'` → `'thinking'` ; `'IDLE'` → `'connected'`. |
| `'turnComplete'` | — | Si la file audio de sortie est vide (`activeOutputSourcesRef.size === 0`), remet à `'connected'`. |
| `'error'` | `message` (traduit en français) | `sessionReadyRef = false`, `connectionState = 'error'`, affiche `errorMessage` dans la bannière rouge avec bouton *Réessayer*. |
| `'closed'` | `reason?` | `sessionReadyRef = false`, repasse à `'idle'` si pas déjà en `'error'`. |

### 3.3 Pipeline Audio Détaillé (`GeminiLiveContext.tsx` & `pcmAudio.ts`)

1. **Entrée Microphone (16 kHz, Mono, PCM 16-bit LE)** :
   - Deux `AudioContext` distincts sont créés au démarrage de session : `inputAudioCtxRef` à `sampleRate: 16000` et `outputAudioCtxRef` à `sampleRate: 24000`.
   - `navigator.mediaDevices.getUserMedia` est appelé avec `channelCount: 1`, `sampleRate: 16000`, `echoCancellation: true`, `noiseSuppression: true`, `autoGainControl: true`.
   - Graphe WebAudio entrée : `MediaStreamAudioSourceNode` → `ScriptProcessorNode(4096, 1, 1)` → `GainNode(gain = 0)` → `inCtx.destination`.
   - Dans `onaudioprocess`, si `!liveEnabledRef.current || !sessionReadyRef.current || micMutedRef.current`, l'échantillon est ignoré. Sinon `float32ToPcm16Base64(channelData)` encode en `Int16Array` (clamping `[-1, 1]`, facteur `0x8000` négatif / `0x7fff` positif), puis encode par blocs de `0x8000` octets avant `btoa()` pour éviter les dépassements de pile sur `String.fromCharCode(...slice)`.

2. **Sortie Audio Gemini (24 kHz, Mono, PCM 16-bit LE)** :
   - `pcm16Base64ToFloat32` décode le Base64 et lit via `DataView.getInt16(i * 2, true)` (little-endian explicite), normalisé `/ 32768`.
   - Ordonnancement sans craquement :
     ```ts
     const now = outCtx.currentTime;
     const startAt = Math.max(now + 0.02, nextPlayTimeRef.current);
     nextPlayTimeRef.current = startAt + buffer.duration;
     ```
   - Chaque `AudioBufferSourceNode` est stocké dans `activeOutputSourcesRef` (`Set`) afin de pouvoir être stoppé instantanément sur événement `interrupted` ou fermeture de session.

### 3.4 Pipeline Vision d'Écran (`GeminiLiveContext.tsx:112-121`, `252-295`)

- **Sélection intelligente de la cible** (`resolveScreenCaptureNode`) :
  - Recherche tous les éléments `[role="dialog"]:not([data-recorder-ignore="true"])`.
  - S'il en existe au moins un, capture **le dernier dialog ouvert** (la fenêtre coulissante / l'overlay Hero / QCM / E-CIA au premier plan).
  - Sinon capture `#root` (ou `document.body`).
- **Exclusion des panneaux parasites** :
  - Le filtre `domToCanvas` rejette tout `HTMLElement` portant `data-recorder-ignore="true"` (`GeminiLiveDock`, `SwitchSettingsModal`, `YouTubeLibraryModal`, bannière de notification vidéo).
- **Compression & Cadence** :
  - Largeur plafonnée à `maxWidth = 960px` (ou `scale = 0.75` si plus petit).
  - Encodage `canvas.toDataURL('image/jpeg', 0.68)`.
  - Cadence : `1500 ms` (`<= 1 FPS` selon les préconisations Gemini Live API), verrou anti-chevauchement `visionBusyRef`, capture immédiate lors du `ready`, de chaque `contextUpdate` (`currentMeta`) et juste avant l'envoi d'un `sendTextPrompt`.

---

## 4. Configuration, Modèles, Prompt Système et Gestion des Clés

### 4.1 Profils de Modèles (`server.ts:22-25`, `82-107` & `GeminiLiveContext.tsx:26-45`)

Trois profils sont proposés dans l'interface et persistés dans `localStorage` sous la clé `eaudit_gemini_live_model_v1` :

| ID Profil | Label UI | Résolution réelle dans `server.ts` (`resolveLiveModelConfig`) |
|---|---|---|
| `'gemini-4-live'` *(défaut)* | `Gemini 4 Live` | `model: 'gemini-4-live'`, sans `thinkingConfig` |
| `'gemini-3.8-live'` | `Gemini 3.8 Live` | `model: 'gemini-4-live'`, `thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL }` |
| `'gemini-3.8-live-thinking'` | `Gemini 3.8 Live Extended Thinking` | `model: 'gemini-4-live'`, `thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH }` |

> **Point d'attention critique pour un agent modificateur** : aujourd'hui, `'gemini-3.8-live'` et `'gemini-3.8-live-thinking'` sont **mappés côté serveur sur la chaîne de modèle `'gemini-4-live'`** en faisant varier uniquement `thinkingConfig`. Si Google change l'identifiant du modèle Live ou si vous souhaitez cibler des modèles distincts, modifiez `resolveLiveModelConfig()` dans `server.ts`.

### 4.2 Configuration de Session `live.connect()` (`server.ts:57-78`, `268-280`)

- **Version d'API** : `new GoogleGenAI({ apiKey, apiVersion: 'v1beta', httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } })`.
- **Modality** : `responseModalities: [Modality.AUDIO]`.
- **Voix** : `speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName` = `'Zephyr'` (par défaut, surchargeable dans le message client `'start'`).
- **Transcriptions** : `inputAudioTranscription: {}` et `outputAudioTranscription: {}` activées.

### 4.3 Prompt Système Contextuel (`buildSystemInstruction` dans `server.ts:109-133`)

- Identité : assistant formateur expert de la suite logicielle **E-audit (E-audit learning)**, ton français clair, concis et adapté à la voix.
- Connaissance métier de base injectée : les 6 logiciels principaux (*E-audit Pro, E-cartographie, E-audit Plan, E-revision, E-control, E-cia Exam*), normes CRIPP / IFACI, règle des 30 secondes du menu Démarrer.
- Contexte dynamique injecté :
  - `section` (défaut : `'Sommaire général'`)
  - `linkedName` (défaut : `'Suite E-audit'`)
  - `details` (optionnel, tronqué à `1200` caractères)
  - *Note d'architecture* : `server.ts` gère déjà le champ `context.details`, mais `GeminiLiveContext.tsx` ne transmet actuellement que `currentMeta` (`{ section, linkedName }`) issu de `ScreenRecorderContext`.

### 4.4 Variables d'Environnement & Pool de Clés API

Définies dans `.env.example` et chargées au démarrage de `server.ts` (`.env.local` puis `.env`, plus les Secrets AI Studio injectés dans `process.env`) :

| Variable | Usage |
|---|---|
| `GEMINI_API_KEY` | Clé API Gemini principale (injectée par Settings > Secrets dans AI Studio). |
| `GEMINI_LIVE_API_KEYS` | Pool optionnel de clés séparées par des virgules (`,`), combiné avec `GEMINI_API_KEY` via `buildLiveApiKeyList()` (`server.ts:42-50`) avec déduplication par `Set`. |
| `GEMINI_TTS_API_KEYS` / `GEMINI_API_KEY_1..20` | Utilisées uniquement par le script batch `scripts/generate-elearning-audio.ts` (pas par `server.ts`). |
| `PORT` | Port HTTP/WS (défaut `3000` obligatoire pour AI Studio). |
| `DISABLE_HMR` | Contrôle Vite HMR dans `vite.config.ts`. |

---

## 5. Intégration UI et Interaction avec le Reste de l'Application

- **Points d'activation du switch `Live Gemini`** (tous synchronisés via `useGeminiLive()`, état initial `false`) :
  1. En-tête principal de `src/App.tsx` (lignes 363–391).
  2. Barre audio des menus coulissants `src/components/ElearningAudioBar.tsx` (lignes 236–289, inclut aussi le `<select>` du modèle).
  3. En-tête de fenêtre de cours `src/components/CourseSlideWindow.tsx` (lignes 180–207).
- **Contrôle centralisé des switchs** : `SwitchSettingsModal.tsx` permet de changer `defaultEnabled` et `visible` pour `geminiLive`. Le préréglage *« Tout activer d’office & masquer à l’écran (YouTube épuré) »* laisse explicitement `geminiLive: { defaultEnabled: false, visible: false }`.
- **Dock flottant (`GeminiLiveDock.tsx`)** : rendu conditionnel (`if (!liveEnabled) return null;`), ancré `fixed right-4 bottom-4 z-[65]`, repliable (`panelExpanded`), avec contrôles : vision (`Eye`/`EyeOff`), micro (`Mic`/`MicOff`), réduction, fermeture (`setLiveEnabled(false)`), sélecteur de modèle, bannière d'erreur avec *Réessayer la connexion*, historique des transcriptions, effacement et saisie texte.
- **Exclusion mutuelle avec l'audio E-learning** (`src/hooks/useSlideAudioPlayer.ts:49-50`) :
  ```ts
  const { liveEnabled } = useGeminiLive();
  const effectiveEnabled = enabled && !liveEnabled;
  ```
  Dès que `liveEnabled` passe à `true`, `useSlideAudioPlayer` stoppe immédiatement la lecture `.wav` ou `speechSynthesis` pour éviter toute superposition vocale.

---

## 6. Difficultés Rencontrées, Bugs Résolus et Vigilances

### 6.1 Erreur `code 1011` — Quota Gemini Live dépassé par région/minute
- **Symptôme observé** : `Live connection closed before setup completed (code 1011): Quota exceeded for quota metric 'API requests' and limit 'Request limit per minute for a region'...` (la session se fermait avant même que l'utilisateur puisse parler).
- **Causes** :
  1. Limites RPM/région très basses sur les clés gratuites / sans facturation activée.
  2. L'erreur arrivant sous forme de fermeture WebSocket (`code 1011`) ou d'exception `RESOURCE_EXHAUSTED` / `429`, l'utilisateur recevait un message technique brut sans action possible.
- **Solutions implémentées** :
  1. **Pool multi-clés et rotation round-robin** (`server.ts:42-80`, `255-385`) : `GEMINI_LIVE_API_KEYS` + `GEMINI_API_KEY` créent plusieurs clients `GoogleGenAI` pré-configurés ; `liveClientCursor` tourne à chaque connexion, et en cas d'erreur retryable (`Quota exceeded`, `RESOURCE_EXHAUSTED`, `429`, `1011`, `API key not valid`, `API_KEY_INVALID`) lors du `live.connect`, le serveur essaie automatiquement les autres clés du pool.
  2. **Traduction claire de l'erreur** (`formatGeminiError` dans `server.ts:135-158`) : détection explicite de `code 1011` / `Quota exceeded` / `RESOURCE_EXHAUSTED` / `429` → message actionnable en français orientant vers *Réessayer* ou l'activation de la facturation dans *Settings > Secrets*.
  3. **Bouton de reconnexion directe** (`reconnectSession` dans `GeminiLiveDock.tsx:221-228`) sans avoir à fermer/rouvrir le switch.
  4. **Détection des fermetures quota post-setup** (`server.ts:334-355`) : dans `onclose`, si `!errored && (code === 1011 || reason.includes('quota'))`, un événement `{ type: 'error' }` est émis au lieu d'un simple `{ type: 'closed' }`.
- **⚠️ Subtilité / Piste d'amélioration identifiée dans `server.ts`** :
  - Dans `connectLiveSession` (`server.ts:264-370`), `setupCompleted` est initialisé à `false` et mis à `true` *après* `await slot.client.live.connect(...)`. Les callbacks `onerror` et `onclose` ont `if (!setupCompleted) return;` (lignes 324 et 335). Si `slot.client.live.connect()` résout la promesse dès l'ouverture TCP/WS mais que le serveur Gemini renvoie une fermeture `1011` *avant* l'envoi du `setupComplete` applicatif (ou juste avant la ligne 364), ce callback peut être ignoré ou échapper au `try/catch` de rotation. Pour renforcer encore la robustesse si le bug réapparaît, envisager d'attendre explicitement un signal/timeout ou de propager `onclose` avant setup dans le mécanisme de retry.
  - Également : à la différence de `scripts/generate-elearning-audio.ts` (qui gère un `cooldownUntilByModel` par clé), `server.ts` fait un simple round-robin sans mise en quarantaine temporaire d'une clé en 429.

### 6.2 Blocage / Larsen du Microphone dans `ScriptProcessorNode`
- **Problème** : Sous Chromium, un `ScriptProcessorNode` non connecté à `audioContext.destination` cesse rapidement de déclencher `onaudioprocess` ; à l'inverse, le connecter directement provoque un larsen immédiat.
- **Solution (`GeminiLiveContext.tsx:424-430`)** : Insertion d'un `GainNode` réglé à `gain.value = 0` entre le `processor` et `inCtx.destination`. Le graphe audio reste actif côté navigateur sans aucun retour sonore dans les haut-parleurs.

### 6.3 Collision Audio entre E-learning et Gemini Live
- **Problème** : Les slides E-learning lancent automatiquement des fichiers `.wav` (ou `speechSynthesis`) dès leur ouverture, ce qui parlait par-dessus l'agent Live.
- **Solution (`src/hooks/useSlideAudioPlayer.ts:49-50`)** : `const effectiveEnabled = enabled && !liveEnabled;`. Le lecteur E-learning se met à l'arrêt dès que Live est activé et reprend automatiquement lorsque Live est coupé.

### 6.4 Capture Visuelle dans les Overlays & Auto-Capture du Dock
- **Problème** : Capturer `document.body` quand un menu coulissant ou une modale `fixed` est ouvert peut soit manquer l'overlay, soit inclure le panneau `GeminiLiveDock` lui-même (effet miroir visuel pour l'IA).
- **Solution (`GeminiLiveContext.tsx:112-121`, `273-278`)** :
  - `resolveScreenCaptureNode()` sélectionne le dernier `[role="dialog"]:not([data-recorder-ignore="true"])` actif.
  - `domToCanvas` exclut tout élément portant `data-recorder-ignore="true"`.

### 6.5 Port Unique 3000 & Cohabitation Vite / WebSocket en Environnement Iframe
- **Problème** : L'environnement AI Studio expose uniquement le port `3000`, utilise Vite en middleware avec `DISABLE_HMR=true`, et interdit les serveurs séparés sur un autre port.
- **Solution (`server.ts:188-218`)** :
  - Un seul serveur HTTP (`http.createServer(app)`) écoute sur `0.0.0.0:${PORT || 3000}`.
  - `WebSocketServer({ noServer: true })` intercepte l'événement `upgrade` **uniquement** si `url.pathname === '/api/gemini-live'`, sans interférer avec les autres requêtes.

### 6.6 Gestion du Barge-in (Interruption Vocale) & Absence de Micro
- **Interruption (`interrupted`)** : Lorsqu'un utilisateur coupe la parole à Gemini, l'API émet `content.interrupted = true`. Le serveur relaie `{ type: 'interrupted' }` et le client appelle `stopOutputPlaybackQueue()` pour vider immédiatement les buffers `AudioContext(24000)` déjà programmés.
- **Absence / Refus de microphone** (`GeminiLiveContext.tsx:386-390`) : Au lieu d'avorter la connexion, l'agent affiche un avertissement non bloquant et maintient la session WebSocket ouverte pour l'interaction **texte + vision d'écran**.

### 6.7 Sécurité et Hygiène des Clés API
- **Invariant strict** : Aucune clé API ne doit être préfixée `VITE_` ni stockée en dur dans le code source (`server.ts`, `scripts/generate-elearning-audio.ts`, `src/*`).
- Toute clé passe uniquement par `.env.local` / AI Studio *Settings > Secrets* (`GEMINI_API_KEY`, `GEMINI_LIVE_API_KEYS`).
- En cas d'exposition accidentelle d'une clé dans un historique ou un fichier, celle-ci doit être révoquée/régénérée dans Google AI Studio / Google Cloud Console.
- Note sur `formatGeminiError` (`server.ts:137`) : la fonction vérifie `if (!process.env.GEMINI_API_KEY)` — si l'utilisateur configure uniquement `GEMINI_LIVE_API_KEYS` sans `GEMINI_API_KEY`, cette condition pourrait renvoyer un faux message « Clé manquante » en cas d'autre erreur ; penser à tester `liveAiClients.length === 0 && !process.env.GEMINI_API_KEY` comme dans `connectLiveSession` (ligne 241).

### 6.8 Rappel sur le Script Compagnon TTS (`scripts/generate-elearning-audio.ts`)
- Ce script (hors Live API) a permis de résoudre des contraintes similaires sur la génération vocale batch :
  - **En-tête WAV manquant** : `ensureWavBuffer()` ajoute l'en-tête RIFF 44 octets (`24000 Hz`, mono, 16-bit) si l'API renvoie du PCM brut au lieu d'un conteneur RIFF.
  - **Quota 3 RPM/clé** : cooldown strict de `20500 ms` par clé et par modèle (`--cooldown`), mise en quarantaine `25s` sur 429 RPM ou `1h` sur `PerDay`, et fallback automatique de modèles (`gemini-3.8-flash-tts` → `gemini-3.8-flash-lite-tts` → `gemini-2.5-flash-preview-tts`).

---

## 7. Guide Pratique pour un Agent de Code (Modifications & Extensions)

### 7.1 Scénarios de Modification Fréquents

| Objectif | Fichiers à modifier | Instructions précises |
|---|---|---|
| **Changer de modèle Live ou de mapping** | `server.ts` (`resolveLiveModelConfig`, `/api/health`), `src/contexts/GeminiLiveContext.tsx` (`GeminiLiveModelProfile`, `GEMINI_LIVE_MODEL_OPTIONS`, `loadSavedModel`) | Garder les IDs synchronisés entre client, `/api/health` et `resolveLiveModelConfig`. Vérifier que le modèle cible supporte bien `live.connect` en `v1beta`. |
| **Enrichir le contexte envoyé à Gemini** (ex: texte complet du cours / QCM actuel) | `src/contexts/ScreenRecorderContext.tsx` ou nouveau setter dans `GeminiLiveContext.tsx` | `server.ts` lit déjà `context.details` (jusqu'à 1200 car. dans `buildSystemInstruction`). Aujourd'hui `GeminiLiveContext.tsx` n'envoie que `currentMeta` (`section`, `linkedName`). Ajouter `details` déclenchera automatiquement `contextUpdate`. |
| **Changer la voix par défaut** | `src/contexts/GeminiLiveContext.tsx:410`, `server.ts:254` | Modifier `'Zephyr'` (ou exposer un sélecteur de voix dans `GeminiLiveDock` passé dans le payload `'start'`). |
| **Ajouter du Function Calling (outils vocaux)** | `server.ts` (`config.tools` dans `live.connect` + traitement `message.toolCall` dans `onmessage`), `GeminiLiveContext.tsx` | Relayer les appels d'outils vers le client via WebSocket et renvoyer `session.sendToolResponse(...)` côté serveur (ex : piloter la navigation de slides à la voix). |
| **Remplacer `ScriptProcessorNode` (déprécié) par `AudioWorkletNode`** | `src/contexts/GeminiLiveContext.tsx` + nouveau module worklet dans `public/` ou `src/utils/` | Conserver exactement le format de sortie : **PCM 16-bit little-endian mono à `16000 Hz`** encodé en Base64 (`audio/pcm;rate=16000`). |
| **Améliorer la gestion du pool de clés Live** | `server.ts` (`buildLiveApiKeyList`, `connectLiveSession`, `formatGeminiError`) | S'inspirer du cooldown par clé (`cooldownUntil`) de `scripts/generate-elearning-audio.ts`, et vérifier `liveAiClients.length === 0 && !process.env.GEMINI_API_KEY` dans `formatGeminiError`. |
| **Modifier la cadence ou la résolution vision** | `src/contexts/GeminiLiveContext.tsx` (`sendCurrentScreenFrame`, `visionIntervalRef`) | Respecter les limites Live API (`<= 1 FPS` recommandé, actuellement `1500 ms`, max `960 px`, JPEG `0.68`). |

### 7.2 Invariants à Ne Jamais Casser

1. **`apiVersion: 'v1beta'`** obligatoire sur `GoogleGenAI` pour les sessions `live.connect` (`server.ts:59, 72`).
2. **Filtrage WebSocket sur `/api/gemini-live`** dans `httpServer.on('upgrade')` (`server.ts:209`).
3. **Port `3000` unique** (`server.ts:447`) avec Vite monté via `vite.middlewares` en développement (`server.ts:200`) et `DISABLE_HMR` préservé dans `vite.config.ts`.
4. **Attribut `data-recorder-ignore="true"`** obligatoire sur `GeminiLiveDock` et toute modale utilitaire pour éviter les captures en boucle par `domToCanvas` et par `ScreenRecorderContext`.
5. **Exclusion `!liveEnabled`** dans `src/hooks/useSlideAudioPlayer.ts:50` pour empêcher deux flux vocaux simultanés.
6. **Aucune clé API dans le code client (`src/`)** ni en dur dans le dépôt.

### 7.3 Checklist de Vérification Après Modification

1. **Vérification TypeScript** : `npm run lint` (`tsc --noEmit`).
2. **Build de production** : `npm run build` (`vite build`).
3. **Santé serveur & pool de clés** : démarrer le serveur (`npm run dev` ou `tsx server.ts`) et vérifier `GET http://localhost:3000/api/health` (`ok: true`, `hasApiKey: true`, `liveKeyCount >= 1`).
4. **Test fonctionnel bout-en-bout** : activer le switch *Live Gemini*, vérifier le passage à `En écoute directe`, tester l'envoi d'un prompt texte et vocal, vérifier l'arrêt de l'audio E-learning pendant la session et la reprise après désactivation.
