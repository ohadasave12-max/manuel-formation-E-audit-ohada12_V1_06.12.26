import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

// Charger .env.local puis .env (sans jamais stocker de clés en dur dans le code source)
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

interface AudioConfig {
  model_prefere?: string;
  model_fallback?: string[];
  voice_name?: string;
  style?: string;
  format?: string;
  sample_rate_hz?: number;
  channels?: number;
  bits_per_sample?: number;
}

interface ElearningSlideScript {
  numero: number;
  id: string;
  code?: string;
  parent_slide_id?: string;
  parent_page_titre?: string;
  phase?: string;
  norme?: string;
  page_titre: string;
  headline?: string;
  duree_cible_secondes?: number;
  audio_nom_fichier: string;
  audio_sous_dossier?: string;
  script_audio: string;
}

interface ElearningModuleJson {
  titre: string;
  version: string;
  section: string;
  section_label?: string;
  dossier_scripts: string;
  dossier_audio: string;
  dossier_public_web: string;
  audio_config?: AudioConfig;
  slides: ElearningSlideScript[];
}

interface ApiKeySlot {
  index: number;
  key: string;
  masked: string;
  lastUsedAtByModel: Map<string, number>;
  cooldownUntilByModel: Map<string, number>;
  invalid: boolean;
  successCount: number;
  errorCount: number;
}

const DEFAULT_SCRIPT_PATHS = [
  'Ressources logiciel /Module vidéo E-learning/Page Hero/scripts/page-hero-logiciels.json',
  'Ressources logiciel /Module vidéo E-learning/Page Hero/scripts/page-hero-etapes-mission.json',
];

function parseCliArgs(argv: string[]) {
  const scripts: string[] = [];
  const onlyIds = new Set<string>();
  let modelOverride: string | undefined;
  let voiceOverride: string | undefined;
  let delayMs = 2500;
  let perKeyCooldownMs = 20500; // Sécurise la limite 3 RPM par clé (60s / 3 = 20s)
  let force = false;
  let dryRun = false;
  let exportN8n = false;
  let runAll = false;
  let cliKeys: string[] = [];

  for (const arg of argv) {
    if (arg.startsWith('--script=')) {
      scripts.push(arg.slice('--script='.length));
    } else if (arg === '--all') {
      runAll = true;
    } else if (arg.startsWith('--only=')) {
      arg.slice('--only='.length)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((s) => onlyIds.add(s));
    } else if (arg.startsWith('--model=')) {
      modelOverride = arg.slice('--model='.length).trim();
    } else if (arg.startsWith('--voice=')) {
      voiceOverride = arg.slice('--voice='.length).trim();
    } else if (arg.startsWith('--delay=')) {
      const parsed = Number(arg.slice('--delay='.length));
      if (!Number.isNaN(parsed) && parsed >= 0) delayMs = parsed;
    } else if (arg.startsWith('--cooldown=')) {
      const parsed = Number(arg.slice('--cooldown='.length));
      if (!Number.isNaN(parsed) && parsed >= 0) perKeyCooldownMs = parsed;
    } else if (arg.startsWith('--keys=')) {
      cliKeys = parseKeyList(arg.slice('--keys='.length));
    } else if (arg === '--force') {
      force = true;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--export-n8n') {
      exportN8n = true;
    }
  }

  return {
    scripts: scripts.length > 0 ? scripts : runAll ? DEFAULT_SCRIPT_PATHS : [DEFAULT_SCRIPT_PATHS[0]],
    onlyIds,
    modelOverride,
    voiceOverride,
    delayMs,
    perKeyCooldownMs,
    force,
    dryRun,
    exportN8n,
    cliKeys,
  };
}

