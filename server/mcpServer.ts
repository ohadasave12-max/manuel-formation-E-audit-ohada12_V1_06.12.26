import { Behavior, Type, type FunctionDeclaration } from '@google/genai';
import {
  AUDIT_RUBRIQUES_GROUPS,
  COMMAND_VARIABLES,
  DEMARRER_TREE,
  NATURES_DE_TEST,
} from '../src/data/commandsData';
import { FAQ_MANUAL_DATA } from '../src/data/faqData';
import { SUITE_SOFTWARES } from '../src/data/suiteData';
import type {
  AtelierScreenMode,
  AtelierState,
  AtelierTable,
  AtelierTableAction,
} from '../src/types/atelier';
import {
  applyAtelierTableAction,
  buildScreenPresetState,
  createInitialAtelierState,
  exportTableToFormat,
  findDemarrerSelection,
  generateDeliverableFromCommand,
} from '../src/utils/atelierFixtures';

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, { type: string; description: string; enum?: string[] }>;
    required?: string[];
  };
  requiresClientSync?: boolean;
  clientSideOnly?: boolean;
}

export type ClientUiDispatcher = (
  name: string,
  args: Record<string, unknown>
) => Promise<Record<string, unknown>>;

// Authoritative server-side Atelier state (shared across REST API, MCP server, and Gemini Live)
let atelierState: AtelierState = createInitialAtelierState();

export function getAtelierState(): AtelierState {
  return atelierState;
}

export function replaceAtelierState(next: AtelierState): AtelierState {
  atelierState = {
    ...next,
    lastUpdatedAt: Date.now(),
  };
  return atelierState;
}

export function findAtelierTable(tableId?: string): AtelierTable | null {
  const allTables: AtelierTable[] = [];
  for (const msg of atelierState.messages) {
    if (Array.isArray(msg.tables)) {
      allTables.push(...msg.tables);
    }
  }
  if (allTables.length === 0) return null;
  if (tableId) {
    const exact = allTables.find((t) => t.id === tableId);
    if (exact) return exact;
  }
  const active = allTables.find((t) => t.id === atelierState.activeTableId);
  if (active) return active;
  return allTables.find((t) => t.kind === 'data') ?? allTables[allTables.length - 1];
}

function updateAtelierTableInState(tableId: string, updated: AtelierTable): boolean {
  let replaced = false;
  atelierState = {
    ...atelierState,
    activeTableId: updated.id,
    lastUpdatedAt: Date.now(),
    messages: atelierState.messages.map((msg) => ({
      ...msg,
      tables: msg.tables.map((tbl) => {
        if (tbl.id === tableId) {
          replaced = true;
          return updated;
        }
        return tbl;
      }),
    })),
  };
  return replaced;
}

function isPrivateOrMetadataHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().trim();
  if (
    lower === '169.254.169.254' ||
    lower === 'metadata.google.internal' ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  return false;
}

