/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  History,
  LogOut,
  Menu,
  Plus,
  Receipt,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { api, ApiError } from './lib/api';
import {
  formatMonthLabel,
  getAvailableMonths,
  getNextMonth,
  getPreviousMonth,
} from './lib/format';
import type {
  AuthStatusResponse,
  BuildingSettings,
  ExpenseRecord,
  LedgerDataset,
  PaymentRecord,
  SessionPayload,
  UnitRecord,
} from './types/ledger';
import { AuthGate } from './components/AuthGate';
import { MonthlySheetView } from './components/MonthlySheetView';
import { UnitsView } from './components/UnitsView';
import { UnitLedgerDrawer } from './components/UnitLedgerDrawer';
import { ExpensesView } from './components/ExpensesView';
import { PaymentHistoryView } from './components/PaymentHistoryView';
import { ExportReportsView } from './components/ExportReportsView';
import { SecurityView } from './components/SecurityView';
import { ExpenseModal } from './components/ExpenseModal';
import { ConfirmDialog } from './components/ConfirmDialog';

type NavTab = 'sheet' | 'units' | 'expenses' | 'payments' | 'reports' | 'security';

interface PendingDelete {
  kind: 'unit' | 'expense' | 'payment';
  id: string;
  title: string;
  description: string;
}

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);

  // Bearer token stays strictly in React memory — never localStorage/sessionStorage
  const [token, setToken] = useState<string | null>(null);
  const [session, setSession] = useState<SessionPayload | null>(null);

  const [dataset, setDataset] = useState<LedgerDataset | null>(null);
  const [loadingLedger, setLoadingLedger] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('sheet');
  const [selectedMonth, setSelectedMonth] = useState<string>('2026-11');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const showNotice = useCallback((kind: 'success' | 'error', text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const loadAuthStatus = useCallback(async () => {
    try {
      setBootError(null);
      const status = await api.getAuthStatus();
      setAuthStatus(status);
    } catch {
      setBootError('Unable to reach the apartment ledger server. Please retry.');
    }
  }, []);

  useEffect(() => {
    loadAuthStatus();
  }, [loadAuthStatus]);

  const loadLedger = useCallback(
    async (activeToken: string) => {
      setLoadingLedger(true);
      try {
        const data = await api.getLedger(activeToken);
        setDataset(data);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setToken(null);
          setSession(null);
          setDataset(null);
          loadAuthStatus();
        } else {
          showNotice('error', err instanceof Error ? err.message : 'Unable to load ledger data.');
        }
      } finally {
        setLoadingLedger(false);
      }
    },
    [loadAuthStatus, showNotice]
  );

  const handleAuthenticated = useCallback(
    (newToken: string, newSession: SessionPayload) => {
      setToken(newToken);
      setSession(newSession);
      setActiveTab('sheet');
      loadLedger(newToken);
    },
    [loadLedger]
  );

  function handleSignOut() {
    setToken(null);
    setSession(null);
    setDataset(null);
    setSelectedUnitId(null);
    loadAuthStatus();
  }

  // ---------- CRUD Handlers ----------

  async function handleSaveUnit(
    payload: Omit<UnitRecord, 'id' | 'updatedAt'>,
    editingId: string | null
  ) {
    if (!token) return;
    if (editingId) {
      await api.updateUnit(token, editingId, payload);
      showNotice('success', `Flat ${payload.flatNumber} updated.`);
    } else {
      await api.createUnit(token, payload);
      showNotice('success', `Flat ${payload.flatNumber} added to building directory.`);
    }
    await loadLedger(token);
  }

  async function handleSaveExpense(
    payload: Omit<ExpenseRecord, 'id' | 'updatedAt'>,
    editingId: string | null
  ) {
    if (!token) return;
    if (editingId) {
      await api.updateExpense(token, editingId, payload);
      showNotice('success', `Updated expense "${payload.title}".`);
    } else {
      await api.createExpense(token, payload);
      showNotice('success', `Recorded expense "${payload.title}".`);
    }
    setSelectedMonth(payload.month);
    await loadLedger(token);
  }

  async function handleCreatePayment(
    payload: Omit<PaymentRecord, 'id' | 'flatNumber' | 'updatedAt'>
  ) {
    if (!token) return;
    await api.createPayment(token, payload);
    showNotice('success', 'Payment entry recorded in unit ledger.');
    await loadLedger(token);
  }

  async function handleUpdatePayment(
    id: string,
    payload: Omit<PaymentRecord, 'id' | 'unitId' | 'flatNumber' | 'updatedAt'>
  ) {
    if (!token) return;
    await api.updatePayment(token, id, payload);
    showNotice('success', 'Payment entry updated.');
    await loadLedger(token);
  }

  async function handleConfirmDelete() {
    if (!token || !pendingDelete) return;
    setBusyAction('delete');
    try {
      if (pendingDelete.kind === 'unit') {
        await api.deleteUnit(token, pendingDelete.id, true);
        if (selectedUnitId === pendingDelete.id) setSelectedUnitId(null);
        showNotice('success', 'Flat and its unit ledger entries deleted.');
      } else if (pendingDelete.kind === 'expense') {
        await api.deleteExpense(token, pendingDelete.id);
        showNotice('success', 'Expense entry deleted.');
      } else if (pendingDelete.kind === 'payment') {
        await api.deletePayment(token, pendingDelete.id);
        showNotice('success', 'Payment log entry deleted.');
      }
      setPendingDelete(null);
      await loadLedger(token);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Unable to delete record.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleGenerateMonthDues(monthToGenerate: string) {
    if (!token) return;
    setBusyAction('generate-dues');
    try {
      const res = await api.generateMonthDues(token, monthToGenerate);
      if (res.createdCount === 0) {
        showNotice('success', `All flats already have dues created for ${formatMonthLabel(monthToGenerate)}.`);
      } else {
        showNotice(
          'success',
          `Generated recurring monthly dues for ${res.createdCount} flats (${formatMonthLabel(monthToGenerate)}).`
        );
      }
      await loadLedger(token);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Unable to generate dues.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCopyRecurringExpenses(sourceMonth: string) {
    if (!token) return;
    setBusyAction('copy-recurring');
    try {
      const res = await api.copyRecurringExpenses(token, sourceMonth, selectedMonth);
      if (res.createdCount === 0) {
        showNotice('success', 'No new recurring expenses needed copying for this month.');
      } else {
        showNotice(
          'success',
          `Copied ${res.createdCount} recurring expenses into ${formatMonthLabel(selectedMonth)}.`
        );
      }
      await loadLedger(token);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Unable to copy recurring expenses.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveSettings(nextSettings: BuildingSettings) {
    if (!token) return;
    await api.updateSettings(token, nextSettings);
    setSession((prev) =>
      prev ? { ...prev, buildingName: nextSettings.buildingName } : prev
    );
    await loadLedger(token);
  }

  async function handleUpdatePasswords(payload: {
    memberPassword?: string;
    adminPassword?: string;
  }) {
    if (!token) return;
    const res = await api.updatePasswords(token, payload);
    if (res.token && res.session) {
      setToken(res.token);
      setSession(res.session);
      await loadLedger(res.token);
    } else {
      await loadLedger(token);
    }
  }

  async function handleDownloadCsv(monthToExport: string) {
    if (!token) return;
    setBusyAction('csv');
    try {
      await api.downloadMonthlyCsv(token, monthToExport);
      showNotice('success', `Downloaded statement CSV for ${formatMonthLabel(monthToExport)}.`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'CSV export failed.');
    } finally {
      setBusyAction(null);
    }
  }

  // ---------- Render Boot / Auth States ----------

  if (bootError) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-lg p-6 max-w-md w-full text-center">
          <h1 className="text-lg font-bold text-slate-900">Connection Error</h1>
          <p className="mt-2 text-sm text-slate-600">{bootError}</p>
          <button
            type="button"
            onClick={loadAuthStatus}
            className="mt-5 px-4 py-2 text-sm font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] cursor-pointer"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!authStatus) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="text-sm text-slate-500">Loading encrypted apartment ledger...</div>
      </div>
    );
  }

  if (!token || !session) {
    return <AuthGate status={authStatus} onAuthenticated={handleAuthenticated} />;
  }

  const isAdmin = session.role === 'admin';
  const selectedUnit = dataset?.units.find((u) => u.id === selectedUnitId) ?? null;
  const availableMonths = dataset ? getAvailableMonths(dataset) : ['2026-11'];

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    adminOnly?: boolean;
  }> = [
    { id: 'sheet', label: 'Monthly Sheet', icon: Building2 },
    { id: 'units', label: 'Units & Residents', icon: Users },
    { id: 'expenses', label: 'Expenses & Utilities', icon: Receipt },
    { id: 'payments', label: 'Payment History', icon: History },
    { id: 'reports', label: 'Export Reports', icon: FileSpreadsheet },
    { id: 'security', label: 'Access & Security', icon: Shield, adminOnly: true },
  ];

  const activeNavLabel = navItems.find((item) => item.id === activeTab)?.label || 'Monthly Sheet';

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:flex-col w-64 bg-white border-r border-slate-200 shrink-0">
        <div className="px-6 py-5 border-b border-slate-200">
          <div className="text-base font-bold tracking-tight text-[#1B365D] whitespace-nowrap">
            NivasLedger
          </div>
          <div className="mt-1 text-xs text-slate-500 truncate">
            {dataset?.settings.buildingName || session.buildingName}
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {navItems
            .filter((item) => !item.adminOnly || isAdmin)
            .map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#1B365D] text-white'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
        </nav>

        <div className="px-4 py-4 border-t border-slate-200 space-y-3">
          <div className="px-2">
            <div className="text-xs font-semibold text-slate-800">
              {isAdmin ? 'Apartment Admin' : 'Apartment Member'}
            </div>
            <div className="text-xs text-slate-500">
              {isAdmin ? 'Full read & edit access' : 'Shared password · View & export'}
            </div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/50 lg:hidden flex"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="w-64 bg-white h-full flex flex-col border-r border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="text-base font-bold text-[#1B365D]">NivasLedger</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-500"
                aria-label="Close navigation menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {navItems
                .filter((item) => !item.adminOnly || isAdmin)
                .map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md ${
                        active ? 'bg-[#1B365D] text-white' : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
            </nav>
            <div className="p-4 border-t border-slate-200">
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on Left, Month Selector + Primary Action on Right */}
        <header className="no-print bg-white border-b border-slate-200 px-4 sm:px-8 py-3.5 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-md"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 hidden sm:inline truncate">
                {dataset?.settings.buildingName || session.buildingName}
              </span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-slate-900 whitespace-nowrap truncate">
                {activeNavLabel}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Compact Month Stepper */}
            <div className="inline-flex items-center border border-slate-300 rounded-md bg-white overflow-hidden">
              <button
                type="button"
                onClick={() => setSelectedMonth((m) => getPreviousMonth(m))}
                className="p-2 text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                aria-label="Previous month"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <label className="relative flex items-center gap-1.5 px-2.5 text-xs font-medium text-slate-900 cursor-pointer">
                <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0 hidden sm:block" />
                <select
                  aria-label="Select statement month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="bg-transparent text-xs font-medium text-slate-900 focus:outline-none cursor-pointer pr-1"
                >
                  {Array.from(new Set([selectedMonth, ...availableMonths]))
                    .sort((a, b) => b.localeCompare(a))
                    .map((m) => (
                      <option key={m} value={m}>
                        {formatMonthLabel(m)}
                      </option>
                    ))}
                </select>
              </label>
              <button
                type="button"
                onClick={() => setSelectedMonth((m) => getNextMonth(m))}
                className="p-2 text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                aria-label="Next month"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setEditingExpense(null);
                  setExpenseModalOpen(true);
                }}
                className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>Add Expense</span>
              </button>
            )}
          </div>
        </header>

        {/* Feedback Toast Banner */}
        {notice && (
          <div className="no-print px-4 sm:px-8 pt-4">
            <div
              role="status"
              className={`max-w-6xl mx-auto px-4 py-2.5 rounded-md border text-sm flex items-center justify-between ${
                notice.kind === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              <span>{notice.text}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="text-xs font-medium opacity-70 hover:opacity-100 cursor-pointer ml-4"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Viewport Content */}
        <main className="flex-1 px-4 sm:px-8 py-6">
          <div className="max-w-6xl mx-auto">
            {loadingLedger && !dataset ? (
              <div className="space-y-4">
                <div className="h-24 bg-slate-200/70 rounded-lg animate-pulse" />
                <div className="h-96 bg-slate-200/70 rounded-lg animate-pulse" />
              </div>
            ) : dataset ? (
              <>
                {activeTab === 'sheet' && (
                  <MonthlySheetView
                    dataset={dataset}
                    month={selectedMonth}
                    role={session.role}
                    onSelectUnit={(unit) => setSelectedUnitId(unit.id)}
                    onAddExpense={() => {
                      setEditingExpense(null);
                      setExpenseModalOpen(true);
                    }}
                    onEditExpense={(exp) => {
                      setEditingExpense(exp);
                      setExpenseModalOpen(true);
                    }}
                    onDeleteExpense={(exp) =>
                      setPendingDelete({
                        kind: 'expense',
                        id: exp.id,
                        title: `Delete "${exp.title}"?`,
                        description:
                          'This expense will be removed from the monthly maintenance sheet and the closing corpus balance will recalculate automatically.',
                      })
                    }
                    onGenerateMonthDues={() => handleGenerateMonthDues(selectedMonth)}
                    onCopyRecurringExpenses={handleCopyRecurringExpenses}
                    onDownloadCsv={() => handleDownloadCsv(selectedMonth)}
                    busyAction={busyAction}
                  />
                )}

                {activeTab === 'units' && (
                  <UnitsView
                    dataset={dataset}
                    selectedMonth={selectedMonth}
                    role={session.role}
                    onOpenLedger={(unit) => setSelectedUnitId(unit.id)}
                    onSaveUnit={handleSaveUnit}
                    onDeleteUnit={(unit) =>
                      setPendingDelete({
                        kind: 'unit',
                        id: unit.id,
                        title: `Delete Flat ${unit.flatNumber}?`,
                        description: `This removes Flat ${unit.flatNumber} (${unit.ownerName}) and all of its associated payment history logs from the encrypted vault.`,
                      })
                    }
                  />
                )}

                {activeTab === 'expenses' && (
                  <ExpensesView
                    dataset={dataset}
                    month={selectedMonth}
                    role={session.role}
                    onAddExpense={() => {
                      setEditingExpense(null);
                      setExpenseModalOpen(true);
                    }}
                    onEditExpense={(exp) => {
                      setEditingExpense(exp);
                      setExpenseModalOpen(true);
                    }}
                    onDeleteExpense={(exp) =>
                      setPendingDelete({
                        kind: 'expense',
                        id: exp.id,
                        title: `Delete "${exp.title}"?`,
                        description:
                          'Removing this utility or maintenance expense will update the monthly total and closing corpus balance.',
                      })
                    }
                    onCopyRecurring={handleCopyRecurringExpenses}
                    busyAction={busyAction}
                  />
                )}

                {activeTab === 'payments' && (
                  <PaymentHistoryView
                    dataset={dataset}
                    selectedMonth={selectedMonth}
                    role={session.role}
                    onCreatePayment={handleCreatePayment}
                    onUpdatePayment={handleUpdatePayment}
                    onDeletePayment={(p) =>
                      setPendingDelete({
                        kind: 'payment',
                        id: p.id,
                        title: `Delete Payment for Flat ${p.flatNumber}?`,
                        description: `Remove the ${formatMonthLabel(p.month)} payment log entry (${p.payerName}) from this unit's ledger.`,
                      })
                    }
                    onGenerateMonthDues={handleGenerateMonthDues}
                    busyAction={busyAction}
                  />
                )}

                {activeTab === 'reports' && (
                  <ExportReportsView
                    dataset={dataset}
                    selectedMonth={selectedMonth}
                    onSelectMonth={setSelectedMonth}
                    onDownloadMonthlyCsv={handleDownloadCsv}
                    onPrintMonthlySheet={() => {
                      setActiveTab('sheet');
                      window.setTimeout(() => window.print(), 150);
                    }}
                    busyAction={busyAction}
                  />
                )}

                {activeTab === 'security' && isAdmin && (
                  <SecurityView
                    settings={dataset.settings}
                    security={dataset.security}
                    onSaveSettings={handleSaveSettings}
                    onUpdatePasswords={handleUpdatePasswords}
                  />
                )}
              </>
            ) : null}
          </div>
        </main>
      </div>

      {/* Individual Unit Ledger Slide-Over Drawer */}
      {dataset && (
        <UnitLedgerDrawer
          unit={selectedUnit}
          payments={dataset.payments}
          defaultMonth={selectedMonth}
          role={session.role}
          onClose={() => setSelectedUnitId(null)}
          onCreatePayment={handleCreatePayment}
          onUpdatePayment={handleUpdatePayment}
          onDeletePayment={async (p) => {
            setPendingDelete({
              kind: 'payment',
              id: p.id,
              title: `Delete Payment for Flat ${p.flatNumber}?`,
              description: `Remove the ${formatMonthLabel(p.month)} payment log entry from Flat ${p.flatNumber}'s ledger.`,
            });
          }}
        />
      )}

      {/* Expense Add/Edit Modal */}
      <ExpenseModal
        open={expenseModalOpen}
        defaultMonth={selectedMonth}
        editingExpense={editingExpense}
        onClose={() => {
          setExpenseModalOpen(false);
          setEditingExpense(null);
        }}
        onSave={handleSaveExpense}
      />

      {/* Safe In-App Delete Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title={pendingDelete?.title || ''}
        description={pendingDelete?.description || ''}
        busy={busyAction === 'delete'}
        onCancel={() => setPendingDelete(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