function parseKeyList(raw: string | undefined): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const arr = JSON.parse(trimmed);
      if (Array.isArray(arr)) {
        return arr.map((k) => String(k).trim()).filter(Boolean);
      }
    } catch {
      // Fallback en split classique
    }
  }
  return trimmed
    .split(/[\s,;]+/)
    .map((s) => s.replace(/^["']|["']$/g, '').trim())
    .filter((s) => s.length > 10 && !s.startsWith('KEY_') && s !== 'MY_GEMINI_API_KEY');
}

function loadApiKeyPool(cliKeys: string[]): ApiKeySlot[] {
  const rawKeys: string[] = [...cliKeys];

  if (rawKeys.length === 0) {
    rawKeys.push(...parseKeyList(process.env.GEMINI_TTS_API_KEYS));
  }

  // Supporter aussi GEMINI_API_KEY_1, GEMINI_API_KEY_2, ... GEMINI_API_KEY_20
  for (let i = 1; i <= 20; i++) {
    const k = process.env[`GEMINI_API_KEY_${i}`];
    if (k && !k.startsWith('KEY_') && k !== 'MY_GEMINI_API_KEY') {
      rawKeys.push(k.trim());
    }
  }

  if (rawKeys.length === 0 && process.env.GEMINI_API_KEY) {
    const single = process.env.GEMINI_API_KEY.trim();
    if (single && single !== 'MY_GEMINI_API_KEY') {
      rawKeys.push(single);
    }
  }

  const uniqueKeys = Array.from(new Set(rawKeys));
  return uniqueKeys.map((key, index) => ({
    index,
    key,
    masked: `${key.slice(0, 6)}...${key.slice(-4)}`,
    lastUsedAtByModel: new Map<string, number>(),
    cooldownUntilByModel: new Map<string, number>(),
    invalid: false,
    successCount: 0,
    errorCount: 0,
  }));
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Convertit un flux PCM 24kHz 16-bit mono brut en fichier WAV complet (en-tête RIFF 44 octets),
 * fidèle au nœud n8n "Convert PCM to WAV9".
 * Si les données commencent déjà par "RIFF" (cas par défaut de Gemini 3.8 TTS), retourne tel quel.
 */
function ensureWavBuffer(rawBuffer: Buffer, sampleRate = 24000, numChannels = 1, bitsPerSample = 16): Buffer {
  if (rawBuffer.length >= 12 && rawBuffer.subarray(0, 4).toString('ascii') === 'RIFF') {
    return rawBuffer;
  }

  const pcmLength = rawBuffer.length;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;

  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcmLength, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // Taille du sous-bloc fmt (PCM = 16)
  header.writeUInt16LE(1, 20); // Format audio PCM = 1
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcmLength, 40);

  return Buffer.concat([header, rawBuffer]);
}

function isValidWavFile(filePath: string): boolean {
  try {
    if (!fs.existsSync(filePath)) return false;
    const stat = fs.statSync(filePath);
    if (stat.size < 1024) return false;
    const fd = fs.openSync(filePath, 'r');
    const head = Buffer.alloc(4);
    fs.readSync(fd, head, 0, 4, 0);
    fs.closeSync(fd);
    return head.toString('ascii') === 'RIFF';
  } catch {
    return false;
  }
}

async function callGeminiTts(params: {
  apiKey: string;
  model: string;
  voiceName: string;
  style?: string;
  text: string;
}): Promise<{ ok: true; audioBuffer: Buffer; mimeType: string } | { ok: false; status: number; message: string }> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    params.model
  )}:generateContent?key=${encodeURIComponent(params.apiKey)}`;

  const useSpeechMetadata = params.model.includes('3.8');
  const partPayload: Record<string, unknown> = { text: params.text };
  if (useSpeechMetadata && params.style) {
    partPayload.speechMetadata = { style: params.style };
  }

  const body = {
    contents: [
      {
        role: 'user',
        parts: [partPayload],
      },
    ],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: params.voiceName,
          },
        },
      },
    },
  };

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'aistudio-build',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { ok: false, status: res.status, message: errText.slice(0, 400) };
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            inlineData?: { data?: string; mimeType?: string };
          }>;
        };
      }>;
    };

    const inlineData = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
    if (!inlineData?.data) {
      return { ok: false, status: 500, message: 'Réponse API sans données audio inlineData.' };
    }

    return {
      ok: true,
      audioBuffer: Buffer.from(inlineData.data, 'base64'),
      mimeType: inlineData.mimeType || 'audio/L16',
    };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

async function pickNextKeySlot(
  pool: ApiKeySlot[],
  cursorRef: { value: number },
  model: string,
  perKeyCooldownMs: number
): Promise<ApiKeySlot | null> {
  const usable = pool.filter((s) => !s.invalid);
  if (usable.length === 0) return null;

  const now = Date.now();
  // Chercher d'abord une clé disponible immédiatement en rotation pour ce modèle
  for (let offset = 0; offset < pool.length; offset++) {
    const idx = (cursorRef.value + offset) % pool.length;
    const slot = pool[idx];
    if (slot.invalid) continue;
    const cd = slot.cooldownUntilByModel.get(model) ?? 0;
    const last = slot.lastUsedAtByModel.get(model) ?? 0;
    const earliestReady = Math.max(cd, last > 0 ? last + perKeyCooldownMs : 0);
    if (earliestReady <= now) {
      cursorRef.value = (idx + 1) % pool.length;
      return slot;
    }
  }

  // Sinon attendre la clé qui se libère le plus tôt (si attente <= 65s)
  let bestSlot = usable[0];
  let bestReadyAt = Math.max(
    bestSlot.cooldownUntilByModel.get(model) ?? 0,
    (bestSlot.lastUsedAtByModel.get(model) ?? 0) > 0
      ? (bestSlot.lastUsedAtByModel.get(model) ?? 0) + perKeyCooldownMs
      : 0
  );
  for (const slot of usable) {
    const cd = slot.cooldownUntilByModel.get(model) ?? 0;
    const last = slot.lastUsedAtByModel.get(model) ?? 0;
    const readyAt = Math.max(cd, last > 0 ? last + perKeyCooldownMs : 0);
    if (readyAt < bestReadyAt) {
      bestReadyAt = readyAt;
      bestSlot = slot;
    }
  }

  const waitMs = Math.max(0, bestReadyAt - now);
  if (waitMs > 90_000) {
    // Quota journalier atteint sur toutes les clés pour ce modèle -> passer au modèle suivant
    return null;
  }
  if (waitMs > 0) {
    console.log(
      `  [Rotation clés · ${model}] Attente de ${(waitMs / 1000).toFixed(1)}s avant réutilisation de la clé #${bestSlot.index + 1} (${bestSlot.masked})...`
    );
    await sleep(waitMs);
  }
  cursorRef.value = (bestSlot.index + 1) % pool.length;
  return bestSlot;
}