export async function ragQueryKnowledge(
  query: string,
  topK = 5
): Promise<{
  source: 'n8n-pinecone' | 'local-grounded-fallback';
  query: string;
  matches: { title: string; category: string; snippet: string; score: number; commandExample?: string }[];
  answerHint: string;
  webhookConfigured: boolean;
}> {
  const cleanQuery = String(query || '').trim();
  const limit = Math.max(1, Math.min(12, Number(topK) || 5));
  const webhookUrlRaw = (process.env.N8N_RAG_WEBHOOK_URL || '').trim();

  if (webhookUrlRaw) {
    try {
      const parsed = new URL(webhookUrlRaw);
      if (
        (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
        !isPrivateOrMetadataHost(parsed.hostname)
      ) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 7000);
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        const authToken = (process.env.N8N_RAG_AUTH_TOKEN || '').trim();
        if (authToken) {
          headers['Authorization'] = `Bearer ${authToken}`;
        }
        const resp = await fetch(parsed.toString(), {
          method: 'POST',
          headers,
          body: JSON.stringify({
            query: cleanQuery,
            topK: limit,
            source: 'eaudit-gemini-live-mcp',
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (resp.ok) {
          const payload = (await resp.json()) as Record<string, unknown>;
          const remoteMatches = Array.isArray(payload.matches)
            ? (payload.matches as { title: string; category: string; snippet: string; score: number }[])
            : [
                {
                  title: 'Réponse Pinecone via n8n',
                  category: 'RAG Pinecone',
                  snippet: String(
                    payload.answer ?? payload.output ?? payload.text ?? JSON.stringify(payload)
                  ),
                  score: 1,
                },
              ];
          return {
            source: 'n8n-pinecone',
            query: cleanQuery,
            matches: remoteMatches.slice(0, limit),
            answerHint: String(
              payload.answer ?? payload.output ?? remoteMatches[0]?.snippet ?? ''
            ),
            webhookConfigured: true,
          };
        }
      }
    } catch {
      // Fall through cleanly to local E-audit knowledge index
    }
  }

  // Grounded local search across commands, rubriques, softwares, Démarrer tree & FAQs
  const tokens = cleanQuery
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);

  const scoreText = (haystack: string): number => {
    const norm = haystack
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (tokens.length === 0) return 1;
    let score = 0;
    for (const tok of tokens) {
      if (norm.includes(tok)) score += 1;
    }
    if (norm.includes(cleanQuery.toLowerCase())) score += 2;
    return score;
  };

  const candidates: {
    title: string;
    category: string;
    snippet: string;
    score: number;
    commandExample?: string;
  }[] = [];

  for (const v of COMMAND_VARIABLES) {
    const s = scoreText(`${v.key} ${v.syntax} ${v.roleSimple} ${v.explanation} ${v.example}`);
    if (s > 0) {
      candidates.push({
        title: `Variable ${v.key}`,
        category: `Guide Commandes · ${v.category}`,
        snippet: `${v.roleSimple} ${v.explanation} Syntaxe : ${v.syntax}`,
        score: s + 0.5,
        commandExample: v.example,
      });
    }
  }

  for (const grp of AUDIT_RUBRIQUES_GROUPS) {
    const s = scoreText(`${grp.group} ${grp.description} ${grp.rubriques.join(' ')}`);
    if (s > 0) {
      candidates.push({
        title: `Rubriques Audit : ${grp.group}`,
        category: 'Rubriques [Modele]',
        snippet: `${grp.description} Colonnes disponibles : ${grp.rubriques.join(', ')}`,
        score: s,
      });
    }
  }

  for (const nat of NATURES_DE_TEST) {
    const s = scoreText(`${nat.label} ${nat.formula} ${nat.ecartFormula} ${nat.concreteExample}`);
    if (s > 0) {
      candidates.push({
        title: `Nature de test : ${nat.label}`,
        category: 'Arithmétique & Feuilles de test',
        snippet: `Formule : ${nat.formula} | Écart : ${nat.ecartFormula}. ${nat.concreteExample}`,
        score: s,
      });
    }
  }

  for (const sw of SUITE_SOFTWARES) {
    const s = scoreText(`${sw.name} ${sw.shortName} ${sw.tagline} ${sw.objet}`);
    if (s > 0) {
      candidates.push({
        title: `Logiciel ${sw.name}`,
        category: 'Suite E-audit',
        snippet: `${sw.tagline} — ${sw.objet}`,
        score: s,
      });
    }
  }

  for (const swEntry of DEMARRER_TREE) {
    for (const phase of swEntry.phasesOrCycles) {
      for (const step of phase.items) {
        const mode = step.modes[0];
        const s = scoreText(`${swEntry.label} ${phase.label} ${step.label} ${mode?.command || ''}`);
        if (s > 0) {
          candidates.push({
            title: `${swEntry.label} → ${step.label}`,
            category: `Menu Démarrer · ${phase.label}`,
            snippet: `${step.norme ?? ''} — ${mode?.description ?? ''}`,
            score: s,
            commandExample: mode?.command,
          });
        }
      }
    }
  }

  for (const dom of FAQ_MANUAL_DATA.domaines) {
    for (const q of dom.questions) {
      const s = scoreText(`${q.question} ${q.reponse} ${q.exemple_commande || ''}`);
      if (s > 0) {
        candidates.push({
          title: `FAQ ${q.code} : ${q.question}`,
          category: dom.titre,
          snippet: q.reponse,
          score: s,
          commandExample: q.exemple_commande ?? undefined,
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const top = candidates.slice(0, limit);

  return {
    source: 'local-grounded-fallback',
    query: cleanQuery,
    matches: top,
    answerHint:
      top[0]?.snippet ??
      'Aucune correspondance exacte trouvée dans la base locale E-audit.',
    webhookConfigured: Boolean(webhookUrlRaw),
  };
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'atelier_get_state',
    description:
      "Lit l'état complet actuel de l'Atelier pratique E-audit (écran actif: programme/couverture/frap/free, logiciel et étape Démarrer sélectionnés, texte dans la zone de saisie, liste des tableaux avec leurs IDs et dimensions, curseur virtuel et état du menu contextuel).",
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'atelier_set_screen',
    description:
      "Bascule l'écran de l'Atelier pratique entre les 4 écrans métier : 'programme' (Programme de travail), 'couverture' (Feuille de couverture), 'frap' (FRAP) ou 'free' (Commande libre sans étape imposée). Met à jour les tableaux affichés.",
    inputSchema: {
      type: 'object',
      properties: {
        screen: {
          type: 'string',
          description: 'Identifiant de l’écran cible',
          enum: ['programme', 'couverture', 'frap', 'free'],
        },
      },
      required: ['screen'],
    },
    requiresClientSync: true,
  },
  {
    name: 'demarrer_list_options',
    description:
      'Liste les logiciels, phases/cycles, étapes de mission et modes disponibles dans le menu Démarrer de la suite E-audit (avec leurs IDs exacts et commandes préconfigurées).',
    inputSchema: {
      type: 'object',
      properties: {
        softwareId: {
          type: 'string',
          description: 'Optionnel : filtrer sur un logiciel (ex: e-audit-pro, e-revision, e-cartographie, e-audit-plan, e-controle-interne, e-cia-exam)',
        },
      },
    },
  },
  {
    name: 'demarrer_select',
    description:
      'Clique dans le menu Démarrer sur un logiciel, une phase/cycle, une étape de mission et un mode (Normal, Avancé, Demo, Document, Database, Papier de travail, Methodo). Pré-remplit automatiquement la zone de saisie de commande et peut exécuter immédiatement la requête.',
    inputSchema: {
      type: 'object',
      properties: {
        softwareId: { type: 'string', description: 'ID ou nom du logiciel (ex: e-audit-pro, e-revision)' },
        phaseId: { type: 'string', description: 'ID ou nom de la phase/cycle (ex: phase-preparation, cycle-tresorerie)' },
        stepId: { type: 'string', description: 'ID ou nom de l’étape de mission (ex: programme-travail, feuille-couverture, frap, tresorerie-aa040)' },
        modeId: { type: 'string', description: 'ID ou nom du mode (ex: normal, avance, demo, papier-travail, document)' },
        executeNow: {
          type: 'boolean',
          description: 'Si true, envoie directement la commande dans le chat pour générer le tableau livrable.',
        },
      },
    },
    requiresClientSync: true,
  },
  {
    name: 'atelier_set_command_input',
    description:
      'Rédige ou modifie la commande dans la zone de saisie du chat de l’Atelier (idéal pour aider le client à rédiger sa commande [Command], [Processus], [Modele], [Nb de lignes], etc. avant envoi).',
    inputSchema: {
      type: 'object',
      properties: {
        commandText: {
          type: 'string',
          description: 'Texte complet de la commande E-audit à insérer dans la zone de saisie',
        },
      },
      required: ['commandText'],
    },
    requiresClientSync: true,
  },
  {
    name: 'atelier_send_command',
    description:
      'Envoie la commande dans le chat de l’Atelier (soit le texte fourni, soit le texte actuellement présent dans la zone de saisie) et génère le nouveau tableau livrable dans la zone des résultats.',
    inputSchema: {
      type: 'object',
      properties: {
        commandText: {
          type: 'string',
          description: 'Optionnel : commande à envoyer. Si omis, utilise commandInput actuel.',
        },
      },
    },
    requiresClientSync: true,
  },
  {
    name: 'table_get',
    description:
      'Méthode GET : Lit le contenu complet (en-têtes, lignes, totalisation) d’un tableau de l’Atelier par son ID (ou du tableau actif par défaut).',
    inputSchema: {
      type: 'object',
      properties: {
        tableId: {
          type: 'string',
          description: 'ID du tableau (ex: couv-caisse-t6, prg-caisse-main). Optionnel : utilise la table active.',
        },
      },
    },
  },
  {
    name: 'table_highlight_cell',
    description:
      'Déplace visuellement le « Curseur Gemini Live » sur une ligne et une colonne précises d’un tableau (comme une souris virtuelle), met la cellule en surbrillance et fait défiler jusqu’à elle.',
    inputSchema: {
      type: 'object',
      properties: {
        tableId: { type: 'string', description: 'ID du tableau cible (optionnel, défaut table active)' },
        row: { type: 'number', description: 'Index de la ligne (0 = première ligne de données)' },
        col: { type: 'number', description: 'Index de la colonne (0 = première colonne)' },
        note: { type: 'string', description: 'Commentaire affiché dans la bulle curseur à l’écran' },
      },
      required: ['row', 'col'],
    },
    requiresClientSync: true,
  },
  {
    name: 'table_update_cell',
    description:
      'Méthode PATCH/PUT : Renseigne ou modifie directement la valeur d’une cellule [row, col] dans un tableau de l’Atelier et place le curseur virtuel dessus.',
    inputSchema: {
      type: 'object',
      properties: {
        tableId: { type: 'string', description: 'ID du tableau (optionnel, défaut table active)' },
        row: { type: 'number', description: 'Index de la ligne (0-indexé)' },
        col: { type: 'number', description: 'Index de la colonne (0-indexé)' },
        value: { type: 'string', description: 'Nouvelle valeur à écrire dans la cellule' },
      },
      required: ['row', 'col', 'value'],
    },
    requiresClientSync: true,
  },
  {
    name: 'table_insert_row',
    description:
      'Méthode POST : Insère une nouvelle ligne dans le tableau (après rowIndex ou à la fin), avec valeurs optionnelles par colonne.',
    inputSchema: {
      type: 'object',
      properties: {
        tableId: { type: 'string', description: 'ID du tableau (optionnel)' },
        afterRow: { type: 'number', description: 'Index après lequel insérer (optionnel, défaut fin)' },
        values: { type: 'string', description: 'Optionnel : valeurs séparées par | (ex: "16|12/12/2026|BC-099|Siège|50 000")' },
      },
    },
    requiresClientSync: true,
  },
  {
    name: 'table_duplicate_row',
    description: 'Méthode POST : Duplique une ligne existante dans le tableau.',
    inputSchema: {
      type: 'object',
      properties: {
        tableId: { type: 'string', description: 'ID du tableau (optionnel)' },
        row: { type: 'number', description: 'Index de la ligne à dupliquer (0-indexé)' },
      },
    },
    requiresClientSync: true,
  },
  {
    name: 'table_delete_row',
    description: 'Méthode DELETE : Supprime une ligne donnée du tableau.',
    inputSchema: {
      type: 'object',
      properties: {
        tableId: { type: 'string', description: 'ID du tableau (optionnel)' },
        row: { type: 'number', description: 'Index de la ligne à supprimer (0-indexé)' },
      },
      required: ['row'],
    },
    requiresClientSync: true,
  },
  {
    name: 'table_insert_column',
    description: 'Méthode POST : Ajoute une nouvelle colonne personnalisée dans le tableau.',
    inputSchema: {
      type: 'object',
      properties: {
        tableId: { type: 'string', description: 'ID du tableau (optionnel)' },
        columnName: { type: 'string', description: 'Nom de la nouvelle colonne (ex: Pilote, Échéance, Observation)' },
        afterCol: { type: 'number', description: 'Position après quelle colonne insérer (optionnel)' },
      },
      required: ['columnName'],
    },
    requiresClientSync: true,
  },
  {
    name: 'table_delete_column',
    description: 'Méthode DELETE : Supprime une colonne du tableau par son index.',
    inputSchema: {
      type: 'object',
      properties: {
        tableId: { type: 'string', description: 'ID du tableau (optionnel)' },
        col: { type: 'number', description: 'Index de la colonne à supprimer (0-indexé)' },
      },
      required: ['col'],
    },
    requiresClientSync: true,
  },
  {
    name: 'table_execute_action',
    description:
      'Exécute n’importe quelle action métier avancée du menu contextuel sur un tableau : ajout colonnes CTR 1..3 ou Pointage, calculs arithmétiques (validation, mouvement, rapprochement, separation, estimation), évaluation/coloration risques, échantillonnage, analyse anti-fraude (benford, duplicates, outliers), papier de travail (totalisation, schema, crossref) ou réinitialisation lignes.',
    inputSchema: {
      type: 'object',
      properties: {
        tableId: { type: 'string', description: 'ID du tableau cible (optionnel)' },
        action: {
          type: 'string',
          description: 'Action exacte à exécuter',
          enum: [
            'add_ctr_columns',
            'add_pointage_columns',
            'arithmetic_validation',
            'arithmetic_mouvement',
            'arithmetic_rapprochement',
            'arithmetic_separation',
            'arithmetic_estimation',
            'evaluate_risks',
            'apply_risk_colors',
            'sample_random',
            'sample_systematic',
            'sample_monetary',
            'fraud_benford',
            'fraud_duplicates',
            'fraud_outliers',
            'workpaper_totalisation',
            'workpaper_schema',
            'workpaper_crossref',
            'clear_rows',
          ],
        },
        row: { type: 'number', description: 'Ligne cible optionnelle' },
        col: { type: 'number', description: 'Colonne cible optionnelle' },
        sampleSize: { type: 'number', description: 'Taille d’échantillon souhaitée (défaut 5)' },
      },
      required: ['action'],
    },
    requiresClientSync: true,
  },
  {
    name: 'table_export_data',
    description:
      'Exporte un tableau de l’Atelier en Markdown, CSV, JSON ou document Word (.doc) et déclenche le téléchargement ou retourne le contenu formaté.',
    inputSchema: {
      type: 'object',
      properties: {
        tableId: { type: 'string', description: 'ID du tableau (optionnel)' },
        format: {
          type: 'string',
          description: 'Format d’export souhaité',
          enum: ['markdown', 'csv', 'json', 'word_doc'],
        },
        triggerDownload: {
          type: 'boolean',
          description: 'Si true, déclenche aussi le téléchargement dans le navigateur',
        },
      },
      required: ['format'],
    },
  },
  {
    name: 'context_menu_open',
    description:
      'Affiche visuellement le menu contextuel à côté d’un tableau et d’une cellule cible (Menu 1 Base / Actions audit ou Menu 2 Templates Doc & Multi-onglets) afin de montrer à l’utilisateur ou dans l’enregistrement vidéo comment l’utiliser.',
    inputSchema: {
      type: 'object',
      properties: {
        tableId: { type: 'string', description: 'ID du tableau cible (optionnel)' },
        row: { type: 'number', description: 'Ligne ciblée (défaut 0)' },
        col: { type: 'number', description: 'Colonne ciblée (défaut 0)' },
        variant: {
          type: 'string',
          description: 'Type de menu contextuel à ouvrir',
          enum: ['base', 'templates'],
        },
      },
    },
    requiresClientSync: true,
  },
  {
    name: 'context_menu_switch',
    description:
      'Bascule visuellement le menu contextuel ouvert entre le Menu 1 (Actions Base : Édition, Lignes, Colonnes, Arithmétique, Risques, Fraude, Papier de travail) et le Menu 2 (Templates Doc, Import/Export intégral).',
    inputSchema: {
      type: 'object',
      properties: {
        variant: {
          type: 'string',
          description: 'Variante cible (optionnel, inverse si omis)',
          enum: ['base', 'templates'],
        },
      },
    },
    requiresClientSync: true,
  },
  {
    name: 'context_menu_close',
    description: 'Ferme le menu contextuel actuellement ouvert à l’écran.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    requiresClientSync: true,
  },
  {
    name: 'hero_control',
    description:
      'Contrôle la Page Hero d’onboarding : naviguer vers une diapositive précise, ouvrir ou fermer l’Explorateur des étapes de mission, ouvrir ou fermer l’Atelier Pratique Live, ou basculer le mode Plein écran / Mode normal.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          description: 'Action Hero à déclencher',
          enum: [
            'navigate_slide',
            'open_explorer',
            'close_explorer',
            'open_atelier',
            'close_atelier',
            'toggle_fullscreen',
          ],
        },
        slideIndex: { type: 'number', description: 'Index de slide (0 à 8) pour navigate_slide ou open_explorer' },
        stepIndex: { type: 'number', description: 'Index d’étape dans l’Explorateur (optionnel)' },
      },
      required: ['action'],
    },
    clientSideOnly: true,
  },
  {
    name: 'elearning_control',
    description:
      'Contrôle la barre E-learning Audio-Slide (activer/couper le mode E-learning audio, lancer/mettre en pause/rejouer la voix préenregistrée, ou activer/couper le défilement automatique des slides).',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          description: 'Action E-learning',
          enum: ['enable', 'disable', 'play', 'pause', 'restart', 'toggle_auto_advance'],
        },
      },
      required: ['action'],
    },
    clientSideOnly: true,
  },
  {
    name: 'recorder_control',
    description:
      "Contrôle l'enregistreur vidéo Screen Recorder intégré pour permettre à Gemini Live d'enregistrer ses propres vidéos de démo/formation YouTube en mode autonome : démarrer, mettre en pause, reprendre, arrêter et sauvegarder dans la bibliothèque ou ouvrir la bibliothèque YouTube.",
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          description: 'Action d’enregistrement vidéo',
          enum: ['start_studio', 'pause', 'resume', 'stop_and_save', 'open_library'],
        },
        sectionLabel: {
          type: 'string',
          description: 'Titre de section associé au classement de la vidéo (ex: Démo Atelier Live)',
        },
        linkedName: {
          type: 'string',
          description: 'Nom du module/thème de la vidéo (ex: Programme de travail & Feuille couverture)',
        },
      },
      required: ['action'],
    },
    clientSideOnly: true,
  },
  {
    name: 'rag_query_knowledge',
    description:
      'Interroge la base documentaire RAG Pinecone (via le workflow n8n si configuré, avec repli indexé sur toute la documentation E-audit : variables de commande, rubriques d’audit, formules de test, menu Démarrer et Top 100 FAQ) pour répondre précisément aux questions clients ou suggérer les bonnes commandes.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Question client ou mots-clés métier à rechercher (ex: comment faire une feuille de couverture mouvement ou quel est le rôle de CTR X)',
        },
        topK: {
          type: 'number',
          description: 'Nombre maximum d’extraits à retourner (défaut 5)',
        },
      },
      required: ['query'],
    },
  },
];

