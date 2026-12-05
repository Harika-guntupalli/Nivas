import type {
  CorpusTransactionRecord,
  ExpenseCategory,
  ExpenseRecord,
  LedgerDataset,
  PaymentRecord,
  PaymentStatus,
  UnitRecord,
} from '../types/ledger';

const inrFormatter = new Intl.NumberFormat('en-IN', {
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});

export function formatInrNumber(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return inrFormatter.format(Math.abs(safe));
}

export function formatRs(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (safe < 0) {
    return `(-) Rs. ${inrFormatter.format(Math.abs(safe))}`;
  }
  return `Rs. ${inrFormatter.format(safe)}`;
}

export function formatRsSlash(amount: number): string {
  return `${formatRs(amount)} /-`;
}

export function formatMonthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return month;
  const date = new Date(Date.UTC(y, m - 1, 1));
  return date.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatShortMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return month;
  const date = new Date(Date.UTC(y, m - 1, 1));
  return date.toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatDisplayDate(isoDate: string): string {
  if (!isoDate) return '—';
  const parts = isoDate.split('-').map(Number);
  if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    return d.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function getNextMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return '2026-12';
  const nextM = m === 12 ? 1 : m + 1;
  const nextY = m === 12 ? y + 1 : y;
  return `${nextY}-${String(nextM).padStart(2, '0')}`;
}

export function getPreviousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return '2026-10';
  const prevM = m === 1 ? 12 : m - 1;
  const prevY = m === 1 ? y - 1 : y;
  return `${prevY}-${String(prevM).padStart(2, '0')}`;
}