async function generateSlideWithRotation(params: {
  slide: ElearningSlideScript;
  pool: ApiKeySlot[];
  cursorRef: { value: number };
  modelsToTry: string[];
  voiceName: string;
  style?: string;
  perKeyCooldownMs: number;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
}): Promise<{ wavBuffer: Buffer; modelUsed: string; keyMasked: string } | null> {
  for (const model of params.modelsToTry) {
    const maxAttemptsForModel = Math.max(params.pool.length * 2, 3);
    let modelNotFoundCount = 0;

    for (let attempt = 0; attempt < maxAttemptsForModel; attempt++) {
      const slot = await pickNextKeySlot(
        params.pool,
        params.cursorRef,
        model,
        params.perKeyCooldownMs
      );
      if (!slot) {
        console.log(`  [Fallback modèle] Quota atteint ou clés épuisées pour ${model}, passage au modèle suivant...`);
        break;
      }

      slot.lastUsedAtByModel.set(model, Date.now());
      const result = await callGeminiTts({
        apiKey: slot.key,
        model,
        voiceName: params.voiceName,
        style: params.style,
        text: params.slide.script_audio,
      });

      if (result.ok) {
        slot.successCount++;
        const wavBuffer = ensureWavBuffer(
          result.audioBuffer,
          params.sampleRate,
          params.channels,
          params.bitsPerSample
        );
        return { wavBuffer, modelUsed: model, keyMasked: slot.masked };
      }

      slot.errorCount++;
      console.warn(
        `  [Clé #${slot.index + 1} ${slot.masked} · ${model}] Échec HTTP ${result.status}: ${result.message.slice(0, 140)}`
      );

      if (result.status === 404) {
        modelNotFoundCount++;
        if (modelNotFoundCount >= 2 || modelNotFoundCount >= params.pool.filter((s) => !s.invalid).length) {
          console.log(`  [Fallback modèle] Modèle ${model} indisponible, passage au modèle suivant...`);
          break;
        }
      } else if (result.status === 429) {
        const isDailyQuota =
          result.message.includes('PerDay') || result.message.includes('per_day');
        slot.cooldownUntilByModel.set(
          model,
          Date.now() + (isDailyQuota ? 3_600_000 : 25_000)
        );
      } else if (result.status === 400 || result.status === 401 || result.status === 403) {
        if (
          result.message.includes('API_KEY_INVALID') ||
          result.message.includes('API key not valid') ||
          result.message.includes('PERMISSION_DENIED')
        ) {
          slot.invalid = true;
        } else {
          break;
        }
      } else {
        slot.cooldownUntilByModel.set(model, Date.now() + 10_000);
      }
    }
  }

  return null;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  const pool = loadApiKeyPool(opts.cliKeys);

  console.log('=== Générateur Audio E-learning Local (Clés API Rotatives) ===');
  console.log(`Pool de clés détecté : ${pool.length} clé(s)`);

  if (!opts.dryRun && pool.length === 0) {
    console.error(
      'Aucune clé API trouvée. Configurez GEMINI_TTS_API_KEYS dans .env.local ou passez --keys=CLE1,CLE2,...'
    );
    process.exit(1);
  }

  const keyCursor = { value: 0 };
  let generatedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (const relScriptPath of opts.scripts) {
    const absScriptPath = path.resolve(process.cwd(), relScriptPath);
    if (!fs.existsSync(absScriptPath)) {
      console.error(`Fichier script introuvable : ${relScriptPath}`);
      continue;
    }

    const moduleData = JSON.parse(fs.readFileSync(absScriptPath, 'utf-8')) as ElearningModuleJson;
    const cfg = moduleData.audio_config ?? {};
    const primaryModel = opts.modelOverride || cfg.model_prefere || 'gemini-3.8-flash-tts';
    const fallbackModels = cfg.model_fallback ?? ['gemini-3.8-flash-lite-tts', 'gemini-2.5-flash-preview-tts'];
    const modelsToTry = Array.from(new Set([primaryModel, ...fallbackModels]));
    const voiceName = opts.voiceOverride || cfg.voice_name || 'Zephyr';
    const sampleRate = cfg.sample_rate_hz ?? 24000;
    const channels = cfg.channels ?? 1;
    const bitsPerSample = cfg.bits_per_sample ?? 16;

    const archiveAudioDir = path.resolve(process.cwd(), moduleData.dossier_audio);
    const publicAudioDir = path.resolve(
      process.cwd(),
      'public',
      moduleData.dossier_public_web.replace(/^\/+/, '')
    );

    fs.mkdirSync(archiveAudioDir, { recursive: true });
    fs.mkdirSync(publicAudioDir, { recursive: true });

    if (opts.exportN8n) {
      const n8nArray = moduleData.slides.map((s) => ({
        [s.page_titre]: s.script_audio,
      }));
      const n8nOutPath = path.join(
        path.dirname(absScriptPath),
        `n8n-${path.basename(absScriptPath)}`
      );
      fs.writeFileSync(n8nOutPath, JSON.stringify(n8nArray, null, 2), 'utf-8');
      console.log(`Export n8n écrit : ${n8nOutPath}`);
    }

    const slidesToProcess = moduleData.slides.filter((slide) => {
      if (opts.onlyIds.size === 0) return true;
      return (
        opts.onlyIds.has(slide.id) ||
        opts.onlyIds.has(String(slide.numero)) ||
        opts.onlyIds.has(slide.page_titre)
      );
    });

    console.log(
      `\nModule : ${moduleData.titre} (${slidesToProcess.length} segment(s) · Modèles : ${modelsToTry.join(' -> ')})`
    );

    for (let i = 0; i < slidesToProcess.length; i++) {
      const slide = slidesToProcess[i];
      const archiveTarget = path.join(archiveAudioDir, slide.audio_nom_fichier);
      const publicTarget = path.join(publicAudioDir, slide.audio_nom_fichier);

      if (!opts.force && isValidWavFile(archiveTarget)) {
        if (!isValidWavFile(publicTarget)) {
          fs.copyFileSync(archiveTarget, publicTarget);
        }
        console.log(`  [Skip] "${slide.audio_nom_fichier}" déjà généré et valide.`);
        skippedCount++;
        continue;
      }

      if (opts.dryRun) {
        const keySlotIdx = pool.length > 0 ? i % pool.length : 0;
        console.log(
          `  [Dry-run] Slide ${slide.numero} -> "${slide.audio_nom_fichier}" (Clé #${keySlotIdx + 1}, ${slide.script_audio.length} caractères)`
        );
        continue;
      }

      console.log(`  [TTS] Génération de "${slide.audio_nom_fichier}" (${slide.page_titre})...`);
      const res = await generateSlideWithRotation({
        slide,
        pool,
        cursorRef: keyCursor,
        modelsToTry,
        voiceName,
        style: cfg.style,
        perKeyCooldownMs: opts.perKeyCooldownMs,
        sampleRate,
        channels,
        bitsPerSample,
      });

      if (!res) {
        failedCount++;
        console.error(`  [Échec] Impossible de générer "${slide.audio_nom_fichier}".`);
        continue;
      }

      fs.writeFileSync(archiveTarget, res.wavBuffer);
      fs.writeFileSync(publicTarget, res.wavBuffer);
      generatedCount++;
      console.log(
        `  [OK] "${slide.audio_nom_fichier}" (${(res.wavBuffer.length / 1024).toFixed(1)} Ko · ${res.modelUsed} · Clé ${res.keyMasked})`
      );

      if (i < slidesToProcess.length - 1 && opts.delayMs > 0) {
        await sleep(opts.delayMs);
      }
    }
  }

  console.log(
    `\nRésumé : ${generatedCount} généré(s), ${skippedCount} déjà présent(s), ${failedCount} en échec.`
  );
  if (failedCount > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Erreur fatale du script TTS :', err);
  process.exit(1);
});