function mapSchemaType(raw: string): Type {
  switch (raw) {
    case 'number':
      return Type.NUMBER;
    case 'boolean':
      return Type.BOOLEAN;
    case 'array':
      return Type.ARRAY;
    case 'object':
      return Type.OBJECT;
    case 'string':
    default:
      return Type.STRING;
  }
}

export function getGeminiLiveFunctionDeclarations(): FunctionDeclaration[] {
  return MCP_TOOLS.map((tool) => {
    const properties: Record<string, { type: Type; description: string; enum?: string[] }> = {};
    for (const [k, prop] of Object.entries(tool.inputSchema.properties)) {
      properties[k] = {
        type: mapSchemaType(prop.type),
        description: prop.description,
        ...(prop.enum ? { enum: prop.enum } : {}),
      };
    }

    return {
      name: tool.name,
      description: tool.description,
      behavior: Behavior.NON_BLOCKING,
      parameters: {
        type: Type.OBJECT,
        properties,
        ...(tool.inputSchema.required ? { required: tool.inputSchema.required } : {}),
      },
    };
  });
}

export async function executeMcpTool(
  name: string,
  args: Record<string, unknown> = {},
  clientDispatcher?: ClientUiDispatcher
): Promise<{ ok: boolean; result: Record<string, unknown>; stateChanged: boolean }> {
  let stateChanged = false;

  switch (name) {
    case 'atelier_get_state': {
      if (clientDispatcher) {
        const domRes = await clientDispatcher('atelier_inspect_dom', {
          toolName: name,
          toolArgs: args,
        });
        if (domRes?.handled && domRes.result && typeof domRes.result === 'object') {
          return {
            ok: true,
            stateChanged: false,
            result: domRes.result as Record<string, unknown>,
          };
        }
      }
      const tablesSummary = atelierState.messages.flatMap((m) =>
        m.tables.map((t) => ({
          id: t.id,
          title: t.title,
          kind: t.kind,
          headers: t.headers,
          rowCount: t.rows.length,
        }))
      );
      return {
        ok: true,
        stateChanged: false,
        result: {
          screen: atelierState.screen,
          selectedSoftwareId: atelierState.selectedSoftwareId,
          selectedPhaseId: atelierState.selectedPhaseId,
          selectedStepId: atelierState.selectedStepId,
          selectedModeId: atelierState.selectedModeId,
          commandInput: atelierState.commandInput,
          activeTableId: atelierState.activeTableId,
          cursor: atelierState.cursor,
          contextMenu: atelierState.contextMenu,
          tables: tablesSummary,
        },
      };
    }

    case 'atelier_set_screen': {
      const rawScreen = String(args.screen || 'couverture') as AtelierScreenMode;
      const valid: AtelierScreenMode[] = ['programme', 'couverture', 'frap', 'free'];
      const screen = valid.includes(rawScreen) ? rawScreen : 'couverture';
      const preset = buildScreenPresetState(screen);
      atelierState = {
        ...atelierState,
        ...preset,
        contextMenu: null,
        lastUpdatedAt: Date.now(),
      };
      stateChanged = true;
      if (clientDispatcher) {
        await clientDispatcher('atelier_sync_ui', { state: atelierState, focusAtelier: true });
      }
      return {
        ok: true,
        stateChanged,
        result: {
          screen: atelierState.screen,
          activeTableId: atelierState.activeTableId,
          message: `Écran Atelier basculé sur "${screen}".`,
        },
      };
    }

    case 'demarrer_list_options': {
      const filterSw = String(args.softwareId || '').trim().toLowerCase();
      const filtered = filterSw
        ? DEMARRER_TREE.filter(
            (s) => s.id.toLowerCase() === filterSw || s.label.toLowerCase().includes(filterSw)
          )
        : DEMARRER_TREE;

      return {
        ok: true,
        stateChanged: false,
        result: {
          softwares: filtered.map((sw) => ({
            id: sw.id,
            label: sw.label,
            phasesOrCycles: sw.phasesOrCycles.map((p) => ({
              id: p.id,
              label: p.label,
              steps: p.items.map((st) => ({
                id: st.id,
                label: st.label,
                modes: st.modes.map((m) => ({ id: m.id, label: m.label })),
              })),
            })),
          })),
        },
      };
    }

    case 'demarrer_select': {
      const { software, phase, step, mode } = findDemarrerSelection(
        args.softwareId ? String(args.softwareId) : atelierState.selectedSoftwareId,
        args.phaseId ? String(args.phaseId) : undefined,
        args.stepId ? String(args.stepId) : undefined,
        args.modeId ? String(args.modeId) : undefined
      );

      atelierState = {
        ...atelierState,
        selectedSoftwareId: software.id,
        selectedPhaseId: phase.id,
        selectedStepId: step.id,
        selectedModeId: mode.id,
        commandInput: mode.command,
        lastUpdatedAt: Date.now(),
      };
      stateChanged = true;

      if (Boolean(args.executeNow)) {
        const ts = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
        const userMsgId = `msg-user-${Date.now()}`;
        const { message: assistantMsg, preferredScreen } = generateDeliverableFromCommand(
          mode.command,
          {
            softwareLabel: software.label,
            phaseLabel: phase.label,
            stepLabel: step.label,
            modeLabel: mode.label,
          }
        );
        const firstDataTable =
          assistantMsg.tables.find((t) => t.kind === 'data') ?? assistantMsg.tables[0];
        atelierState = {
          ...atelierState,
          screen: preferredScreen,
          activeTableId: firstDataTable?.id ?? atelierState.activeTableId,
          messages: [
            ...atelierState.messages,
            {
              id: userMsgId,
              role: 'user',
              text: mode.command,
              timestamp: ts,
              commandMeta: {
                softwareLabel: software.label,
                phaseLabel: phase.label,
                stepLabel: step.label,
                modeLabel: mode.label,
              },
              tables: [],
            },
            assistantMsg,
          ],
          lastUpdatedAt: Date.now(),
        };
      }

      if (clientDispatcher) {
        const clientRes = await clientDispatcher('atelier_sync_ui', {
          toolName: name,
          toolArgs: {
            ...args,
            softwareLabel: software.label,
            phaseLabel: phase.label,
            stepLabel: step.label,
            modeLabel: mode.label,
            command: mode.command,
            executeNow: Boolean(args.executeNow),
          },
          state: atelierState,
          focusAtelier: true,
        });
        if (clientRes?.handled && clientRes.result && typeof clientRes.result === 'object') {
          return {
            ok: true,
            stateChanged,
            result: {
              software: software.label,
              phase: phase.label,
              step: step.label,
              mode: mode.label,
              commandInput: atelierState.commandInput,
              executed: Boolean(args.executeNow),
              ...(clientRes.result as Record<string, unknown>),
            },
          };
        }
      }
      return {
        ok: true,
        stateChanged,
        result: {
          software: software.label,
          phase: phase.label,
          step: step.label,
          mode: mode.label,
          commandInput: atelierState.commandInput,
          executed: Boolean(args.executeNow),
          activeTableId: atelierState.activeTableId,
        },
      };
    }

    case 'atelier_set_command_input': {
      const commandText = String(args.commandText ?? '');
      atelierState = {
        ...atelierState,
        commandInput: commandText,
        lastUpdatedAt: Date.now(),
      };
      stateChanged = true;
      if (clientDispatcher) {
        await clientDispatcher('atelier_sync_ui', {
          toolName: name,
          toolArgs: { commandText },
          state: atelierState,
          focusAtelier: true,
        });
      }
      return {
        ok: true,
        stateChanged,
        result: {
          commandInput: atelierState.commandInput,
          message: 'Zone de saisie de commande mise à jour.',
        },
      };
    }

    case 'atelier_send_command': {
      const cmd = String(args.commandText ?? atelierState.commandInput ?? '').trim();
      if (!cmd) {
        return {
          ok: false,
          stateChanged: false,
          result: { error: 'Aucune commande fournie ou présente dans la zone de saisie.' },
        };
      }
      const { software, phase, step, mode } = findDemarrerSelection(
        atelierState.selectedSoftwareId,
        atelierState.selectedPhaseId,
        atelierState.selectedStepId,
        atelierState.selectedModeId
      );
      const ts = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      const { message: assistantMsg, preferredScreen } = generateDeliverableFromCommand(cmd, {
        softwareLabel: software.label,
        phaseLabel: phase.label,
        stepLabel: step.label,
        modeLabel: mode.label,
      });
      const firstData = assistantMsg.tables.find((t) => t.kind === 'data') ?? assistantMsg.tables[0];
      atelierState = {
        ...atelierState,
        screen: preferredScreen,
        commandInput: cmd,
        activeTableId: firstData?.id ?? atelierState.activeTableId,
        cursor: firstData
          ? {
              tableId: firstData.id,
              row: 0,
              col: 0,
              note: 'Nouveau livrable généré',
              updatedAt: Date.now(),
            }
          : atelierState.cursor,
        messages: [
          ...atelierState.messages,
          {
            id: `msg-u-${Date.now()}`,
            role: 'user',
            text: cmd,
            timestamp: ts,
            commandMeta: {
              softwareLabel: software.label,
              phaseLabel: phase.label,
              stepLabel: step.label,
              modeLabel: mode.label,
            },
            tables: [],
          },
          assistantMsg,
        ],
        lastUpdatedAt: Date.now(),
      };
      stateChanged = true;
      if (clientDispatcher) {
        const clientRes = await clientDispatcher('atelier_sync_ui', {
          toolName: name,
          toolArgs: { commandText: cmd },
          state: atelierState,
          focusAtelier: true,
        });
        if (clientRes?.handled && clientRes.result && typeof clientRes.result === 'object') {
          return {
            ok: true,
            stateChanged,
            result: {
              executedCommand: cmd,
              ...(clientRes.result as Record<string, unknown>),
            },
          };
        }
      }
      return {
        ok: true,
        stateChanged,
        result: {
          executedCommand: cmd,
          generatedTableIds: assistantMsg.tables.map((t) => ({
            id: t.id,
            title: t.title,
            headers: t.headers,
            rows: t.rows.length,
          })),
        },
      };
    }

    case 'table_get': {
      if (clientDispatcher) {
        const domRes = await clientDispatcher('atelier_inspect_dom', {
          toolName: name,
          toolArgs: args,
        });
        if (domRes?.handled && domRes.result && typeof domRes.result === 'object') {
          return {
            ok: true,
            stateChanged: false,
            result: domRes.result as Record<string, unknown>,
          };
        }
      }
      const table = findAtelierTable(args.tableId ? String(args.tableId) : undefined);
      if (!table) {
        return { ok: false, stateChanged: false, result: { error: 'Tableau introuvable.' } };
      }
      return {
        ok: true,
        stateChanged: false,
        result: {
          id: table.id,
          title: table.title,
          headers: table.headers,
          rows: table.rows,
          totalRow: table.totalRow ?? null,
        },
      };
    }

    case 'table_highlight_cell': {
      if (clientDispatcher) {
        const domRes = await clientDispatcher('atelier_sync_ui', {
          toolName: name,
          toolArgs: args,
          state: atelierState,
          scrollToCursor: true,
          preferDom: true,
        });
        if (domRes?.handled && domRes.result && typeof domRes.result === 'object') {
          return {
            ok: true,
            stateChanged: false,
            result: domRes.result as Record<string, unknown>,
          };
        }
      }
      const table = findAtelierTable(args.tableId ? String(args.tableId) : undefined);
      if (!table) {
        return { ok: false, stateChanged: false, result: { error: 'Tableau introuvable.' } };
      }
      const row = Math.max(0, Math.min(Number(args.row) || 0, Math.max(0, table.rows.length - 1)));
      const col = Math.max(0, Math.min(Number(args.col) || 0, Math.max(0, table.headers.length - 1)));
      const note = args.note ? String(args.note) : `Cellule [${row + 1}, ${table.headers[col] || col + 1}]`;
      atelierState = {
        ...atelierState,
        activeTableId: table.id,
        cursor: { tableId: table.id, row, col, note, updatedAt: Date.now() },
        lastUpdatedAt: Date.now(),
      };
      stateChanged = true;
      if (clientDispatcher) {
        await clientDispatcher('atelier_sync_ui', {
          toolName: name,
          toolArgs: args,
          state: atelierState,
          scrollToCursor: true,
        });
      }
      return {
        ok: true,
        stateChanged,
        result: {
          tableId: table.id,
          row,
          col,
          header: table.headers[col] ?? '',
          currentValue: table.rows[row]?.[col] ?? '',
          note,
        },
      };
    }

    case 'table_update_cell': {
      if (clientDispatcher) {
        const domRes = await clientDispatcher('atelier_sync_ui', {
          toolName: name,
          toolArgs: args,
          state: atelierState,
          scrollToCursor: true,
          preferDom: true,
        });
        if (domRes?.handled && domRes.result && typeof domRes.result === 'object') {
          return {
            ok: true,
            stateChanged: false,
            result: domRes.result as Record<string, unknown>,
          };
        }
      }
      const table = findAtelierTable(args.tableId ? String(args.tableId) : undefined);
      if (!table) {
        return { ok: false, stateChanged: false, result: { error: 'Tableau introuvable.' } };
      }
      const row = Math.max(0, Math.min(Number(args.row) || 0, Math.max(0, table.rows.length - 1)));
      const col = Math.max(0, Math.min(Number(args.col) || 0, Math.max(0, table.headers.length - 1)));
      const newValue = String(args.value ?? '');
      const updatedRows = table.rows.map((r, rIdx) =>
        rIdx === row ? r.map((c, cIdx) => (cIdx === col ? newValue : c)) : r
      );
      const updatedTable: AtelierTable = {
        ...table,
        rows: updatedRows,
        lastAction: `Cellule [${row + 1}, ${table.headers[col] ?? col + 1}] mise à jour`,
      };
      updateAtelierTableInState(table.id, updatedTable);
      atelierState = {
        ...atelierState,
        cursor: {
          tableId: table.id,
          row,
          col,
          note: `Saisi : "${newValue}"`,
          updatedAt: Date.now(),
        },
      };
      stateChanged = true;
      if (clientDispatcher) {
        await clientDispatcher('atelier_sync_ui', { state: atelierState, scrollToCursor: true });
      }
      return {
        ok: true,
        stateChanged,
        result: {
          tableId: table.id,
          row,
          col,
          column: table.headers[col] ?? '',
          value: newValue,
        },
      };
    }

    case 'table_insert_row': {
      if (clientDispatcher) {
        const domRes = await clientDispatcher('atelier_sync_ui', {
          toolName: name,
          toolArgs: args,
          state: atelierState,
          preferDom: true,
        });
        if (domRes?.handled && domRes.result && typeof domRes.result === 'object') {
          return { ok: true, stateChanged: false, result: domRes.result as Record<string, unknown> };
        }
      }
      const table = findAtelierTable(args.tableId ? String(args.tableId) : undefined);
      if (!table) {
        return { ok: false, stateChanged: false, result: { error: 'Tableau introuvable.' } };
      }
      const afterRow =
        typeof args.afterRow === 'number' ? args.afterRow : Math.max(0, table.rows.length - 1);
      const { updatedTable, summary } = applyAtelierTableAction(
        table,
        'insert_row',
        afterRow,
        0
      );
      if (args.values && typeof args.values === 'string') {
        const vals = args.values.split('|').map((s) => s.trim());
        const targetIdx = table.rows.length > 0 ? Math.min(afterRow + 1, updatedTable.rows.length - 1) : 0;
        updatedTable.rows[targetIdx] = updatedTable.headers.map(
          (_, i) => vals[i] ?? updatedTable.rows[targetIdx][i] ?? ''
        );
      }
      updateAtelierTableInState(table.id, updatedTable);
      stateChanged = true;
      if (clientDispatcher) {
        await clientDispatcher('atelier_sync_ui', { state: atelierState });
      }
      return {
        ok: true,
        stateChanged,
        result: { tableId: table.id, rowCount: updatedTable.rows.length, summary },
      };
    }

    case 'table_duplicate_row': {
      if (clientDispatcher) {
        const domRes = await clientDispatcher('atelier_sync_ui', {
          toolName: name,
          toolArgs: args,
          state: atelierState,
          preferDom: true,
        });
        if (domRes?.handled && domRes.result && typeof domRes.result === 'object') {
          return { ok: true, stateChanged: false, result: domRes.result as Record<string, unknown> };
        }
      }
      const table = findAtelierTable(args.tableId ? String(args.tableId) : undefined);
      if (!table) {
        return { ok: false, stateChanged: false, result: { error: 'Tableau introuvable.' } };
      }
      const row = Number(args.row) || 0;
      const { updatedTable, summary } = applyAtelierTableAction(table, 'duplicate_row', row, 0);
      updateAtelierTableInState(table.id, updatedTable);
      stateChanged = true;
      if (clientDispatcher) {
        await clientDispatcher('atelier_sync_ui', { state: atelierState });
      }
      return {
        ok: true,
        stateChanged,
        result: { tableId: table.id, rowCount: updatedTable.rows.length, summary },
      };
    }

    case 'table_delete_row': {
      if (clientDispatcher) {
        const domRes = await clientDispatcher('atelier_sync_ui', {
          toolName: name,
          toolArgs: args,
          state: atelierState,
          preferDom: true,
        });
        if (domRes?.handled && domRes.result && typeof domRes.result === 'object') {
          return { ok: true, stateChanged: false, result: domRes.result as Record<string, unknown> };
        }
      }
      const table = findAtelierTable(args.tableId ? String(args.tableId) : undefined);
      if (!table) {
        return { ok: false, stateChanged: false, result: { error: 'Tableau introuvable.' } };
      }
      const row = Number(args.row) || 0;
      const { updatedTable, summary } = applyAtelierTableAction(table, 'delete_row', row, 0);
      updateAtelierTableInState(table.id, updatedTable);
      stateChanged = true;
      if (clientDispatcher) {
        await clientDispatcher('atelier_sync_ui', { state: atelierState });
      }
      return {
        ok: true,
        stateChanged,
        result: { tableId: table.id, rowCount: updatedTable.rows.length, summary },
      };
    }

    case 'table_insert_column': {
      if (clientDispatcher) {
        const domRes = await clientDispatcher('atelier_sync_ui', {
          toolName: name,
          toolArgs: args,
          state: atelierState,
          preferDom: true,
        });
        if (domRes?.handled && domRes.result && typeof domRes.result === 'object') {
          return { ok: true, stateChanged: false, result: domRes.result as Record<string, unknown> };
        }
      }
      const table = findAtelierTable(args.tableId ? String(args.tableId) : undefined);
      if (!table) {
        return { ok: false, stateChanged: false, result: { error: 'Tableau introuvable.' } };
      }
      const afterCol =
        typeof args.afterCol === 'number' ? args.afterCol : Math.max(0, table.headers.length - 1);
      const { updatedTable, summary } = applyAtelierTableAction(table, 'insert_column', 0, afterCol, {
        columnName: String(args.columnName || 'Nouvelle colonne'),
      });
      updateAtelierTableInState(table.id, updatedTable);
      stateChanged = true;
      if (clientDispatcher) {
        await clientDispatcher('atelier_sync_ui', { state: atelierState });
      }
      return {
        ok: true,
        stateChanged,
        result: { tableId: table.id, headers: updatedTable.headers, summary },
      };
    }

    case 'table_delete_column': {
      if (clientDispatcher) {
        const domRes = await clientDispatcher('atelier_sync_ui', {
          toolName: name,
          toolArgs: args,
          state: atelierState,
          preferDom: true,
        });
        if (domRes?.handled && domRes.result && typeof domRes.result === 'object') {
          return { ok: true, stateChanged: false, result: domRes.result as Record<string, unknown> };
        }
      }
      const table = findAtelierTable(args.tableId ? String(args.tableId) : undefined);
      if (!table) {
        return { ok: false, stateChanged: false, result: { error: 'Tableau introuvable.' } };
      }
      const col = Number(args.col) || 0;
      const { updatedTable, summary } = applyAtelierTableAction(table, 'delete_column', 0, col);
      updateAtelierTableInState(table.id, updatedTable);
      stateChanged = true;
      if (clientDispatcher) {
        await clientDispatcher('atelier_sync_ui', { state: atelierState });
      }
      return {
        ok: true,
        stateChanged,
        result: { tableId: table.id, headers: updatedTable.headers, summary },
      };
    }

    case 'table_execute_action': {
      if (clientDispatcher) {
        const domRes = await clientDispatcher('atelier_sync_ui', {
          toolName: name,
          toolArgs: args,
          state: atelierState,
          preferDom: true,
        });
        if (domRes?.handled && domRes.result && typeof domRes.result === 'object') {
          return { ok: true, stateChanged: false, result: domRes.result as Record<string, unknown> };
        }
      }
      const table = findAtelierTable(args.tableId ? String(args.tableId) : undefined);
      if (!table) {
        return { ok: false, stateChanged: false, result: { error: 'Tableau introuvable.' } };
      }
      const action = String(args.action || 'evaluate_risks') as AtelierTableAction;
      const row = typeof args.row === 'number' ? args.row : atelierState.cursor?.row ?? 0;
      const col = typeof args.col === 'number' ? args.col : atelierState.cursor?.col ?? 0;
      const { updatedTable, summary } = applyAtelierTableAction(table, action, row, col, {
        sampleSize: typeof args.sampleSize === 'number' ? args.sampleSize : undefined,
      });
      updateAtelierTableInState(table.id, updatedTable);
      stateChanged = true;
      if (clientDispatcher) {
        await clientDispatcher('atelier_sync_ui', { state: atelierState });
      }
      return {
        ok: true,
        stateChanged,
        result: {
          tableId: table.id,
          action,
          summary,
          headers: updatedTable.headers,
          rowCount: updatedTable.rows.length,
          totalRow: updatedTable.totalRow ?? null,
        },
      };
    }

    case 'table_export_data': {
      if (clientDispatcher) {
        const domRes = await clientDispatcher('atelier_sync_ui', {
          toolName: name,
          toolArgs: args,
          state: atelierState,
          preferDom: true,
        });
        if (domRes?.handled && domRes.result && typeof domRes.result === 'object') {
          return { ok: true, stateChanged: false, result: domRes.result as Record<string, unknown> };
        }
      }
      const table = findAtelierTable(args.tableId ? String(args.tableId) : undefined);
      if (!table) {
        return { ok: false, stateChanged: false, result: { error: 'Tableau introuvable.' } };
      }
      const format = (String(args.format || 'markdown') as 'markdown' | 'csv' | 'json' | 'word_doc');
      const exported = exportTableToFormat(table, format);
      if (Boolean(args.triggerDownload) && clientDispatcher) {
        await clientDispatcher('atelier_download_export', exported);
      }
      return {
        ok: true,
        stateChanged: false,
        result: {
          filename: exported.filename,
          mimeType: exported.mimeType,
          preview: exported.content.slice(0, 1800),
        },
      };
    }

    case 'context_menu_open': {
      const table = findAtelierTable(args.tableId ? String(args.tableId) : undefined);
      const tableId = args.tableId ? String(args.tableId) : table?.id ?? atelierState.activeTableId;
      const row = typeof args.row === 'number' ? args.row : atelierState.cursor?.row ?? 0;
      const col = typeof args.col === 'number' ? args.col : atelierState.cursor?.col ?? 0;
      const variant = args.variant === 'templates' ? 'templates' : 'base';
      atelierState = {
        ...atelierState,
        activeTableId: tableId,
        cursor: {
          tableId,
          row,
          col,
          note: `Menu contextuel (${variant === 'templates' ? 'Menu 2 Templates' : 'Menu 1 Base'}) ouvert`,
          updatedAt: Date.now(),
        },
        contextMenu: {
          open: true,
          variant,
          tableId,
          row,
          col,
          lastAction: `Ouvert sur [${row + 1}, ${col + 1}]`,
        },
        lastUpdatedAt: Date.now(),
      };
      stateChanged = true;
      if (clientDispatcher) {
        const clientRes = await clientDispatcher('context_menu_open', {
          tableId: args.tableId ? String(args.tableId) : undefined,
          row,
          col,
          variant,
          state: atelierState,
        });
        if (clientRes?.handled && clientRes.result && typeof clientRes.result === 'object') {
          return {
            ok: true,
            stateChanged,
            result: clientRes.result as Record<string, unknown>,
          };
        }
      }
      return {
        ok: true,
        stateChanged,
        result: { open: true, variant, tableId, row, col },
      };
    }

    case 'context_menu_switch': {
      const nextVariant =
        args.variant === 'base' || args.variant === 'templates'
          ? args.variant
          : atelierState.contextMenu?.variant === 'templates'
            ? 'base'
            : 'templates';
      const current = atelierState.contextMenu;
      atelierState = {
        ...atelierState,
        contextMenu: {
          open: true,
          variant: nextVariant,
          tableId: current?.tableId ?? atelierState.activeTableId,
          row: current?.row ?? atelierState.cursor?.row ?? 0,
          col: current?.col ?? atelierState.cursor?.col ?? 0,
          lastAction: `Basculé vers ${nextVariant}`,
        },
        lastUpdatedAt: Date.now(),
      };
      stateChanged = true;
      if (clientDispatcher) {
        await clientDispatcher('context_menu_switch', {
          variant: nextVariant,
          state: atelierState,
        });
      }
      return {
        ok: true,
        stateChanged,
        result: { open: true, variant: nextVariant },
      };
    }

    case 'context_menu_close': {
      atelierState = {
        ...atelierState,
        contextMenu: null,
        lastUpdatedAt: Date.now(),
      };
      stateChanged = true;
      if (clientDispatcher) {
        await clientDispatcher('context_menu_close', { state: atelierState });
      }
      return {
        ok: true,
        stateChanged,
        result: { open: false },
      };
    }

    case 'hero_control':
    case 'elearning_control':
    case 'recorder_control': {
      if (!clientDispatcher) {
        return {
          ok: false,
          stateChanged: false,
          result: {
            error: `Outil UI "${name}" requiert un client navigateur connecté via WebSocket Gemini Live.`,
          },
        };
      }
      const clientRes = await clientDispatcher(name, args);
      return {
        ok: Boolean(clientRes.ok ?? true),
        stateChanged: false,
        result: clientRes,
      };
    }

    case 'rag_query_knowledge': {
      const query = String(args.query ?? '');
      const topK = typeof args.topK === 'number' ? args.topK : 5;
      const rag = await ragQueryKnowledge(query, topK);
      return {
        ok: true,
        stateChanged: false,
        result: rag,
      };
    }

    default:
      return {
        ok: false,
        stateChanged: false,
        result: { error: `Outil MCP inconnu : ${name}` },
      };
  }
}

