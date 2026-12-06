import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GoogleGenAI,
  InteractionStatus,
  Modality,
  ThinkingLevel,
  type LiveServerMessage,
} from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '.env.local') });
dotenv.config({ path: path.resolve(__dirname, '.env') });

export type GeminiLiveModelProfile =
  | 'gemini-4-live'
  | 'gemini-3.8-live'
  | 'gemini-3.8-live-thinking';

interface LiveContextPayload {
  section?: string;
  linkedName?: string;
  details?: string;
}

interface ClientLiveMessage {
  type: 'start' | 'audio' | 'video' | 'text' | 'contextUpdate' | 'stop';
  modelProfile?: GeminiLiveModelProfile;
  voiceName?: string;
  context?: LiveContextPayload;
  data?: string;
  text?: string;
}

function buildLiveApiKeyList(): string[] {
  const poolKeys = (process.env.GEMINI_LIVE_API_KEYS || '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
  const primary = (process.env.GEMINI_API_KEY || '').trim();
  const combined = [...poolKeys, ...(primary ? [primary] : [])];
  return Array.from(new Set(combined));
}

const LIVE_API_KEYS = buildLiveApiKeyList();

// Clients module-scope dédiés au Live API (requiert apiVersion: 'v1beta')
const liveAiClients: { label: string; client: GoogleGenAI }[] = LIVE_API_KEYS.map((key, idx) => ({
  label: `live-key-${idx + 1}`,
  client: new GoogleGenAI({
    apiKey: key,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  }),
}));

const liveAi =
  liveAiClients[0]?.client ??
  new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY || '',
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

let liveClientCursor = 0;

function resolveLiveModelConfig(profile: GeminiLiveModelProfile | undefined): {
  model: string;
  label: string;
  thinkingConfig?: { thinkingLevel: ThinkingLevel };
} {
  switch (profile) {
    case 'gemini-3.8-live':
      return {
        model: 'gemini-4-live',
        label: 'Gemini 3.8 Live',
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
      };
    case 'gemini-3.8-live-thinking':
      return {
        model: 'gemini-4-live',
        label: 'Gemini 3.8 Live Extended Thinking',
        thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
      };
    case 'gemini-4-live':
    default:
      return {
        model: 'gemini-4-live',
        label: 'Gemini 4 Live',
      };
  }
}

function buildSystemInstruction(context?: LiveContextPayload): string {
  const section = context?.section?.trim() || 'Sommaire général';
  const linkedName = context?.linkedName?.trim() || 'Suite E-audit';
  const details = context?.details?.trim();

  const lines = [
    "Tu es l'assistant formateur expert de la suite logicielle E-audit (E-audit learning).",
    'Tu réponds en français clair, naturel, concis et pédagogique, adapté à une conversation vocale en direct.',
    'La suite E-audit comprend 6 logiciels principaux : E-audit Pro, E-cartographie, E-audit Plan, E-revision, E-control et E-cia Exam, avec une approche conforme aux normes CRIPP / IFACI et à la règle des 30 secondes du menu Démarrer.',
    `Contexte actuellement affiché à l'apprenant : Section "${section}" — Élément "${linkedName}".`,
  ];

  if (details) {
    lines.push(`Contenu ou script de référence actuel : ${details.slice(0, 1200)}`);
  }

  lines.push(
    "Tu peux recevoir des captures visuelles régulières de l'écran de formation de l'apprenant : décris avec précision ce qui est visible à l'écran lorsque l'apprenant te le demande."
  );
  lines.push(
    "Aide l'apprenant à comprendre les étapes de mission, les commandes, les assertions, les feuilles de travail ou les contrôles, en donnant des exemples pratiques concrets sans longs monologues."
  );

  return lines.join('\n');
}

function formatGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Erreur inconnue');
  if (!process.env.GEMINI_API_KEY) {
    return 'Clé API Gemini manquante sur le serveur. Ajoutez GEMINI_API_KEY dans Settings > Secrets.';
  }
  if (
    raw.includes('Quota exceeded') ||
    raw.includes('RESOURCE_EXHAUSTED') ||
    raw.includes('429') ||
    raw.includes('code 1011')
  ) {
    return "Quota API Gemini Live dépassé pour cette région ou cette clé (limite par minute). Patientez quelques instants puis cliquez sur Réessayer, ou sélectionnez une clé avec facturation activée dans Settings > Secrets.";
  }
  if (
    raw.includes('PERMISSION_DENIED') ||
    raw.includes('403') ||
    raw.includes('API_KEY_INVALID') ||
    raw.includes('API key not valid') ||
    raw.includes('400')
  ) {
    return `Clé API invalide ou refusée (${raw}). Vérifiez GEMINI_API_KEY dans Settings > Secrets.`;
  }
  return raw;
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasApiKey: liveAiClients.length > 0 || Boolean(process.env.GEMINI_API_KEY),
      liveKeyCount: liveAiClients.length,
      liveEndpoint: '/api/gemini-live',
      models: [
        { id: 'gemini-4-live', label: 'Gemini 4 Live', default: true },
        { id: 'gemini-3.8-live', label: 'Gemini 3.8 Live', default: false },
        {
          id: 'gemini-3.8-live-thinking',
          label: 'Gemini 3.8 Live Extended Thinking',
          default: false,
        },
      ],
    });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
      if (url.pathname === '/api/gemini-live') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (clientWs) => {
    type LiveSession = Awaited<ReturnType<typeof liveAi.live.connect>>;
    let session: LiveSession | null = null;
    let isStarting = false;
    let clientClosed = false;

    const closeSession = () => {
      if (session) {
        try {
          session.close();
        } catch {
          // Ignore close errors
        }
        session = null;
      }
    };

    const connectLiveSession = async (msg: ClientLiveMessage) => {
      if (isStarting || clientClosed) return;
      const clientsToUse =
        liveAiClients.length > 0 ? liveAiClients : [{ label: 'default', client: liveAi }];

      if (liveAiClients.length === 0 && !process.env.GEMINI_API_KEY) {
        sendJson(clientWs, {
          type: 'error',
          message:
            'Clé API Gemini manquante sur le serveur. Ajoutez GEMINI_API_KEY dans Settings > Secrets pour démarrer le mode Live.',
        });
        return;
      }

      isStarting = true;
      closeSession();

      const resolved = resolveLiveModelConfig(msg.modelProfile);
      const voiceName = msg.voiceName || 'Zephyr';
      const startIndex = liveClientCursor % clientsToUse.length;
      liveClientCursor = (liveClientCursor + 1) % clientsToUse.length;

      let lastErr: unknown = null;

      try {
        for (let attempt = 0; attempt < clientsToUse.length; attempt++) {
          if (clientClosed) return;
          const slot = clientsToUse[(startIndex + attempt) % clientsToUse.length];
          let setupCompleted = false;
          let errored = false;

          try {
            const connectedSession = await slot.client.live.connect({
              model: resolved.model,
              config: {
                responseModalities: [Modality.AUDIO],
                speechConfig: {
                  voiceConfig: { prebuiltVoiceConfig: { voiceName } },
                },
                inputAudioTranscription: {},
                outputAudioTranscription: {},
                ...(resolved.thinkingConfig ? { thinkingConfig: resolved.thinkingConfig } : {}),
                systemInstruction: buildSystemInstruction(msg.context),
              },
              callbacks: {
                onmessage: (message: LiveServerMessage) => {
                  const content = message.serverContent;
                  if (!content) return;

                  if (content.inputTranscription?.text) {
                    sendJson(clientWs, {
                      type: 'inputTranscript',
                      text: content.inputTranscription.text,
                    });
                  }

                  if (content.outputTranscription?.text) {
                    sendJson(clientWs, {
                      type: 'outputTranscript',
                      text: content.outputTranscription.text,
                    });
                  }

                  for (const part of content.modelTurn?.parts ?? []) {
                    if (part.inlineData?.data) {
                      sendJson(clientWs, {
                        type: 'audio',
                        data: part.inlineData.data,
                      });
                    }
                  }

                  if (content.interrupted) {
                    sendJson(clientWs, { type: 'interrupted' });
                  }

                  if (content.turnComplete) {
                    sendJson(clientWs, { type: 'turnComplete' });
                  }

                  if (content.interactionStatus === InteractionStatus.IN_PROGRESS) {
                    sendJson(clientWs, { type: 'interactionStatus', status: 'IN_PROGRESS' });
                  } else if (content.interactionStatus === InteractionStatus.IDLE) {
                    sendJson(clientWs, { type: 'interactionStatus', status: 'IDLE' });
                  }
                },
                onerror: (errEvent) => {
                  errored = true;
                  if (!setupCompleted) return;
                  const errMsg =
                    errEvent && typeof errEvent === 'object' && 'message' in errEvent
                      ? String((errEvent as { message: unknown }).message)
                      : 'Erreur de session Gemini Live';
                  sendJson(clientWs, {
                    type: 'error',
                    message: formatGeminiError(errMsg),
                  });
                },
                onclose: (closeEvt) => {
                  if (!setupCompleted) return;
                  const reason =
                    closeEvt && typeof closeEvt === 'object' && 'reason' in closeEvt
                      ? String((closeEvt as { reason: unknown }).reason || '')
                      : '';
                  const code =
                    closeEvt && typeof closeEvt === 'object' && 'code' in closeEvt
                      ? Number((closeEvt as { code: unknown }).code || 0)
                      : 0;
                  if (!errored && (code === 1011 || reason.toLowerCase().includes('quota'))) {
                    sendJson(clientWs, {
                      type: 'error',
                      message: formatGeminiError(reason || `code ${code}`),
                    });
                  } else {
                    sendJson(clientWs, {
                      type: 'closed',
                      reason,
                    });
                  }
                },
              },
            });

            if (clientClosed) {
              connectedSession.close();
              return;
            }
            session = connectedSession;
            setupCompleted = true;
            sendJson(clientWs, {
              type: 'ready',
              modelProfile: msg.modelProfile ?? 'gemini-4-live',
              modelLabel: resolved.label,
            });
            return;
          } catch (err) {
            lastErr = err;
            const raw = err instanceof Error ? err.message : String(err ?? '');
            const retryable =
              raw.includes('Quota exceeded') ||
              raw.includes('RESOURCE_EXHAUSTED') ||
              raw.includes('429') ||
              raw.includes('1011') ||
              raw.includes('API key not valid') ||
              raw.includes('API_KEY_INVALID');
            if (!retryable || attempt === clientsToUse.length - 1) {
              break;
            }
          }
        }

        if (lastErr) {
          sendJson(clientWs, {
            type: 'error',
            message: formatGeminiError(lastErr),
          });
        }
      } finally {
        isStarting = false;
      }
    };

    clientWs.on('message', (rawData) => {
      let msg: ClientLiveMessage;
      try {
        msg = JSON.parse(rawData.toString()) as ClientLiveMessage;
      } catch {
        return;
      }

      if (msg.type === 'start') {
        void connectLiveSession(msg);
        return;
      }

      if (msg.type === 'stop') {
        closeSession();
        sendJson(clientWs, { type: 'closed', reason: 'Arrêté par utilisateur' });
        return;
      }

      if (!session) return;

      if (msg.type === 'audio' && msg.data) {
        session.sendRealtimeInput({
          audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
        });
      } else if (msg.type === 'video' && msg.data) {
        session.sendRealtimeInput({
          video: { data: msg.data, mimeType: 'image/jpeg' },
        });
      } else if (msg.type === 'text' && msg.text) {
        session.sendRealtimeInput({ text: msg.text });
      } else if (msg.type === 'contextUpdate' && msg.context) {
        try {
          session.sendContextUpdate({
            systemInstruction: buildSystemInstruction(msg.context),
          });
        } catch {
          // Ignore if session closing
        }
      }
    });

    clientWs.on('close', () => {
      clientClosed = true;
      closeSession();
    });
  });

  // Fallback check if dist exists in production
  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    const mode = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve(__dirname, 'dist'))
      ? 'production'
      : 'development';
    console.log(`E-audit server (${mode}) listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
