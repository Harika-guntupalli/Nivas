import type { LedgerDataset, PaymentRecord, UnitRecord } from '../types/ledger';
import {
  computeMonthlyMetrics,
  formatDisplayDate,
  formatMonthLabel,
  formatRs,
  formatRsSlash,
  formatShortMonth,
} from './format';
import { triggerFileDownload } from './api';

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function exportPaymentHistoryCsv(
  payments: PaymentRecord[],
  units: UnitRecord[],
  filename = 'apartment-payment-history.csv'
): void {
  const unitMap = new Map(units.map((u) => [u.id, u]));
  const lines: string[] = [];
  lines.push(
    [
      'Month',
      'Flat',
      'Owner',
      'Tenant',
      'Payer',
      'Paid By',
      'Due (Rs.)',
      'Paid (Rs.)',
      'Balance (Rs.)',
      'Status',
      'Paid Date',
      'Mode',
      'Receipt No',
      'Notes',
    ].join(',')
  );

  const sorted = [...payments].sort(
    (a, b) =>
      b.month.localeCompare(a.month) ||
      a.flatNumber.localeCompare(b.flatNumber, undefined, { numeric: true })
  );

  for (const p of sorted) {
    const unit = unitMap.get(p.unitId);
    lines.push(
      [
        p.month,
        `Flat ${p.flatNumber}`,
        unit?.ownerName || '-',
        unit?.tenantName || '-',
        p.payerName || '-',
        p.paidByRole,
        p.dueAmount,
        p.paidAmount,
        Math.max(0, p.dueAmount - p.paidAmount),
        p.status,
        p.paidDate || '-',
        p.paymentMode,
        p.receiptNo || '-',
        p.notes || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  triggerFileDownload(blob, filename);
}

export function exportStandaloneHtmlStatement(
  dataset: LedgerDataset,
  month: string
): void {
  const metrics = computeMonthlyMetrics(dataset, month);
  const half = Math.ceil(metrics.flatRows.length / 2);
  const leftFlats = metrics.flatRows.slice(0, half);
  const rightFlats = metrics.flatRows.slice(half);

  const flatRowsHtml = Array.from({ length: half })
    .map((_, idx) => {
      const left = leftFlats[idx];
      const right = rightFlats[idx];
      const renderCell = (item: typeof left) => {
        if (!item) return '<td class="spacer"></td><td class="spacer"></td>';
        return `
          <td class="flat-name">Flat ${escapeHtml(item.unit.flatNumber)}</td>
          <td class="amount">${escapeHtml(formatRs(item.paidAmount))}</td>
        `;
      };
      return `<tr>${renderCell(left)}<td class="gap"></td>${renderCell(right)}</tr>`;
    })
    .join('\n');

  const expenseRowsHtml =
    metrics.monthExpenses.length > 0
      ? metrics.monthExpenses
          .map(
            (exp) => `
          <tr>
            <td class="exp-title">${escapeHtml(exp.title)}</td>
            <td class="exp-meta">${escapeHtml(exp.category)} · ${escapeHtml(formatDisplayDate(exp.date))}</td>
            <td class="amount">${escapeHtml(formatRs(exp.amount))}</td>
          </tr>`
          )
          .join('\n')
      : `<tr><td colspan="3" class="empty">No expenses recorded for ${escapeHtml(formatMonthLabel(month))}.</td></tr>`;

  const corpusRowsHtml =
    metrics.monthCorpusTransactions.length > 0
      ? metrics.monthCorpusTransactions
          .map(
            (crp) => `
          <tr>
            <td class="exp-title">${escapeHtml(crp.title)}</td>
            <td class="exp-meta">${escapeHtml(
              crp.type === 'addition' ? 'Corpus Fund Added' : 'Corpus Expense'
            )} · ${escapeHtml(formatDisplayDate(crp.date))}${
              crp.flatNumber ? ` · Flat ${escapeHtml(crp.flatNumber)}` : crp.vendor ? ` · ${escapeHtml(crp.vendor)}` : ''
            }</td>
            <td class="amount">${crp.type === 'addition' ? '+' : '-'} ${escapeHtml(formatRs(crp.amount))}</td>
          </tr>`
          )
          .join('\n')
      : `<tr><td colspan="3" class="empty">No corpus fund additions or corpus expenses recorded for ${escapeHtml(formatMonthLabel(month))}.</td></tr>`;

  const topTwo = metrics.categoryBreakdown
    .slice(0, 2)
    .map(
      (item) =>
        `${escapeHtml(item.label)} = ${escapeHtml(formatRs(item.amount))} (${item.percentage.toFixed(1)}%)`
    )
    .join(' · ');

  const netLabel = metrics.netBalance >= 0 ? 'Surplus C/F' : 'Deficit C/F';
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Building Maintenance Sheet — ${escapeHtml(formatMonthLabel(month))}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 32px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; background: #ffffff; }
    .sheet { max-width: 920px; margin: 0 auto; }
    .banner { background: #1B365D; color: #ffffff; text-align: center; padding: 20px 24px; border-radius: 2px; }
    .banner h1 { margin: 0; font-size: 22px; letter-spacing: 0.04em; }
    .banner p { margin: 6px 0 0; font-size: 13px; color: #cbd5e1; }
    h2 { margin: 24px 0 10px; font-size: 14px; color: #1B365D; letter-spacing: 0.02em; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    .flat-grid td { border: 1px solid #cbd5e1; padding: 8px 12px; }
    .flat-grid td.gap { border: none; width: 24px; padding: 0; }
    .flat-grid td.spacer { border: none; }
    .flat-name { color: #334155; }
    .amount { text-align: right; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 600; white-space: nowrap; }
    .total-bar { display: flex; justify-content: space-between; align-items: center; padding: 10px 14px; margin-top: 10px; font-weight: 700; font-size: 13px; }
    .total-income { background: #eff6ff; border: 1.5px solid #1B365D; color: #1B365D; }
    .total-expense { background: #fef2f2; border: 1.5px solid #b91c1c; color: #b91c1c; }
    .expense-table td { border: 1px solid #e2e8f0; padding: 9px 12px; }
    .exp-meta { color: #64748b; font-size: 12px; }
    .summary-box { margin-top: 22px; background: #fefce8; border: 1.5px solid #ca8a04; padding: 16px 18px; }
    .summary-box h3 { margin: 0 0 8px; font-size: 14px; color: #1B365D; }
    .summary-line { margin: 5px 0; font-size: 13.5px; }
    .corpus { font-weight: 700; margin-top: 8px; }
    .footer { text-align: center; margin-top: 22px; font-size: 12px; color: #475569; }
    .footer-sub { color: #94a3b8; margin-top: 4px; font-size: 11px; }
    .empty { text-align: center; color: #64748b; padding: 16px; }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="banner">
      <h1>BUILDING MAINTENANCE SHEET</h1>
      <p>${escapeHtml(formatMonthLabel(month))} · ${escapeHtml(dataset.settings.buildingName)}</p>
    </div>

    <h2>1. COLLECTION — ${escapeHtml(formatRs(dataset.settings.defaultMonthlyFee))} per flat</h2>
    <table class="flat-grid">
      <tbody>
        ${flatRowsHtml}
      </tbody>
    </table>
    <div class="total-bar total-income">
      <span>TOTAL COLLECTED</span>
      <span class="amount">${escapeHtml(formatRs(metrics.totalCollected))}</span>
    </div>

    <h2>2. EXPENSES</h2>
    <table class="expense-table">
      <tbody>
        ${expenseRowsHtml}
      </tbody>
    </table>
    <div class="total-bar total-expense">
      <span>TOTAL EXPENSES</span>
      <span class="amount">${escapeHtml(formatRs(metrics.totalExpenses))}</span>
    </div>

    <h2>3. CORPUS FUND &amp; CORPUS EXPENSES</h2>
    <table class="expense-table">
      <tbody>
        ${corpusRowsHtml}
      </tbody>
    </table>
    <div class="total-bar total-income">
      <span>CORPUS ADDED: ${escapeHtml(formatRs(metrics.totalCorpusAdded))} · CORPUS EXPENSES: ${escapeHtml(formatRs(metrics.totalCorpusExpenses))}</span>
      <span class="amount">Net: ${escapeHtml(formatRs(metrics.netCorpusActivity))}</span>
    </div>

    <div class="summary-box">
      <h3>4. SUMMARY</h3>
      <div class="summary-line">
        Income: <strong>${escapeHtml(formatRs(metrics.totalCollected))}</strong> ·
        Expenses: <strong>${escapeHtml(formatRs(metrics.totalExpenses))}</strong> ·
        ${escapeHtml(netLabel)}: <strong>${escapeHtml(formatRs(metrics.netBalance))}</strong>
      </div>
      <div class="summary-line">
        Corpus Added: <strong>${escapeHtml(formatRs(metrics.totalCorpusAdded))}</strong> ·
        Corpus Expenses: <strong>${escapeHtml(formatRs(metrics.totalCorpusExpenses))}</strong>
      </div>
      <div class="summary-line corpus">
        Corpus Till ${escapeHtml(formatShortMonth(month))}: ${escapeHtml(formatRsSlash(metrics.closingCorpusTillMonth))}
      </div>
    </div>

    <div class="footer">
      ${topTwo ? `<div>${topTwo}</div>` : ''}
      <div class="footer-sub">${escapeHtml(dataset.settings.footerNote || 'Monthly Financial Statement')}</div>
    </div>
  </div>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  triggerFileDownload(blob, `building-maintenance-sheet-${month}.html`);
}