export async function handleMcpJsonRpc(
  body: Record<string, unknown>,
  clientDispatcher?: ClientUiDispatcher
): Promise<Record<string, unknown>> {
  const id = body.id ?? null;
  const method = String(body.method || '');
  const params = (body.params && typeof body.params === 'object'
    ? (body.params as Record<string, unknown>)
    : {}) as Record<string, unknown>;

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
        },
        serverInfo: {
          name: 'eaudit-atelier-mcp-server',
          version: '1.0.0',
        },
      },
    };
  }

  if (method === 'notifications/initialized' || method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        tools: MCP_TOOLS.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
        })),
      },
    };
  }

  if (method === 'tools/call') {
    const toolName = String(params.name || '');
    const toolArgs =
      params.arguments && typeof params.arguments === 'object'
        ? (params.arguments as Record<string, unknown>)
        : {};
    const exec = await executeMcpTool(toolName, toolArgs, clientDispatcher);
    return {
      jsonrpc: '2.0',
      id,
      result: {
        isError: !exec.ok,
        content: [
          {
            type: 'text',
            text: JSON.stringify(exec.result, null, 2),
          },
        ],
        structuredContent: exec.result,
      },
    };
  }

  if (method === 'resources/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        resources: [
          {
            uri: 'eaudit://atelier/state',
            name: 'État courant de l’Atelier E-audit',
            mimeType: 'application/json',
          },
          {
            uri: 'eaudit://demarrer/tree',
            name: 'Arborescence Menu Démarrer E-audit',
            mimeType: 'application/json',
          },
        ],
      },
    };
  }

  if (method === 'resources/read') {
    const uri = String(params.uri || '');
    if (uri === 'eaudit://atelier/state') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(atelierState, null, 2),
            },
          ],
        },
      };
    }
    if (uri === 'eaudit://demarrer/tree') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(DEMARRER_TREE, null, 2),
            },
          ],
        },
      };
    }
  }

  return {
    jsonrpc: '2.0',
    id,
    error: {
      code: -32601,
      message: `Méthode MCP non supportée : ${method}`,
    },
  };
}
