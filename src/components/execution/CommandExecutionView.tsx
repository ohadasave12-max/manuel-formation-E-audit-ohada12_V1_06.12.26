import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeft,
  Check,
  Copy,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useGeminiLive } from '../../contexts/GeminiLiveContext';
import type { GeneratedCommand } from '../../types/execution';
import {
  executeDomTableMutation,
  exportDomTableContent,
  findDomTableAndCell,
  highlightDomCell,
  listDomTables,
  updateDomCellValue,
} from '../../utils/atelierDomMcpAdapter';
import { triggerFileDownload } from '../../utils/atelierTemplatesBridge';
import { initializeScreenMode } from '../../utils/screenManager';
import {
  AtelierTemplateContextMenu,
  type TemplateMenuDesignMode,
  type TemplateMenuImportFormat,
} from '../atelier/AtelierTemplateContextMenu';
import { BrandMark } from './BrandMark';
import DemarrerMenu from './DemarrerMenu';
import { MarkdownMessage } from './MarkdownMessage';
import ScreenSelector from './ScreenSelector';

export interface ExecutionChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  metadata?: {
    format?: string;
    caseName?: string;
    routeKey?: string;
    endpoint?: string;
  };
}

interface CommandExecutionViewProps {
  commands: GeneratedCommand[];
  n8nBaseUrl?: string;
  isDark?: boolean;
  onBackToCommands: () => void;
}

const SESSION_CHAT_KEY = 'eaudit_atelier_execution_chat_v1';

