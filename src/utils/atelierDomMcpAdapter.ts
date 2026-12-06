import { applyAtelierTableAction } from './atelierFixtures';
import type { AtelierTable, AtelierTableAction } from '../types/atelier';

export interface DomTableSnapshot {
  id: string;
  title: string;
  headers: string[];
  rows: string[][];
  rowCount: number;
  tableEl: HTMLTableElement;
}

function getBodyDataRows(tableEl: HTMLTableElement): HTMLTableRowElement[] {
  const tbody = tableEl.querySelector('tbody');
  if (tbody) {
    return Array.from(tbody.querySelectorAll<HTMLTableRowElement>('tr')).filter(
      (tr) => !tr.dataset.eauditTotalRow && tr.querySelectorAll('td').length > 0,
    );
  }
  const allRows = Array.from(tableEl.querySelectorAll<HTMLTableRowElement>('tr'));
  return allRows.filter((tr, idx) => idx > 0 && !tr.dataset.eauditTotalRow);
}

function getTableHeaders(tableEl: HTMLTableElement): string[] {
  const theadRow = tableEl.querySelector('thead tr:last-child');
  if (theadRow) {
    return Array.from(theadRow.querySelectorAll('th, td')).map((cell) =>
      (cell.textContent || '').replace(/\s+/g, ' ').trim(),
    );
  }
  const firstRow = tableEl.querySelector('tr');
  if (!firstRow) return [];
  return Array.from(firstRow.querySelectorAll('th, td')).map((cell) =>
    (cell.textContent || '').replace(/\s+/g, ' ').trim(),
  );
}

export function listDomTables(rootEl: HTMLElement | null): DomTableSnapshot[] {
  if (!rootEl) return [];
  const tables = Array.from(rootEl.querySelectorAll<HTMLTableElement>('table'));
  return tables.map((tableEl, idx) => {
    if (!tableEl.dataset.tableId) {
      tableEl.dataset.tableId = `exec-tbl-${idx + 1}`;
    }
    const headers = getTableHeaders(tableEl);
    const bodyRows = getBodyDataRows(tableEl);
    const rows = bodyRows.map((tr) =>
      Array.from(tr.querySelectorAll('td, th')).map((cell) =>
        (cell.textContent || '').replace(/\s+/g, ' ').trim(),
      ),
    );
    const card = tableEl.closest('.eaudit-table-card');
    const msgWrapper = tableEl.closest('[data-execution-msg-id]');
    const title =
      tableEl.dataset.tableTitle ||
      card?.getAttribute('data-table-title') ||
      `Table ${idx + 1}${headers[0] ? ` (${headers.slice(0, 3).join(' · ')})` : ''}` +
        (msgWrapper ? '' : '');

    return {
      id: tableEl.dataset.tableId,
      title,
      headers,
      rows,
      rowCount: rows.length,
      tableEl,
    };
  });
}

export function findDomTableAndCell(
  rootEl: HTMLElement | null,
  tableId?: string,
  row = 0,
  col = 0,
): {
  snapshot: DomTableSnapshot | null;
  cellEl: HTMLTableCellElement | null;
  safeRow: number;
  safeCol: number;
} {
  const all = listDomTables(rootEl);
  if (all.length === 0) {
    return { snapshot: null, cellEl: null, safeRow: 0, safeCol: 0 };
  }

  let snapshot: DomTableSnapshot | undefined;
  if (tableId) {
    snapshot = all.find((t) => t.id === tableId);
  }
  if (!snapshot) {
    // Prefer the most recently generated table with rows > 0, or the last table
    const withData = all.filter((t) => t.rowCount > 0);
    snapshot = withData[withData.length - 1] ?? all[all.length - 1];
  }

  const bodyRows = getBodyDataRows(snapshot.tableEl);
  const safeRow =
    bodyRows.length > 0 ? Math.max(0, Math.min(Number(row) || 0, bodyRows.length - 1)) : 0;
  const targetTr = bodyRows[safeRow];
  const cells = targetTr
    ? Array.from(targetTr.querySelectorAll<HTMLTableCellElement>('td, th'))
    : Array.from(snapshot.tableEl.querySelectorAll<HTMLTableCellElement>('th, td'));
  const safeCol =
    cells.length > 0 ? Math.max(0, Math.min(Number(col) || 0, cells.length - 1)) : 0;
  const cellEl = cells[safeCol] ?? null;

  return { snapshot, cellEl, safeRow, safeCol };
}