export function getAvailableMonths(dataset: LedgerDataset): string[] {
  const set = new Set<string>(['2026-11']);
  for (const p of dataset.payments) set.add(p.month);
  for (const e of dataset.expenses) set.add(e.month);
  for (const c of dataset.corpusTransactions ?? []) set.add(c.month);
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

export interface FlatMonthSummary {
  unit: UnitRecord;
  payments: PaymentRecord[];
  dueAmount: number;
  paidAmount: number;
  balance: number;
  status: PaymentStatus;
  latestPayment: PaymentRecord | null;
}

export interface CategoryBreakdownItem {
  category: ExpenseCategory;
  label: string;
  amount: number;
  percentage: number;
}

export interface MonthlyComputedMetrics {
  month: string;
  flatRows: FlatMonthSummary[];
  monthPayments: PaymentRecord[];
  monthExpenses: ExpenseRecord[];
  monthCorpusTransactions: CorpusTransactionRecord[];
  totalBilled: number;
  totalCollected: number;
  totalOutstanding: number;
  totalExpenses: number;
  totalCorpusAdded: number;
  totalCorpusExpenses: number;
  netCorpusActivity: number;
  netBalance: number;
  openingCorpusBeforeMonth: number;
  closingCorpusTillMonth: number;
  paidFlatsCount: number;
  partialFlatsCount: number;
  pendingFlatsCount: number;
  collectionRate: number;
  categoryBreakdown: CategoryBreakdownItem[];
}

export function computeMonthlyMetrics(
  dataset: LedgerDataset,
  month: string
): MonthlyComputedMetrics {
  const allCorpus = dataset.corpusTransactions ?? [];
  const monthPayments = dataset.payments.filter((p) => p.month === month);
  const monthExpenses = dataset.expenses
    .filter((e) => e.month === month)
    .sort((a, b) => a.date.localeCompare(b.date));
  const monthCorpusTransactions = allCorpus
    .filter((c) => c.month === month)
    .sort((a, b) => a.date.localeCompare(b.date));

  const sortedUnits = [...dataset.units].sort((a, b) =>
    a.flatNumber.localeCompare(b.flatNumber, undefined, { numeric: true })
  );

  const flatRows: FlatMonthSummary[] = sortedUnits.map((unit) => {
    const unitPayments = monthPayments.filter((p) => p.unitId === unit.id);
    const hasRecords = unitPayments.length > 0;
    const dueAmount = hasRecords
      ? unitPayments.reduce((sum, p) => sum + p.dueAmount, 0)
      : unit.monthlyMaintenance;
    const paidAmount = unitPayments.reduce((sum, p) => sum + p.paidAmount, 0);
    const balance = Math.max(0, dueAmount - paidAmount);
    const status: PaymentStatus =
      paidAmount >= dueAmount && dueAmount > 0
        ? 'paid'
        : paidAmount > 0
          ? 'partial'
          : 'pending';
    const latestPayment =
      unitPayments.length > 0 ? unitPayments[unitPayments.length - 1] : null;

    return {
      unit,
      payments: unitPayments,
      dueAmount,
      paidAmount,
      balance,
      status,
      latestPayment,
    };
  });

  const totalBilled = flatRows.reduce((s, r) => s + r.dueAmount, 0);
  const totalCollected = flatRows.reduce((s, r) => s + r.paidAmount, 0);
  const totalOutstanding = Math.max(0, totalBilled - totalCollected);
  const totalExpenses = monthExpenses.reduce((s, e) => s + e.amount, 0);
  const totalCorpusAdded = monthCorpusTransactions
    .filter((c) => c.type === 'addition')
    .reduce((s, c) => s + c.amount, 0);
  const totalCorpusExpenses = monthCorpusTransactions
    .filter((c) => c.type === 'expense')
    .reduce((s, c) => s + c.amount, 0);
  const netCorpusActivity = totalCorpusAdded - totalCorpusExpenses;
  const netBalance = totalCollected - totalExpenses;

  const priorIncome = dataset.payments
    .filter((p) => p.month < month)
    .reduce((s, p) => s + p.paidAmount, 0);
  const priorExpenses = dataset.expenses
    .filter((e) => e.month < month)
    .reduce((s, e) => s + e.amount, 0);
  const priorCorpusAdded = allCorpus
    .filter((c) => c.month < month && c.type === 'addition')
    .reduce((s, c) => s + c.amount, 0);
  const priorCorpusExpenses = allCorpus
    .filter((c) => c.month < month && c.type === 'expense')
    .reduce((s, c) => s + c.amount, 0);

  const openingCorpusBeforeMonth =
    dataset.settings.openingCorpus +
    priorIncome -
    priorExpenses +
    priorCorpusAdded -
    priorCorpusExpenses;
  const closingCorpusTillMonth = openingCorpusBeforeMonth + netBalance + netCorpusActivity;

  const paidFlatsCount = flatRows.filter((r) => r.status === 'paid').length;
  const partialFlatsCount = flatRows.filter((r) => r.status === 'partial').length;
  const pendingFlatsCount = flatRows.filter((r) => r.status === 'pending').length;
  const collectionRate = totalBilled > 0 ? (totalCollected / totalBilled) * 100 : 0;

  const catTotals = new Map<ExpenseCategory, number>();
  for (const exp of monthExpenses) {
    catTotals.set(exp.category, (catTotals.get(exp.category) || 0) + exp.amount);
  }

  const categoryShortLabel = (cat: ExpenseCategory): string => {
    if (cat === 'Watchman & Staff') return 'Watchman';
    if (cat === 'Electricity / Power') return 'Power';
    if (cat === 'Water Tanker') return 'Water Tanker';
    if (cat === 'Sanitation & Garbage') return 'Garbage';
    if (cat === 'Common Area & Puja') return 'Flowers + Oil';
    if (cat === 'Repairs & Maintenance') return 'Maintenance';
    return 'Other Utilities';
  };

  const categoryBreakdown: CategoryBreakdownItem[] = Array.from(catTotals.entries())
    .map(([category, amount]) => ({
      category,
      label: categoryShortLabel(category),
      amount,
      percentage: totalExpenses > 0 ? (amount / totalExpenses) * 100 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  return {
    month,
    flatRows,
    monthPayments,
    monthExpenses,
    monthCorpusTransactions,
    totalBilled,
    totalCollected,
    totalOutstanding,
    totalExpenses,
    totalCorpusAdded,
    totalCorpusExpenses,
    netCorpusActivity,
    netBalance,
    openingCorpusBeforeMonth,
    closingCorpusTillMonth,
    paidFlatsCount,
    partialFlatsCount,
    pendingFlatsCount,
    collectionRate,
    categoryBreakdown,
  };
}
