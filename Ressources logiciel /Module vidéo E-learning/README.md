# Module Vidéo E-learning (Audio + Slides)

Ce dossier regroupe les extractions JSON réutilisables et les fichiers audio `.wav` permettant de simuler des vidéos de formation E-learning synchronisées avec les slides de la plateforme.

## Structure par section

Chaque section dispose de deux sous-dossiers :

- `scripts/` : fichiers `.json` conformes au modèle `schema-elearning-module.json` (plus les exports compatibles n8n `n8n-*.json`)
- `audio/` : fichiers `.wav` nommés exactement d'après le titre de la page, sous-page ou section liée (miroir web généré automatiquement dans `/public/audio/...`)

## Génération audio locale avec clés rotatives

1. Copiez `.env.example` vers `.env.local` et renseignez votre pool de clés API Google AI Studio (séparées par des virgules) dans `GEMINI_TTS_API_KEYS`.
2. Lancez la génération locale sur la Page Hero (5 slides principales) :
   ```bash
   npm run tts:generate
   ```
3. Ou générez l'ensemble (slides principales + 36 sous-pages explorateur) :
   ```bash
   npm run tts:generate -- --all
   ```

Le script utilise en priorité `gemini-3.8-flash-tts` (avec rotation automatique entre vos clés pour respecter la limite de 3 RPM par clé, bascule immédiate sur la clé suivante en cas de `429`, et repli automatique sur `gemini-3.8-flash-lite-tts` / `gemini-2.5-flash-preview-tts` si nécessaire). Les fichiers `.wav` (24 kHz, mono, 16-bit PCM) sont écrits simultanément dans `Page Hero/audio/` et `public/audio/page-hero/`.