function formatClock(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const CommandExecutionView: React.FC<CommandExecutionViewProps> = ({
  commands,
  n8nBaseUrl = 'https://2dl3ntnj.rpcld.co',
  isDark = false,
  onBackToCommands,
}) => {
  const { askGeminiDraftCommand } = useGeminiLive();

  const [messages, setMessages] = useState<ExecutionChatMessage[]>(() => {
    try {
      const saved = window.sessionStorage.getItem(SESSION_CHAT_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed as ExecutionChatMessage[];
      }
    } catch {
      // Ignore storage errors
    }
    return [];
  });
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [copiedCmdIdx, setCopiedCmdIdx] = useState<number | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [mcpNotice, setMcpNotice] = useState<string | null>(null);
  const [templateMenu, setTemplateMenu] = useState<{
    open: boolean;
    x: number;
    y: number;
    tableId?: string;
    row: number;
    col: number;
  }>({ open: false, x: 240, y: 200, row: 0, col: 0 });

  const rootRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef(input);
  inputRef.current = input;
  const sendingRef = useRef(sending);
  sendingRef.current = sending;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const lastTablePosRef = useRef<{ tableId?: string; row: number; col: number }>({
    row: 0,
    col: 0,
  });

  const showMcpNotice = useCallback((text: string) => {
    setMcpNotice(text);
  }, []);

  useEffect(() => {
    if (!mcpNotice) return;
    const t = window.setTimeout(() => setMcpNotice(null), 4500);
    return () => window.clearTimeout(t);
  }, [mcpNotice]);

  useEffect(() => {
    initializeScreenMode();
  }, []);

  useEffect(() => {
    window.contextualMenuManager?.forceInit?.();
  }, [messages.length]);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(SESSION_CHAT_KEY, JSON.stringify(messages.slice(-24)));
    } catch {
      // Ignore quota errors
    }
  }, [messages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const handleInsertCommand = useCallback((command: string) => {
    setInput((prev) => (prev.trim() ? `${prev.trim()}\n${command}` : command));
    window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 30);
  }, []);

  const handleCopyCommand = async (cmd: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmdIdx(idx);
      window.setTimeout(() => setCopiedCmdIdx(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCopyMessage = async (msg: ExecutionChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedMsgId(msg.id);
      window.setTimeout(() => setCopiedMsgId(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const executeTextCommand = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || sendingRef.current) return false;

      const userMsg: ExecutionChatMessage = {
        id: `usr_${Date.now()}`,
        role: 'user',
        content: text,
        createdAt: Date.now(),
      };

      setMessages((prev) => [...prev, userMsg]);
      setInput('');
      setSending(true);
      sendingRef.current = true;

      try {
        const response = await fetch('/api/n8n/execute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: text,
            baseUrl: n8nBaseUrl,
          }),
        });

        const data = (await response.json().catch(() => ({}))) as {
          ok?: boolean;
          content?: string;
          message?: string;
          metadata?: ExecutionChatMessage['metadata'];
        };

        if (!response.ok || !data.ok) {
          throw new Error(data.message || `Erreur HTTP ${response.status}`);
        }

        const assistantMsg: ExecutionChatMessage = {
          id: `ast_${Date.now()}`,
          role: 'assistant',
          content: data.content || 'Aucune donnée renvoyée par n8n.',
          createdAt: Date.now(),
          metadata: data.metadata,
        };
        setMessages((prev) => [...prev, assistantMsg]);
        return true;
      } catch (err) {
        const detail =
          err instanceof Error ? err.message : 'Erreur lors de l’exécution n8n';
        setMessages((prev) => [
          ...prev,
          {
            id: `err_${Date.now()}`,
            role: 'assistant',
            content: `⚠️ **Erreur d'exécution :** ${detail}`,
            createdAt: Date.now(),
            metadata: { format: 'error' },
          },
        ]);
        return false;
      } finally {
        sendingRef.current = false;
        setSending(false);
      }
    },
    [n8nBaseUrl],
  );

  const handleSend = () => executeTextCommand(input);

  const openBaseContextMenuAt = useCallback(
    (tableId?: string, row = 0, col = 0) => {
      const { snapshot, cellEl, safeRow, safeCol } = findDomTableAndCell(
        rootRef.current,
        tableId,
        row,
        col,
      );
      if (!snapshot) return null;

      lastTablePosRef.current = { tableId: snapshot.id, row: safeRow, col: safeCol };
      highlightDomCell(
        rootRef.current,
        cellEl,
        `Menu contextuel [${safeRow + 1}, ${safeCol + 1}]`,
      );

      let x = 280;
      let y = 220;
      const anchorRect = (cellEl ?? snapshot.tableEl).getBoundingClientRect();
      x = Math.min(window.innerWidth - 310, Math.max(16, anchorRect.right + 8));
      y = Math.min(window.innerHeight - 360, Math.max(16, anchorRect.top));

      setTemplateMenu((prev) => ({ ...prev, open: false }));
      window.contextualMenuManager?.forceInit?.();
      window.contextualMenuManager?.openMenuAt?.({
        table: snapshot.tableEl,
        cell: cellEl ?? undefined,
        x,
        y,
        onSwitchBack: () => {
          setTemplateMenu({
            open: true,
            x,
            y,
            tableId: snapshot.id,
            row: safeRow,
            col: safeCol,
          });
        },
      });

      return { snapshot, safeRow, safeCol, x, y };
    },
    [],
  );

  useEffect(() => {
    const isVisibleInDom = () =>
      Boolean(rootRef.current && rootRef.current.offsetParent !== null);

    const handleAgentCommand = (event: Event) => {
      if (!isVisibleInDom()) return;
      const detail = (
        event as CustomEvent<{
          action?: 'insert' | 'send' | 'clear';
          command?: string;
        }>
      ).detail;
      if (!detail) return;
      if (detail.action === 'clear') {
        setMessages([]);
      } else if (detail.action === 'insert' && detail.command) {
        handleInsertCommand(detail.command);
      } else if (detail.action === 'send' && detail.command) {
        void executeTextCommand(detail.command);
      }
    };

    const handleSwitchToTemplateMenu = (event: Event) => {
      if (!isVisibleInDom()) return;
      const detail = (
        event as CustomEvent<{
          x?: number;
          y?: number;
          table?: HTMLTableElement | null;
          row?: number;
          col?: number;
        }>
      ).detail;
      const tableId = detail?.table?.dataset?.tableId || lastTablePosRef.current.tableId;
      setTemplateMenu({
        open: true,
        x: detail?.x ?? 260,
        y: detail?.y ?? 200,
        tableId,
        row: detail?.row ?? lastTablePosRef.current.row,
        col: detail?.col ?? lastTablePosRef.current.col,
      });
    };

    const handleMcpDispatch = (event: Event) => {
      if (!isVisibleInDom()) return;
      const detail = (
        event as CustomEvent<{
          name: string;
          args: Record<string, unknown>;
          handled: boolean;
          result?: Record<string, unknown>;
          promises: Promise<void>[];
        }>
      ).detail;
      if (!detail) return;

      const eventName = detail.name;
      const args = detail.args || {};
      const toolName = String(args.toolName || eventName);
      const toolArgs = (
        args.toolArgs && typeof args.toolArgs === 'object' ? args.toolArgs : args
      ) as Record<string, unknown>;

      if (eventName === 'atelier_inspect_dom') {
        const snapshots = listDomTables(rootRef.current);
        if (toolName === 'table_get') {
          const { snapshot } = findDomTableAndCell(
            rootRef.current,
            toolArgs.tableId ? String(toolArgs.tableId) : undefined,
          );
          if (!snapshot) {
            detail.handled = true;
            detail.result = {
              error: "Aucun tableau n'est encore affiché dans le Chat Atelier Pratique.",
            };
            return;
          }
          detail.handled = true;
          detail.result = {
            id: snapshot.id,
            title: snapshot.title,
            headers: snapshot.headers,
            rows: snapshot.rows,
            rowCount: snapshot.rowCount,
          };
          return;
        }

        const activeSnap =
          snapshots.find((t) => t.id === lastTablePosRef.current.tableId) ??
          snapshots[snapshots.length - 1] ??
          null;
        detail.handled = true;
        detail.result = {
          workspace: 'atelier-chat-execution',
          screen: 'chat-execution',
          commandInput: inputRef.current,
          activeTableId: activeSnap?.id ?? null,
          cursor: lastTablePosRef.current,
          tables: snapshots.map((t) => ({
            id: t.id,
            title: t.title,
            headers: t.headers,
            rowCount: t.rowCount,
          })),
          messageCount: messagesRef.current.length,
        };
        return;
      }

      if (eventName === 'context_menu_open') {
        const tableId = toolArgs.tableId ? String(toolArgs.tableId) : undefined;
        const row =
          typeof toolArgs.row === 'number' ? toolArgs.row : lastTablePosRef.current.row;
        const col =
          typeof toolArgs.col === 'number' ? toolArgs.col : lastTablePosRef.current.col;
        const variant = toolArgs.variant === 'templates' ? 'templates' : 'base';

        const { snapshot, cellEl, safeRow, safeCol } = findDomTableAndCell(
          rootRef.current,
          tableId,
          row,
          col,
        );
        if (!snapshot) {
          detail.handled = true;
          detail.result = { error: 'Aucun tableau trouvé à l’écran pour ouvrir le menu contextuel.' };
          return;
        }

        const anchorRect = (cellEl ?? snapshot.tableEl).getBoundingClientRect();
        const x = Math.min(window.innerWidth - 310, Math.max(16, anchorRect.right + 8));
        const y = Math.min(window.innerHeight - 360, Math.max(16, anchorRect.top));
        lastTablePosRef.current = { tableId: snapshot.id, row: safeRow, col: safeCol };
        highlightDomCell(
          rootRef.current,
          cellEl,
          `Menu ${variant === 'templates' ? 'Templates' : 'Base'} [${safeRow + 1}, ${safeCol + 1}]`,
        );

        if (variant === 'templates') {
          window.contextualMenuManager?.hideMenu?.();
          setTemplateMenu({
            open: true,
            x,
            y,
            tableId: snapshot.id,
            row: safeRow,
            col: safeCol,
          });
        } else {
          openBaseContextMenuAt(snapshot.id, safeRow, safeCol);
        }

        showMcpNotice(
          `MCP · Menu contextuel ${variant === 'templates' ? 'Templates' : 'Base (menu.js)'} ouvert`,
        );
        detail.handled = true;
        detail.result = {
          open: true,
          variant,
          tableId: snapshot.id,
          row: safeRow,
          col: safeCol,
        };
        return;
      }

      if (eventName === 'context_menu_switch') {
        const variant = toolArgs.variant === 'base' ? 'base' : 'templates';
        const { tableId, row, col } = lastTablePosRef.current;
        if (variant === 'templates') {
          window.contextualMenuManager?.hideMenu?.();
          const { snapshot, cellEl } = findDomTableAndCell(rootRef.current, tableId, row, col);
          const rect = (cellEl ?? snapshot?.tableEl)?.getBoundingClientRect();
          setTemplateMenu({
            open: true,
            x: rect ? Math.min(window.innerWidth - 310, Math.max(16, rect.right + 8)) : 260,
            y: rect ? Math.min(window.innerHeight - 360, Math.max(16, rect.top)) : 200,
            tableId: snapshot?.id ?? tableId,
            row,
            col,
          });
        } else {
          openBaseContextMenuAt(tableId, row, col);
        }
        showMcpNotice(`MCP · Bascule vers menu ${variant === 'templates' ? 'Templates' : 'Base'}`);
        detail.handled = true;
        detail.result = { open: true, variant };
        return;
      }

      if (eventName === 'context_menu_close') {
        window.contextualMenuManager?.hideMenu?.();
        setTemplateMenu((prev) => ({ ...prev, open: false }));
        showMcpNotice('MCP · Menu contextuel fermé');
        detail.handled = true;
        detail.result = { open: false };
        return;
      }

      if (eventName !== 'atelier_sync_ui') return;

      if (toolName === 'atelier_set_command_input') {
        const cmdText = String(toolArgs.commandText ?? '');
        setInput(cmdText);
        window.setTimeout(() => textareaRef.current?.focus(), 30);
        showMcpNotice('MCP · Commande rédigée dans la zone de saisie');
        detail.handled = true;
        detail.result = { commandInput: cmdText };
        return;
      }

      if (toolName === 'demarrer_select') {
        const cmdText = String(toolArgs.command ?? '');
        if (cmdText) {
          setInput(cmdText);
          window.setTimeout(() => textareaRef.current?.focus(), 30);
        }
        const label = `${toolArgs.softwareLabel || 'Logiciel'} → ${toolArgs.stepLabel || 'Étape'} (${toolArgs.modeLabel || 'Mode'})`;
        showMcpNotice(`MCP · Menu Démarrer : ${label}`);

        if (Boolean(toolArgs.executeNow) && cmdText) {
          detail.handled = true;
          const p = executeTextCommand(cmdText).then(async () => {
            await new Promise((r) => window.setTimeout(r, 120));
            const snapshots = listDomTables(rootRef.current);
            const last = snapshots[snapshots.length - 1];
            detail.result = {
              activeTableId: last?.id ?? null,
              tables: snapshots.map((t) => ({
                id: t.id,
                title: t.title,
                headers: t.headers,
                rowCount: t.rowCount,
              })),
            };
          });
          detail.promises.push(p);
          return;
        }

        detail.handled = true;
        detail.result = { selected: label, commandInput: cmdText };
        return;
      }

      if (toolName === 'atelier_send_command') {
        const cmdText = String(toolArgs.commandText || inputRef.current || '').trim();
        if (!cmdText) {
          detail.handled = true;
          detail.result = { error: 'Aucune commande fournie ou présente dans la zone de saisie.' };
          return;
        }
        showMcpNotice('MCP · Envoi de la commande au chat E-audit…');
        detail.handled = true;
        const p = executeTextCommand(cmdText).then(async () => {
          await new Promise((r) => window.setTimeout(r, 120));
          const snapshots = listDomTables(rootRef.current);
          const last = snapshots[snapshots.length - 1];
          if (last) {
            lastTablePosRef.current = { tableId: last.id, row: 0, col: 0 };
          }
          detail.result = {
            executedCommand: cmdText,
            generatedTableIds: snapshots.map((t) => ({
              id: t.id,
              title: t.title,
              headers: t.headers,
              rows: t.rowCount,
            })),
          };
        });
        detail.promises.push(p);
        return;
      }

      if (toolName === 'table_highlight_cell') {
        const { snapshot, cellEl, safeRow, safeCol } = findDomTableAndCell(
          rootRef.current,
          toolArgs.tableId ? String(toolArgs.tableId) : undefined,
          typeof toolArgs.row === 'number' ? toolArgs.row : 0,
          typeof toolArgs.col === 'number' ? toolArgs.col : 0,
        );
        if (!snapshot) {
          detail.handled = true;
          detail.result = { error: 'Aucun tableau trouvé dans le Chat Atelier Pratique.' };
          return;
        }
        const note = toolArgs.note
          ? String(toolArgs.note)
          : `Curseur Gemini Live [${safeRow + 1}, ${safeCol + 1}]`;
        highlightDomCell(rootRef.current, cellEl, note);
        lastTablePosRef.current = { tableId: snapshot.id, row: safeRow, col: safeCol };
        showMcpNotice(`MCP · ${note}`);
        detail.handled = true;
        detail.result = {
          tableId: snapshot.id,
          row: safeRow,
          col: safeCol,
          header: snapshot.headers[safeCol] ?? '',
          currentValue: (cellEl?.textContent || '').trim(),
          note,
        };
        return;
      }

      if (toolName === 'table_update_cell') {
        const row = typeof toolArgs.row === 'number' ? toolArgs.row : 0;
        const col = typeof toolArgs.col === 'number' ? toolArgs.col : 0;
        const { snapshot } = findDomTableAndCell(
          rootRef.current,
          toolArgs.tableId ? String(toolArgs.tableId) : undefined,
          row,
          col,
        );
        if (!snapshot) {
          detail.handled = true;
          detail.result = { error: 'Tableau introuvable.' };
          return;
        }
        const value = String(toolArgs.value ?? '');
        const updated = updateDomCellValue(
          rootRef.current,
          snapshot.tableEl,
          row,
          col,
          value,
        );
        lastTablePosRef.current = {
          tableId: snapshot.id,
          row: updated.safeRow,
          col: updated.safeCol,
        };
        showMcpNotice(
          `MCP · Cellule [${updated.safeRow + 1}, ${updated.header}] modifiée`,
        );
        detail.handled = true;
        detail.result = {
          tableId: snapshot.id,
          row: updated.safeRow,
          col: updated.safeCol,
          column: updated.header,
          value,
        };
        return;
      }

      if (
        toolName === 'table_insert_row' ||
        toolName === 'table_duplicate_row' ||
        toolName === 'table_delete_row' ||
        toolName === 'table_insert_column' ||
        toolName === 'table_delete_column' ||
        toolName === 'table_execute_action'
      ) {
        const { snapshot } = findDomTableAndCell(
          rootRef.current,
          toolArgs.tableId ? String(toolArgs.tableId) : undefined,
        );
        if (!snapshot) {
          detail.handled = true;
          detail.result = { error: 'Aucun tableau trouvé à modifier.' };
          return;
        }
        const mutation = executeDomTableMutation(snapshot, toolName, toolArgs);
        window.contextualMenuManager?.forceInit?.();
        showMcpNotice(`MCP · ${mutation.summary}`);
        detail.handled = true;
        detail.result = {
          tableId: snapshot.id,
          summary: mutation.summary,
          headers: mutation.headers,
          rowCount: mutation.rowCount,
        };
        return;
      }

      if (toolName === 'table_export_data') {
        const { snapshot } = findDomTableAndCell(
          rootRef.current,
          toolArgs.tableId ? String(toolArgs.tableId) : undefined,
        );
        if (!snapshot) {
          detail.handled = true;
          detail.result = { error: 'Aucun tableau trouvé à exporter.' };
          return;
        }
        const format = String(toolArgs.format || 'markdown') as
          | 'markdown'
          | 'csv'
          | 'json'
          | 'word_doc';
        const exported = exportDomTableContent(snapshot, format);
        if (Boolean(toolArgs.triggerDownload)) {
          triggerFileDownload(exported.filename, exported.mimeType, exported.content);
        }
        showMcpNotice(`MCP · Export ${format} (${exported.filename})`);
        detail.handled = true;
        detail.result = {
          filename: exported.filename,
          mimeType: exported.mimeType,
          preview: exported.content.slice(0, 1800),
        };
      }
    };

    window.addEventListener('eaudit:execution-chat-command', handleAgentCommand);
    window.addEventListener('eaudit:switch-to-template-menu', handleSwitchToTemplateMenu);
    window.addEventListener('eaudit:mcp-ui-dispatch', handleMcpDispatch);
    return () => {
      window.removeEventListener('eaudit:execution-chat-command', handleAgentCommand);
      window.removeEventListener('eaudit:switch-to-template-menu', handleSwitchToTemplateMenu);
      window.removeEventListener('eaudit:mcp-ui-dispatch', handleMcpDispatch);
    };
  }, [executeTextCommand, handleInsertCommand, openBaseContextMenuAt, showMcpNotice]);

  const handleTemplateExport = (
    format: TemplateMenuImportFormat,
    _designMode: TemplateMenuDesignMode,
  ) => {
    const { snapshot } = findDomTableAndCell(rootRef.current, templateMenu.tableId);
    if (!snapshot) return;
    const fmt = format === 'excel' || format === 'excel-multi' ? 'csv' : 'word_doc';
    const exp = exportDomTableContent(snapshot, fmt);
    triggerFileDownload(exp.filename, exp.mimeType, exp.content);
    setTemplateMenu((prev) => ({ ...prev, open: false }));
  };

  return (
    <div
      ref={rootRef}
      data-execution-chat-root="true"
      className="flex flex-1 min-h-[460px] flex-col gap-3 lg:min-h-0 lg:flex-row"
    >
      {/* PARTIE 1 (1/4 de l'écran) : Commandes générées à copier / coller */}
      <aside className="flex max-h-64 w-full shrink-0 flex-col rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900 lg:max-h-none lg:w-[27%] lg:min-w-[260px] lg:max-w-[350px]">
        <div className="flex items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
          <div className="min-w-0">
            <h2 className="font-display truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Commandes à exécuter
            </h2>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Copiez ou collez dans la zone de chat
            </p>
          </div>
          <button
            type="button"
            onClick={onBackToCommands}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1 text-[11px] font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3 w-3" />
            <span>Constructeur</span>
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-3">
          {commands.map((step, idx) => (
            <div
              key={`${step.stepId}-${idx}`}
              className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50/70 dark:border-zinc-800 dark:bg-zinc-950/60"
            >
              <div className="flex items-center justify-between gap-2 border-b border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900">
                <span className="truncate text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  {idx === 0 ? 'Active' : `Étape ${idx}`} · {step.title}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleCopyCommand(step.commandText, idx)}
                    title="Copier la commande"
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {copiedCmdIdx === idx ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-600" />
                        <span>Copié</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Copier</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleInsertCommand(step.commandText)}
                    title="Coller directement dans la zone de saisie du chat"
                    className="inline-flex items-center gap-1 rounded-md bg-[#7B1E3A] px-2 py-1 text-[11px] font-medium text-white transition-colors hover:bg-[#64162e] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ArrowDownToLine className="h-3 w-3" />
                    <span>Coller</span>
                  </button>
                </div>
              </div>
              <pre className="overflow-x-auto px-3 py-2.5 font-mono text-[11.5px] leading-relaxed text-zinc-800 whitespace-pre-wrap dark:text-zinc-200">
                {step.commandText}
              </pre>
            </div>
          ))}
        </div>
      </aside>

      {/* COLONNE PRINCIPALE (3/4 restants = Partie 3 Tables/Chat 2/4 + Partie 2 Zone de saisie 1/4) */}
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {/* PARTIE 3 (2/4 de l'écran) : Fil de discussion & Tables générées (Formatage data Types 1-5) */}
        <section className="flex min-h-[320px] flex-1 flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-2.5 dark:border-zinc-800">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <MessageSquare className="h-4 w-4 shrink-0 text-[#7B1E3A] dark:text-[#ff8fa8]" />
              <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Atelier pratique Chat E-Audit & Tables générées
              </h2>
              {mcpNotice && (
                <span className="inline-flex items-center gap-1 rounded-md border border-[#7B1E3A]/30 bg-[#7B1E3A]/10 px-2 py-0.5 text-[11px] font-medium text-[#7B1E3A] dark:border-[#ff8fa8]/40 dark:bg-[#ff8fa8]/15 dark:text-[#ff8fa8]">
                  <Sparkles className="h-3 w-3 shrink-0" />
                  <span className="truncate max-w-[280px]">{mcpNotice}</span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <ScreenSelector showLabel={false} />
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMessages([])}
                  title="Vider le fil du chat"
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-red-600 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Effacer</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            <div
              data-widescreen-target="container"
              className="mx-auto max-w-4xl space-y-5"
            >
              {messages.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 text-center">
                  <BrandMark size="lg" />
                  <h3 className="mt-4 font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
                    Prêt pour l’exécution de vos commandes E-audit
                  </h3>
                  <p className="mt-1.5 max-w-md text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                    Cliquez sur <strong>Coller</strong> dans le panneau de gauche, utilisez le menu{' '}
                    <strong>Démarrer</strong> ci-dessous ou sollicitez{' '}
                    <strong>Gemini Live</strong> pour générer vos tableaux structurés (Types 1 à 5). Faites un{' '}
                    <strong>clic droit</strong> sur n’importe quelle table générée pour modifier cellules/lignes/colonnes, importer ou exporter.
                  </p>
                </div>
              ) : (
                messages.map((msg) => {
                  if (msg.role === 'user') {
                    return (
                      <div key={msg.id} className="flex justify-end">
                        <div className="max-w-xl rounded-2xl rounded-tr-sm bg-[#7B1E3A] px-4 py-3 font-mono text-xs leading-relaxed text-white whitespace-pre-wrap shadow-xs">
                          {msg.content}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={msg.id}
                      data-execution-msg-id={msg.id}
                      className="flex items-start gap-3"
                    >
                      <BrandMark size="sm" className="mt-1" />
                      <div
                        data-widescreen-target="bubble"
                        className="min-w-0 flex-1"
                      >
                        <div
                          data-widescreen-target="bubble-inner"
                          className="rounded-2xl rounded-tl-sm border border-zinc-200 bg-zinc-50/50 px-4 py-3.5 dark:border-zinc-800 dark:bg-zinc-950/50"
                        >
                          <MarkdownMessage
                            content={msg.content}
                            isDark={isDark}
                          />

                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/80 pt-2 text-[11px] text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                            <span className="font-mono">
                              {formatClock(msg.createdAt)}
                              {msg.metadata?.caseName
                                ? ` · ${msg.metadata.caseName}`
                                : ''}
                              {msg.metadata?.routeKey
                                ? ` (${msg.metadata.routeKey})`
                                : ''}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCopyMessage(msg)}
                              className="inline-flex items-center gap-1 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                            >
                              {copiedMsgId === msg.id ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                  <span>Copié</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5" />
                                  <span>Copier brut</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}

              {sending && (
                <div className="flex items-start gap-3">
                  <BrandMark size="sm" className="mt-1" />
                  <div className="inline-flex items-center gap-2.5 rounded-2xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300">
                    <Loader2 className="h-4 w-4 animate-spin text-[#7B1E3A] dark:text-[#ff8fa8]" />
                    <span>Exécution du workflow n8n en cours…</span>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
          </div>
        </section>

        {/* PARTIE 2 (1/4 de l'écran) : Zone de saisie du chat + Bouton Menu Démarrer (pas de overflow-hidden ici) */}
        <section className="shrink-0 rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
          <textarea
            ref={textareaRef}
            rows={3}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder="Saisissez votre commande d’audit ou sélectionnez via Démarrer... (Entrée pour envoyer)"
            className="w-full resize-none bg-transparent text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none dark:text-zinc-100 dark:placeholder:text-zinc-500"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2.5 border-t border-zinc-200/80 pt-2.5 dark:border-zinc-800">
            <div className="flex flex-wrap items-center gap-2">
              <DemarrerMenu
                onInsertCommand={handleInsertCommand}
                disabled={sending}
              />
              <button
                type="button"
                onClick={() => askGeminiDraftCommand(input || undefined)}
                title="Demander à l'agent Gemini Live de rédiger ou corriger votre commande"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#7B1E3A]/30 bg-[#7B1E3A]/5 px-3 py-2 text-xs font-semibold text-[#7B1E3A] transition-colors hover:bg-[#7B1E3A]/15 dark:border-[#ff8fa8]/35 dark:bg-[#ff8fa8]/10 dark:text-[#ff8fa8] dark:hover:bg-[#ff8fa8]/20 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Rédiger avec Gemini Live</span>
              </button>
            </div>
            <button
              type="button"
              disabled={!input.trim() || sending}
              onClick={() => void handleSend()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#7B1E3A] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#64162e] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Envoyer</span>
            </button>
          </div>
        </section>
      </div>

      <AtelierTemplateContextMenu
        isOpen={templateMenu.open}
        position={{ x: templateMenu.x, y: templateMenu.y }}
        onClose={() => setTemplateMenu((prev) => ({ ...prev, open: false }))}
        onSwitchToBaseMenu={() => {
          setTemplateMenu((prev) => ({ ...prev, open: false }));
          openBaseContextMenuAt(templateMenu.tableId, templateMenu.row, templateMenu.col);
        }}
        onImport={() => setTemplateMenu((prev) => ({ ...prev, open: false }))}
        onExport={handleTemplateExport}
      />
    </div>
  );
};
