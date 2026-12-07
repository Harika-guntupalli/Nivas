import type {
  CorpusTransactionRecord,
  ExpenseCategory,
  ExpenseRecord,
  LedgerDataset,
  PaymentRecord,
  PaymentStatus,
  UnitRecord,
  WaterBillingMode,
  WaterMeterUnit,
  WaterReadingRecord,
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
  for (const w of dataset.waterReadings ?? []) set.add(w.month);
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

export function getMonthEndDate(month: string): string {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return `${month}-28`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

export function formatMeterReading(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return inrFormatter.format(safe);
}

const rateFormatter = new Intl.NumberFormat('en-IN', {
  maximumFractionDigits: 4,
  minimumFractionDigits: 0,
});

export function formatRatePerUnit(rate: number): string {
  const safe = Number.isFinite(rate) ? Math.max(0, rate) : 0;
  return `Rs. ${rateFormatter.format(Math.round(safe * 10000) / 10000)}`;
}

export function computeWaterUsage(reading: WaterReadingRecord): number | null {
  if (reading.endReading === null || !Number.isFinite(reading.endReading)) {
    return null;
  }
  const diff = reading.endReading - reading.startReading;
  return Math.max(0, Math.round(diff * 100) / 100);
}

export function computeReadingWaterCharge(
  reading: WaterReadingRecord,
  effectiveRatePerUnit: number
): number | null {
  const usage = computeWaterUsage(reading);
  if (usage === null) return null;
  if (!Number.isFinite(effectiveRatePerUnit) || effectiveRatePerUnit <= 0) return 0;
  return Math.round(usage * effectiveRatePerUnit * 100) / 100;
}

export interface FlatWaterGroup {
  unit: UnitRecord | null;
  unitId: string;
  flatNumber: string;
  residentLabel: string;
  readings: WaterReadingRecord[];
  completedCount: number;
  awaitingEndCount: number;
  totalUsage: number;
  usageSharePercent: number;
  waterCharge: number;
  unitLabel: WaterMeterUnit;
  hasMixedUnits: boolean;
}

export interface WaterMonthSummary {
  month: string;
  monthReadings: WaterReadingRecord[];
  flatGroups: FlatWaterGroup[];
  totalMetersRecorded: number;
  completedMetersCount: number;
  awaitingEndCount: number;
  flatsWithReadingsCount: number;
  totalFlatsCount: number;
  totalUsageCombined: number;
  primaryUnitLabel: WaterMeterUnit;
  usageByUnit: Array<{ unitLabel: WaterMeterUnit; total: number }>;
  avgUsagePerCompletedFlat: number;
  billingMode: WaterBillingMode;
  configuredRatePerUnit: number;
  monthWaterTankerExpense: number;
  effectiveRatePerUnit: number;
  totalWaterCharge: number;
}

export function computeWaterMonthSummary(
  dataset: LedgerDataset,
  month: string
): WaterMonthSummary {
  const allReadings = dataset.waterReadings ?? [];
  const monthReadings = allReadings
    .filter((w) => w.month === month)
    .sort(
      (a, b) =>
        a.flatNumber.localeCompare(b.flatNumber, undefined, { numeric: true }) ||
        a.meterName.localeCompare(b.meterName, undefined, { numeric: true })
    );

  const sortedUnits = [...dataset.units].sort((a, b) =>
    a.flatNumber.localeCompare(b.flatNumber, undefined, { numeric: true })
  );

  const readingsByUnitId = new Map<string, WaterReadingRecord[]>();
  for (const r of monthReadings) {
    const arr = readingsByUnitId.get(r.unitId) ?? [];
    arr.push(r);
    readingsByUnitId.set(r.unitId, arr);
  }

  let completedMetersCount = 0;
  let awaitingEndCount = 0;
  const usageMap = new Map<WaterMeterUnit, number>();
  const unitCounts = new Map<WaterMeterUnit, number>();

  for (const r of monthReadings) {
    unitCounts.set(r.unitLabel, (unitCounts.get(r.unitLabel) ?? 0) + 1);
    const usage = computeWaterUsage(r);
    if (usage !== null) {
      completedMetersCount += 1;
      usageMap.set(r.unitLabel, Math.round(((usageMap.get(r.unitLabel) ?? 0) + usage) * 100) / 100);
    } else {
      awaitingEndCount += 1;
    }
  }

  const usageByUnit: Array<{ unitLabel: WaterMeterUnit; total: number }> = Array.from(
    usageMap.entries()
  ).map(([unitLabel, total]) => ({ unitLabel, total }));

  const primaryUnitLabel: WaterMeterUnit =
    Array.from(unitCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Units';

  const totalUsageCombined =
    Math.round(usageByUnit.reduce((sum, u) => sum + u.total, 0) * 100) / 100;

  const monthWaterTankerExpense = dataset.expenses
    .filter((e) => e.month === month && e.category === 'Water Tanker')
    .reduce((sum, e) => sum + e.amount, 0);

  const billingMode: WaterBillingMode =
    dataset.settings.waterBillingMode === 'tanker_split' ? 'tanker_split' : 'rate';
  const configuredRatePerUnit =
    typeof dataset.settings.waterRatePerUnit === 'number' &&
    Number.isFinite(dataset.settings.waterRatePerUnit) &&
    dataset.settings.waterRatePerUnit >= 0
      ? dataset.settings.waterRatePerUnit
      : 0;

  const effectiveRatePerUnit =
    billingMode === 'tanker_split'
      ? totalUsageCombined > 0
        ? monthWaterTankerExpense / totalUsageCombined
        : 0
      : configuredRatePerUnit;

  const knownUnitIds = new Set<string>();
  const flatGroups: FlatWaterGroup[] = sortedUnits.map((unit) => {
    knownUnitIds.add(unit.id);
    const readings = readingsByUnitId.get(unit.id) ?? [];
    let completedCount = 0;
    let awaitingEndCountLocal = 0;
    let totalUsage = 0;
    const unitSet = new Set<WaterMeterUnit>();
    for (const r of readings) {
      unitSet.add(r.unitLabel);
      const usage = computeWaterUsage(r);
      if (usage !== null) {
        completedCount += 1;
        totalUsage += usage;
      } else {
        awaitingEndCountLocal += 1;
      }
    }
    const roundedUsage = Math.round(totalUsage * 100) / 100;
    const usageSharePercent =
      totalUsageCombined > 0 && roundedUsage > 0
        ? Math.round((roundedUsage / totalUsageCombined) * 1000) / 10
        : 0;
    const waterCharge =
      effectiveRatePerUnit > 0 && roundedUsage > 0
        ? Math.round(roundedUsage * effectiveRatePerUnit * 100) / 100
        : 0;
    const residentLabel =
      unit.occupancyType === 'tenant' && unit.tenantName
        ? `${unit.tenantName} (Tenant)`
        : unit.ownerName;

    return {
      unit,
      unitId: unit.id,
      flatNumber: unit.flatNumber,
      residentLabel,
      readings,
      completedCount,
      awaitingEndCount: awaitingEndCountLocal,
      totalUsage: roundedUsage,
      usageSharePercent,
      waterCharge,
      unitLabel: readings[0]?.unitLabel ?? 'Units',
      hasMixedUnits: unitSet.size > 1,
    };
  });

  // Preserve any readings whose flat was previously removed without deleting history
  for (const [unitId, readings] of readingsByUnitId.entries()) {
    if (knownUnitIds.has(unitId)) continue;
    let completedCount = 0;
    let awaitingEndCountLocal = 0;
    let totalUsage = 0;
    const unitSet = new Set<WaterMeterUnit>();
    for (const r of readings) {
      unitSet.add(r.unitLabel);
      const usage = computeWaterUsage(r);
      if (usage !== null) {
        completedCount += 1;
        totalUsage += usage;
      } else {
        awaitingEndCountLocal += 1;
      }
    }
    const roundedUsage = Math.round(totalUsage * 100) / 100;
    const usageSharePercent =
      totalUsageCombined > 0 && roundedUsage > 0
        ? Math.round((roundedUsage / totalUsageCombined) * 1000) / 10
        : 0;
    const waterCharge =
      effectiveRatePerUnit > 0 && roundedUsage > 0
        ? Math.round(roundedUsage * effectiveRatePerUnit * 100) / 100
        : 0;
    flatGroups.push({
      unit: null,
      unitId,
      flatNumber: readings[0]?.flatNumber || 'Unknown',
      residentLabel: 'Removed Flat',
      readings,
      completedCount,
      awaitingEndCount: awaitingEndCountLocal,
      totalUsage: roundedUsage,
      usageSharePercent,
      waterCharge,
      unitLabel: readings[0]?.unitLabel ?? 'Units',
      hasMixedUnits: unitSet.size > 1,
    });
  }

  const flatsWithReadingsCount = flatGroups.filter((g) => g.readings.length > 0).length;
  const flatsWithCompletedCount = flatGroups.filter((g) => g.completedCount > 0).length;
  const avgUsagePerCompletedFlat =
    flatsWithCompletedCount > 0
      ? Math.round((totalUsageCombined / flatsWithCompletedCount) * 100) / 100
      : 0;
  const totalWaterCharge =
    Math.round(flatGroups.reduce((sum, g) => sum + g.waterCharge, 0) * 100) / 100;

  return {
    month,
    monthReadings,
    flatGroups,
    totalMetersRecorded: monthReadings.length,
    completedMetersCount,
    awaitingEndCount,
    flatsWithReadingsCount,
    totalFlatsCount: sortedUnits.length,
    totalUsageCombined,
    primaryUnitLabel,
    usageByUnit,
    avgUsagePerCompletedFlat,
    billingMode,
    configuredRatePerUnit,
    monthWaterTankerExpense,
    effectiveRatePerUnit,
    totalWaterCharge,
  };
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