export function highlightDomCell(
  rootEl: HTMLElement | null,
  cellEl: HTMLTableCellElement | null,
  label?: string,
): void {
  if (rootEl) {
    rootEl.querySelectorAll('.eaudit-gemini-cursor-cell').forEach((el) => {
      el.classList.remove('eaudit-gemini-cursor-cell');
      el.removeAttribute('data-gemini-cursor-label');
    });
  }
  if (!cellEl) return;
  cellEl.classList.add('eaudit-gemini-cursor-cell');
  if (label) {
    cellEl.setAttribute('data-gemini-cursor-label', label);
  }
  cellEl.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
}

export function updateDomCellValue(
  rootEl: HTMLElement | null,
  tableEl: HTMLTableElement,
  row: number,
  col: number,
  value: string,
): { safeRow: number; safeCol: number; header: string; previousValue: string } {
  const bodyRows = getBodyDataRows(tableEl);
  const headers = getTableHeaders(tableEl);
  if (bodyRows.length === 0) {
    return { safeRow: 0, safeCol: 0, header: headers[0] ?? '', previousValue: '' };
  }
  const safeRow = Math.max(0, Math.min(Number(row) || 0, bodyRows.length - 1));
  const tr = bodyRows[safeRow];
  const cells = Array.from(tr.querySelectorAll<HTMLTableCellElement>('td, th'));
  const safeCol = Math.max(0, Math.min(Number(col) || 0, Math.max(0, cells.length - 1)));
  const cell = cells[safeCol];
  const previousValue = (cell?.textContent || '').trim();
  if (cell) {
    cell.textContent = value;
    highlightDomCell(rootEl, cell, `Modifié: ${value}`);
  }
  return {
    safeRow,
    safeCol,
    header: headers[safeCol] ?? `Col ${safeCol + 1}`,
    previousValue,
  };
}

function applyRiskClassToCell(td: HTMLTableCellElement, text: string): void {
  td.classList.remove('eaudit-cell-risk-high', 'eaudit-cell-risk-med', 'eaudit-cell-risk-low');
  const lower = text.toLowerCase();
  if (lower.includes('élev') || lower.includes('elev') || lower.includes('critique') || lower.includes('haut')) {
    td.classList.add('eaudit-cell-risk-high');
  } else if (lower.includes('moyen') || lower.includes('modér')) {
    td.classList.add('eaudit-cell-risk-med');
  } else if (lower.includes('faible') || lower.includes('conforme')) {
    td.classList.add('eaudit-cell-risk-low');
  }
}

