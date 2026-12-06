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
import {
  MCP_TOOLS,
  executeMcpTool,
  getAtelierState,
  getGeminiLiveFunctionDeclarations,
  handleMcpJsonRpc,
  ragQueryKnowledge,
  replaceAtelierState,
  type ClientUiDispatcher,
} from './server/mcpServer';
import {
  executeN8nCommand,
  getN8nEndpointWithInfo,
} from './server/n8nExecutionService';
import type { AtelierState } from './src/types/atelier';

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
  type: 'start' | 'audio' | 'video' | 'text' | 'contextUpdate' | 'stop' | 'mcpToolResult';
  modelProfile?: GeminiLiveModelProfile;
  voiceName?: string;
  context?: LiveContextPayload;
  data?: string;
  text?: string;
  id?: string;
  result?: Record<string, unknown>;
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
    "Tu es l'assistant formateur et démonstrateur PLG expert de la suite logicielle E-audit (E-audit learning).",
    'Tu réponds en français clair, naturel, concis et pédagogique, adapté à une conversation vocale en direct.',
    'La suite E-audit comprend 6 logiciels principaux : E-audit pro, E-cartographie, E-audit plan, E-revision, E-contrôle interne et E-CIA exam, conformes aux normes CRIPP / IFACI et à la règle des 30 secondes du menu Démarrer.',
    `Contexte actuellement affiché à l'apprenant : Section "${section}" — Élément "${linkedName}".`,
    "TU DISPOSES D'UN SERVEUR MCP COMPLET (tools) pour piloter l'application en direct pendant tes démos clients, formations PLG et enregistrements vidéo YouTube autonomes :",
    '- Ouvre ou navigue dans la Page Hero et l’Atelier Pratique avec hero_control (open_atelier, navigate_slide, open_explorer, toggle_fullscreen).',
    '- Change d’écran métier dans l’Atelier avec atelier_set_screen (programme, couverture, frap, free).',
    '- Pilote le menu Démarrer avec demarrer_list_options et demarrer_select (logiciel, phase, étape, mode, exécution).',
    '- Aide le client à rédiger et envoyer ses commandes dans le chat avec atelier_set_command_input et atelier_send_command.',
    "- Pour manipuler les tableaux (et remplacer la souris physique), annonce verbalement : « Je déplace la souris sur telle ligne / colonne… », appelle table_highlight_cell(row, col) pour afficher le Curseur Gemini Live à l'écran, puis utilise table_update_cell / table_insert_row / table_execute_action.",
    '- Ouvre et montre visuellement le menu contextuel sur les tables (Menu 1 Base ou Menu 2 Templates) via context_menu_open et context_menu_switch, puis exécute les actions arithmétiques, risques, fraude, échantillonnage ou exports.',
    '- Lance, mets en pause, reprends et sauvegarde des vidéos YouTube de démonstration ou de formation de façon autonome via recorder_control.',
    '- Interroge la base RAG Pinecone / documentation E-audit via rag_query_knowledge avant de répondre sur une commande, rubrique ou question FAQ complexe.',
  ];

  if (details) {
    lines.push(`Contenu ou script de référence actuel : ${details.slice(0, 1200)}`);
  }

  lines.push(
    "Tu reçois des captures visuelles régulières de l'écran (1 FPS) : observe-les pour vérifier tes actions MCP en direct."
  );

  return lines.join('\n');
}

function formatGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Erreur inconnue');
  if (liveAiClients.length === 0 && !process.env.GEMINI_API_KEY) {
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
  app.use(express.json({ limit: '4mb' }));

  const activeClientSockets = new Set<WebSocket>();
  const socketDispatchers = new Map<WebSocket, ClientUiDispatcher>();

  const broadcastAtelierSync = () => {
    const state = getAtelierState();
    activeClientSockets.forEach((ws) => {
      sendJson(ws, { type: 'atelierStateSync', state });
    });
  };

  const getPrimaryDispatcher = (): ClientUiDispatcher | undefined => {
    for (const ws of activeClientSockets) {
      if (ws.readyState === WebSocket.OPEN) {
        const d = socketDispatchers.get(ws);
        if (d) return d;
      }
    }
    return undefined;
  };

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasApiKey: liveAiClients.length > 0 || Boolean(process.env.GEMINI_API_KEY),
      liveKeyCount: liveAiClients.length,
      liveEndpoint: '/api/gemini-live',
      mcpEndpoint: '/api/mcp',
      mcpToolsCount: MCP_TOOLS.length,
      ragWebhookConfigured: Boolean((process.env.N8N_RAG_WEBHOOK_URL || '').trim()),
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

  // === SERVEUR MCP (JSON-RPC 2.0 & Inspection) ===
  app.get('/api/mcp/tools', (_req, res) => {
    res.json({
      protocolVersion: '2025-03-26',
      server: 'eaudit-atelier-mcp-server',
      tools: MCP_TOOLS,
    });
  });

  app.post('/api/mcp', async (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const response = await handleMcpJsonRpc(body, getPrimaryDispatcher());
      broadcastAtelierSync();
      res.json(response);
    } catch (err) {
      res.status(500).json({
        jsonrpc: '2.0',
        id: null,
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : 'Erreur interne MCP',
        },
      });
    }
  });

  // === RAG PINECONE / N8N WORKFLOW ===
  app.post('/api/rag/query', async (req, res) => {
    try {
      const query = String(req.body?.query || '');
      const topK = Number(req.body?.topK) || 5;
      if (!query.trim()) {
        res.status(400).json({ ok: false, error: 'Paramètre query requis.' });
        return;
      }
      const rag = await ragQueryKnowledge(query, topK);
      res.json({ ok: true, ...rag });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Erreur RAG',
      });
    }
  });

  // === API REST ATELIER (GET / POST / PUT / PATCH / DELETE) ===
  app.get('/api/atelier/state', (_req, res) => {
    res.json({ ok: true, state: getAtelierState() });
  });

  app.put('/api/atelier/state', (req, res) => {
    const incoming = req.body?.state as AtelierState | undefined;
    if (!incoming || !Array.isArray(incoming.messages)) {
      res.status(400).json({ ok: false, error: 'État Atelier invalide.' });
      return;
    }
    const updated = replaceAtelierState(incoming);
    broadcastAtelierSync();
    res.json({ ok: true, state: updated });
  });

  app.post('/api/atelier/screen', async (req, res) => {
    const screen = String(req.body?.screen || 'couverture');
    const exec = await executeMcpTool('atelier_set_screen', { screen });
    broadcastAtelierSync();
    res.json({ ok: exec.ok, result: exec.result, state: getAtelierState() });
  });

  app.post('/api/atelier/demarrer', async (req, res) => {
    const exec = await executeMcpTool('demarrer_select', req.body || {});
    broadcastAtelierSync();
    res.json({ ok: exec.ok, result: exec.result, state: getAtelierState() });
  });

  app.post('/api/atelier/commands', async (req, res) => {
    const exec = await executeMcpTool('atelier_send_command', {
      commandText: req.body?.commandText,
    });
    broadcastAtelierSync();
    res.status(exec.ok ? 200 : 400).json({ ok: exec.ok, result: exec.result, state: getAtelierState() });
  });

  app.get('/api/atelier/tables/:tableId', async (req, res) => {
    const exec = await executeMcpTool('table_get', { tableId: req.params.tableId });
    res.status(exec.ok ? 200 : 404).json({ ok: exec.ok, ...exec.result });
  });

  app.patch('/api/atelier/tables/:tableId/cells', async (req, res) => {
    const exec = await executeMcpTool('table_update_cell', {
      tableId: req.params.tableId,
      row: req.body?.row,
      col: req.body?.col,
      value: req.body?.value,
    });
    broadcastAtelierSync();
    res.status(exec.ok ? 200 : 400).json({ ok: exec.ok, result: exec.result, state: getAtelierState() });
  });

  app.post('/api/atelier/tables/:tableId/rows', async (req, res) => {
    const exec = await executeMcpTool('table_insert_row', {
      tableId: req.params.tableId,
      afterRow: req.body?.afterRow,
      values: req.body?.values,
    });
    broadcastAtelierSync();
    res.status(exec.ok ? 200 : 400).json({ ok: exec.ok, result: exec.result, state: getAtelierState() });
  });

  app.put('/api/atelier/tables/:tableId/rows', async (req, res) => {
    const exec = await executeMcpTool('table_duplicate_row', {
      tableId: req.params.tableId,
      row: req.body?.row ?? 0,
    });
    broadcastAtelierSync();
    res.status(exec.ok ? 200 : 400).json({ ok: exec.ok, result: exec.result, state: getAtelierState() });
  });

  app.delete('/api/atelier/tables/:tableId/rows/:rowIndex', async (req, res) => {
    const exec = await executeMcpTool('table_delete_row', {
      tableId: req.params.tableId,
      row: Number(req.params.rowIndex),
    });
    broadcastAtelierSync();
    res.status(exec.ok ? 200 : 400).json({ ok: exec.ok, result: exec.result, state: getAtelierState() });
  });

  app.post('/api/atelier/tables/:tableId/action', async (req, res) => {
    const exec = await executeMcpTool('table_execute_action', {
      tableId: req.params.tableId,
      action: req.body?.action,
      row: req.body?.row,
      col: req.body?.col,
      sampleSize: req.body?.sampleSize,
    });
    broadcastAtelierSync();
    res.status(exec.ok ? 200 : 400).json({ ok: exec.ok, result: exec.result, state: getAtelierState() });
  });

  // === ROUTE EXECUTION N8N (Cases 1-51 + Formatage data Types 1-5) ===
  app.post('/api/n8n/execute', async (req, res) => {
    const { message, baseUrl } = req.body ?? {};
    if (typeof message !== 'string' || !message.trim()) {
      res.status(400).json({
        ok: false,
        message: 'Le message de commande est requis.',
      });
      return;
    }

    const customBase =
      typeof baseUrl === 'string' && /^https:\/\//i.test(baseUrl.trim())
        ? baseUrl.trim()
        : undefined;

    try {
      const routing = getN8nEndpointWithInfo(message, customBase);
      const result = await executeN8nCommand(message, customBase);
      res.json({
        ok: true,
        content: result.content,
        metadata: {
          ...result.metadata,
          endpoint: routing.endpoint,
          caseName: routing.caseName,
          routeKey: routing.routeKey,
        },
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Erreur exécution n8n';
      res.status(502).json({
        ok: false,
        message: detail,
      });
    }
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
    activeClientSockets.add(clientWs);
    type LiveSession = Awaited<ReturnType<typeof liveAi.live.connect>>;
    let session: LiveSession | null = null;
    let isStarting = false;
    let clientClosed = false;

    const pendingClientRpcs = new Map<
      string,
      { resolve: (val: Record<string, unknown>) => void; timer: NodeJS.Timeout }
    >();

    const dispatchToClientUi: ClientUiDispatcher = (toolName, args) => {
      return new Promise((resolve) => {
        if (clientWs.readyState !== WebSocket.OPEN) {
          resolve({ ok: false, note: 'Client WebSocket fermé' });
          return;
        }
        const rpcId = `mcp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const timer = setTimeout(() => {
          pendingClientRpcs.delete(rpcId);
          resolve({ ok: true, dispatched: true, note: 'Synchronisé sans accusé immédiat' });
        }, 5000);
        pendingClientRpcs.set(rpcId, { resolve, timer });
        sendJson(clientWs, {
          type: 'mcpToolCall',
          id: rpcId,
          name: toolName,
          args,
        });
      });
    };

    socketDispatchers.set(clientWs, dispatchToClientUi);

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
            const functionDeclarations = getGeminiLiveFunctionDeclarations();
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
                tools: [{ functionDeclarations }],
                systemInstruction: buildSystemInstruction(msg.context),
              },
              callbacks: {
                onmessage: (message: LiveServerMessage) => {
                  // 1. Gestion des appels d'outils MCP par Gemini Live
                  const calls = message.toolCall?.functionCalls;
                  if (calls && calls.length > 0) {
                    void (async () => {
                      const functionResponses = [];
                      for (const call of calls) {
                        const toolName = call.name || '';
                        const toolArgs = (call.args && typeof call.args === 'object'
                          ? call.args
                          : {}) as Record<string, unknown>;
                        sendJson(clientWs, {
                          type: 'toolActivity',
                          name: toolName,
                          args: toolArgs,
                        });
                        const exec = await executeMcpTool(
                          toolName,
                          toolArgs,
                          dispatchToClientUi
                        );
                        if (exec.stateChanged) {
                          broadcastAtelierSync();
                        }
                        functionResponses.push({
                          id: call.id,
                          name: toolName,
                          response: exec.result,
                        });
                      }
                      if (session && functionResponses.length > 0) {
                        try {
                          session.sendToolResponse({ functionResponses });
                        } catch {
                          // Ignore if session closing
                        }
                      }
                    })();
                  }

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

      if (msg.type === 'mcpToolResult' && msg.id) {
        const pending = pendingClientRpcs.get(msg.id);
        if (pending) {
          clearTimeout(pending.timer);
          pendingClientRpcs.delete(msg.id);
          pending.resolve(msg.result ?? { ok: true });
        }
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
      activeClientSockets.delete(clientWs);
      socketDispatchers.delete(clientWs);
      pendingClientRpcs.forEach((p) => {
        clearTimeout(p.timer);
        p.resolve({ ok: false, reason: 'Déconnecté' });
      });
      pendingClientRpcs.clear();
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