export function rewriteDomTable(
  tableEl: HTMLTableElement,
  headers: string[],
  rows: string[][],
  totalRow?: string[] | null,
): void {
  let thead = tableEl.querySelector('thead');
  if (!thead) {
    thead = document.createElement('thead');
    tableEl.prepend(thead);
  }
  thead.innerHTML = '';
  const headTr = document.createElement('tr');
  headers.forEach((h) => {
    const th = document.createElement('th');
    th.textContent = h;
    headTr.appendChild(th);
  });
  thead.appendChild(headTr);

  let tbody = tableEl.querySelector('tbody');
  if (!tbody) {
    tbody = document.createElement('tbody');
    tableEl.appendChild(tbody);
  }
  tbody.innerHTML = '';

  rows.forEach((r) => {
    const tr = document.createElement('tr');
    headers.forEach((_, cIdx) => {
      const td = document.createElement('td');
      const val = r[cIdx] ?? '';
      td.textContent = val;
      applyRiskClassToCell(td, val);
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });

  if (totalRow && totalRow.length > 0) {
    const tTr = document.createElement('tr');
    tTr.dataset.eauditTotalRow = 'true';
    tTr.className = 'font-semibold bg-zinc-100 dark:bg-zinc-800/80';
    headers.forEach((_, cIdx) => {
      const td = document.createElement('td');
      td.textContent = totalRow[cIdx] ?? '';
      tTr.appendChild(td);
    });
    tbody.appendChild(tTr);
  }
}

export function executeDomTableMutation(
  snapshot: DomTableSnapshot,
  toolName: string,
  args: Record<string, unknown>,
): { summary: string; headers: string[]; rowCount: number } {
  const virtualTable: AtelierTable = {
    id: snapshot.id,
    title: snapshot.title,
    kind: 'data',
    headers: [...snapshot.headers],
    rows: snapshot.rows.map((r) => [...r]),
  };

  let action: AtelierTableAction = 'evaluate_risks';
  const row = typeof args.row === 'number' ? args.row : Number(args.afterRow ?? 0) || 0;
  const col = typeof args.col === 'number' ? args.col : Number(args.afterCol ?? 0) || 0;

  if (toolName === 'table_insert_row') {
    action = 'insert_row';
  } else if (toolName === 'table_duplicate_row') {
    action = 'duplicate_row';
  } else if (toolName === 'table_delete_row') {
    action = 'delete_row';
  } else if (toolName === 'table_insert_column') {
    action = 'insert_column';
  } else if (toolName === 'table_delete_column') {
    action = 'delete_column';
  } else if (toolName === 'table_execute_action') {
    action = String(args.action || 'evaluate_risks') as AtelierTableAction;
  }

  const { updatedTable, summary } = applyAtelierTableAction(virtualTable, action, row, col, {
    columnName: args.columnName ? String(args.columnName) : undefined,
    sampleSize: typeof args.sampleSize === 'number' ? args.sampleSize : undefined,
  });

  if (toolName === 'table_insert_row' && typeof args.values === 'string' && args.values.trim()) {
    const vals = args.values.split('|').map((s) => s.trim());
    const afterRow =
      typeof args.afterRow === 'number' ? args.afterRow : Math.max(0, snapshot.rows.length - 1);
    const targetIdx =
      snapshot.rows.length > 0 ? Math.min(afterRow + 1, updatedTable.rows.length - 1) : 0;
    if (updatedTable.rows[targetIdx]) {
      updatedTable.rows[targetIdx] = updatedTable.headers.map(
        (_, i) => vals[i] ?? updatedTable.rows[targetIdx][i] ?? '',
      );
    }
  }

  rewriteDomTable(
    snapshot.tableEl,
    updatedTable.headers,
    updatedTable.rows,
    updatedTable.totalRow ?? null,
  );

  return {
    summary,
    headers: updatedTable.headers,
    rowCount: updatedTable.rows.length,
  };
}

export function exportDomTableContent(
  snapshot: DomTableSnapshot,
  format: 'markdown' | 'csv' | 'json' | 'word_doc',
): { filename: string; mimeType: string; content: string } {
  const { headers, rows, title } = snapshot;
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'e-audit-table';

  if (format === 'csv') {
    const lines = [headers, ...rows].map((row) =>
      row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(';'),
    );
    return {
      filename: `${slug}.csv`,
      mimeType: 'text/csv;charset=utf-8;',
      content: '\uFEFF' + lines.join('\n'),
    };
  }

  if (format === 'json') {
    return {
      filename: `${slug}.json`,
      mimeType: 'application/json;charset=utf-8;',
      content: JSON.stringify({ title, headers, rows }, null, 2),
    };
  }

  if (format === 'word_doc') {
    const ths = headers.map((h) => `<th style="background:#7B1E3A;color:#fff;padding:6px;">${h}</th>`).join('');
    const trs = rows
      .map(
        (r) =>
          `<tr>${headers.map((_, i) => `<td style="border:1px solid #ccc;padding:6px;">${r[i] ?? ''}</td>`).join('')}</tr>`,
      )
      .join('');
    const html = `<html><head><meta charset="utf-8"/></head><body><h2>${title}</h2><table border="1" cellspacing="0" cellpadding="6"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></body></html>`;
    return {
      filename: `${slug}.doc`,
      mimeType: 'application/msword;charset=utf-8;',
      content: html,
    };
  }

  const headerLine = `| ${headers.join(' | ')} |`;
  const sepLine = `| ${headers.map(() => '---').join(' | ')} |`;
  const bodyLines = rows.map((r) => `| ${headers.map((_, i) => r[i] ?? '').join(' | ')} |`);
  return {
    filename: `${slug}.md`,
    mimeType: 'text/markdown;charset=utf-8;',
    content: [headerLine, sepLine, ...bodyLines].join('\n'),
  };
}
