/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Building2,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Droplets,
  FileSpreadsheet,
  History,
  LogOut,
  Menu,
  Plus,
  Receipt,
  Shield,
  Users,
  Waves,
  X,
} from 'lucide-react';
import { api, ApiError } from './lib/api';
import { exportMonthlyStatementPdf } from './lib/pdfExport';
import { auth, signInWithGoogle, signOutGoogle } from './lib/firebase';
import {
  createCloudApartment,
  listCloudApartments,
  migrateLocalRecordsToCloud,
  syncCloudApartmentLedger,
  syncCloudApartmentPasswords,
} from './lib/cloudVault';
import {
  formatMonthLabel,
  formatRs,
  getAvailableMonths,
  getNextMonth,
  getPreviousMonth,
  type FlatMonthSummary,
} from './lib/format';
import type {
  ApartmentSummary,
  AuthStatusResponse,
  BuildingSettings,
  CorpusTransactionRecord,
  CorpusTransactionType,
  EncryptedApartmentEnvelope,
  ExpenseRecord,
  LedgerDataset,
  PaymentRecord,
  SessionPayload,
  UnitRecord,
  WaterReadingRecord,
} from './types/ledger';
import { AuthGate, type ShareableMemberInvite } from './components/AuthGate';
import { MonthlySheetView } from './components/MonthlySheetView';
import { UnitsView } from './components/UnitsView';
import { UnitLedgerDrawer } from './components/UnitLedgerDrawer';
import { ExpensesView } from './components/ExpensesView';
import { WaterMeterView } from './components/WaterMeterView';
import { PaymentHistoryView } from './components/PaymentHistoryView';
import { ExportReportsView } from './components/ExportReportsView';
import { SecurityView } from './components/SecurityView';
import { ExpenseModal } from './components/ExpenseModal';
import { CorpusModal } from './components/CorpusModal';
import { WaterReadingModal } from './components/WaterReadingModal';
import { UnitModal } from './components/UnitModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import { AmbientBackdrop } from './components/AmbientBackdrop';

type NavTab = 'sheet' | 'units' | 'expenses' | 'water' | 'payments' | 'reports' | 'security';

interface PendingDelete {
  kind: 'unit' | 'expense' | 'payment' | 'corpus' | 'water';
  id: string;
  title: string;
  description: string;
}

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);

  // Firebase Auth + Cloud Firestore encrypted apartment directory
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [firebaseReady, setFirebaseReady] = useState(false);
  const [cloudApartments, setCloudApartments] = useState<ApartmentSummary[]>([]);
  const [cloudSyncBusy, setCloudSyncBusy] = useState(false);
  const [cloudNotice, setCloudNotice] = useState<string | null>(null);

  // Bearer token stays strictly in React memory — never localStorage/sessionStorage
  const [token, setToken] = useState<string | null>(null);
  const [session, setSession] = useState<SessionPayload | null>(null);
  const [lastApartmentId, setLastApartmentId] = useState<string | null>(null);

  const [dataset, setDataset] = useState<LedgerDataset | null>(null);
  const [loadingLedger, setLoadingLedger] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('sheet');
  const [selectedMonth, setSelectedMonth] = useState<string>('2026-11');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [ambientMotion, setAmbientMotion] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('nivasledger_ambient_motion');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  const toggleAmbientMotion = useCallback(() => {
    setAmbientMotion((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('nivasledger_ambient_motion', String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [unitModalOpen, setUnitModalOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<UnitRecord | null>(null);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(null);
  const [corpusModalOpen, setCorpusModalOpen] = useState(false);
  const [corpusModalType, setCorpusModalType] = useState<CorpusTransactionType>('addition');
  const [editingCorpus, setEditingCorpus] = useState<CorpusTransactionRecord | null>(null);
  const [waterModalOpen, setWaterModalOpen] = useState(false);
  const [editingWaterReading, setEditingWaterReading] = useState<WaterReadingRecord | null>(null);
  const [waterModalDefaultUnitId, setWaterModalDefaultUnitId] = useState<string | null>(null);
  const [waterModalFocusEnd, setWaterModalFocusEnd] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [memberInvite, setMemberInvite] = useState<ShareableMemberInvite | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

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

  const refreshCloudDirectory = useCallback(async (user: User) => {
    setCloudSyncBusy(true);
    try {
      const list = await listCloudApartments(user);
      setCloudApartments(list);
      setCloudNotice(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sync with cloud storage.';
      setCloudNotice(msg.startsWith('{') ? 'Cloud sync permission check failed. Please sign in again.' : msg);
    } finally {
      setCloudSyncBusy(false);
    }
  }, []);

  useEffect(() => {
    loadAuthStatus();
  }, [loadAuthStatus]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setFirebaseReady(true);
      if (user) {
        void refreshCloudDirectory(user);
      } else {
        setCloudApartments([]);
        setCloudNotice(null);
      }
    });
    return unsubscribe;
  }, [refreshCloudDirectory]);

  // If the signed-in Apartment Admin is also connected to Google, automatically back up
  // their authenticated apartment's encrypted envelope into Cloud Firestore if not synced yet.
  useEffect(() => {
    if (!firebaseUser || !token || session?.role !== 'admin') return;
    let cancelled = false;
    (async () => {
      try {
        const { record } = await api.getCurrentVaultRecord(token);
        if (cancelled || !record) return;
        const migrated = await migrateLocalRecordsToCloud(firebaseUser, [record]);
        if (!cancelled && migrated > 0) {
          const list = await listCloudApartments(firebaseUser);
          if (!cancelled) {
            setCloudApartments(list);
          }
        }
      } catch {
        // Non-fatal if already backed up or cloud permission belongs to another account
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [firebaseUser, token, session?.apartmentId, session?.role]);

  const syncEncryptedRecordToCloud = useCallback(
    async (
      record: EncryptedApartmentEnvelope | null | undefined,
      mode: 'create' | 'ledger' | 'settings' | 'passwords'
    ) => {
      if (!record || !firebaseUser) return;
      try {
        if (mode === 'create') {
          await createCloudApartment(firebaseUser, record);
          const list = await listCloudApartments(firebaseUser);
          setCloudApartments(list);
        } else if (mode === 'settings') {
          await syncCloudApartmentLedger(record, true);
          const list = await listCloudApartments(firebaseUser);
          setCloudApartments(list);
        } else if (mode === 'passwords') {
          await syncCloudApartmentPasswords(record);
        } else {
          await syncCloudApartmentLedger(record, false);
        }
      } catch {
        // Local encrypted server vault is already saved; show non-blocking notice
        showNotice(
          'error',
          'Saved locally, but cloud sync could not update this apartment (verify you are signed into the owner Google account).'
        );
      }
    },
    [firebaseUser, showNotice]
  );

  const mergedAuthStatus = useMemo<AuthStatusResponse | null>(() => {
    if (!authStatus) return null;
    const byCode = new Map<string, ApartmentSummary>();
    for (const apt of authStatus.apartments) {
      byCode.set(apt.code.toUpperCase(), apt);
    }
    for (const apt of cloudApartments) {
      byCode.set(apt.code.toUpperCase(), apt);
    }
    const merged = Array.from(byCode.values()).sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || '')
    );
    return {
      ...authStatus,
      initialized: merged.length > 0,
      apartments: merged,
    };
  }, [authStatus, cloudApartments]);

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
    (
      newToken: string,
      newSession: SessionPayload,
      invite?: ShareableMemberInvite,
      createdRecord?: EncryptedApartmentEnvelope | null
    ) => {
      setToken(newToken);
      setSession(newSession);
      setLastApartmentId(newSession.apartmentId);
      setMemberInvite(invite ?? null);
      setCopiedInvite(false);
      setActiveTab('sheet');
      loadLedger(newToken);
      loadAuthStatus();
      if (createdRecord) {
        void syncEncryptedRecordToCloud(createdRecord, 'create');
      }
    },
    [loadAuthStatus, loadLedger, syncEncryptedRecordToCloud]
  );

  function handleSignOut() {
    const activeToken = token;
    if (activeToken) {
      void api.logout(activeToken).catch(() => {
        // Ignore network errors on logout; client state is cleared immediately
      });
    }
    setToken(null);
    setSession(null);
    setDataset(null);
    setSelectedUnitId(null);
    setMemberInvite(null);
    loadAuthStatus();
    if (firebaseUser) {
      void refreshCloudDirectory(firebaseUser);
    }
  }

  async function handleCopyMemberInvite() {
    if (!memberInvite) return;
    const text = [
      `Apartment: ${memberInvite.buildingName}`,
      `Apartment Code: ${memberInvite.apartmentCode}`,
      `Member Login Password: ${memberInvite.memberPassword}`,
      'Select this apartment under "Member View" and enter the password above to access the financial statements.',
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 3000);
    } catch {
      setCopiedInvite(false);
    }
  }

  // ---------- CRUD Handlers ----------

  async function handleSaveUnit(
    payload: Omit<UnitRecord, 'id' | 'updatedAt'>,
    editingId: string | null
  ) {
    if (!token) return;
    if (editingId) {
      const res = await api.updateUnit(token, editingId, payload);
      await syncEncryptedRecordToCloud(res.encryptedRecord, 'ledger');
      showNotice('success', `Flat ${payload.flatNumber} updated.`);
    } else {
      const res = await api.createUnit(token, payload);
      await syncEncryptedRecordToCloud(res.encryptedRecord, 'ledger');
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
      const res = await api.updateExpense(token, editingId, payload);
      await syncEncryptedRecordToCloud(res.encryptedRecord, 'ledger');
      showNotice('success', `Updated expense "${payload.title}".`);
    } else {
      const res = await api.createExpense(token, payload);
      await syncEncryptedRecordToCloud(res.encryptedRecord, 'ledger');
      showNotice('success', `Recorded expense "${payload.title}".`);
    }
    setSelectedMonth(payload.month);
    await loadLedger(token);
  }

  async function handleSaveCorpus(
    payload: Omit<CorpusTransactionRecord, 'id' | 'updatedAt'>,
    editingId: string | null
  ) {
    if (!token) return;
    if (editingId) {
      const res = await api.updateCorpusTransaction(token, editingId, payload);
      await syncEncryptedRecordToCloud(res.encryptedRecord, 'ledger');
      showNotice('success', `Updated corpus entry "${payload.title}".`);
    } else {
      const res = await api.createCorpusTransaction(token, payload);
      await syncEncryptedRecordToCloud(res.encryptedRecord, 'ledger');
      showNotice(
        'success',
        payload.type === 'addition'
          ? `Added ${formatRs(payload.amount)} to corpus fund.`
          : `Recorded corpus expense "${payload.title}".`
      );
    }
    setSelectedMonth(payload.month);
    await loadLedger(token);
  }

  async function handleSaveWaterReading(
    payload: Omit<WaterReadingRecord, 'id' | 'flatNumber' | 'updatedAt'>,
    editingId: string | null
  ) {
    if (!token) return;
    if (editingId) {
      const res = await api.updateWaterReading(token, editingId, payload);
      await syncEncryptedRecordToCloud(res.encryptedRecord, 'ledger');
      showNotice(
        'success',
        payload.endReading !== null
          ? `Updated water meter reading (${payload.meterName}) with end-of-month count.`
          : `Updated water meter reading (${payload.meterName}).`
      );
    } else {
      const res = await api.createWaterReading(token, payload);
      await syncEncryptedRecordToCloud(res.encryptedRecord, 'ledger');
      showNotice(
        'success',
        payload.endReading !== null
          ? `Recorded water meter usage for ${payload.meterName}.`
          : `Recorded start-of-month water reading for ${payload.meterName}.`
      );
    }
    setSelectedMonth(payload.month);
    await loadLedger(token);
  }

  async function handleCarryForwardWaterReadings(sourceMonth: string) {
    if (!token) return;
    setBusyAction('carry-water');
    try {
      const res = await api.carryForwardWaterReadings(token, sourceMonth, selectedMonth);
      if (res.createdCount === 0) {
        showNotice(
          'success',
          `All completed meters from ${formatMonthLabel(sourceMonth)} already have start readings in ${formatMonthLabel(selectedMonth)}.`
        );
      } else {
        await syncEncryptedRecordToCloud(res.encryptedRecord, 'ledger');
        showNotice(
          'success',
          `Carried forward ${res.createdCount} closing meter ${res.createdCount === 1 ? 'reading' : 'readings'} as ${formatMonthLabel(selectedMonth)} start readings.`
        );
      }
      await loadLedger(token);
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'Unable to carry forward water meter readings.'
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCreatePayment(
    payload: Omit<PaymentRecord, 'id' | 'flatNumber' | 'updatedAt'>
  ) {
    if (!token) return;
    const res = await api.createPayment(token, payload);
    await syncEncryptedRecordToCloud(res.encryptedRecord, 'ledger');
    showNotice('success', 'Payment entry recorded in unit ledger.');
    await loadLedger(token);
  }

  async function handleUpdatePayment(
    id: string,
    payload: Omit<PaymentRecord, 'id' | 'unitId' | 'flatNumber' | 'updatedAt'>
  ) {
    if (!token) return;
    const res = await api.updatePayment(token, id, payload);
    await syncEncryptedRecordToCloud(res.encryptedRecord, 'ledger');
    showNotice('success', 'Payment entry updated.');
    await loadLedger(token);
  }

  async function handleToggleFlatPaid(row: FlatMonthSummary) {
    if (!token) return;
    const actionKey = `toggle-paid-${row.unit.id}`;
    setBusyAction(actionKey);
    try {
      const targetDue = row.dueAmount > 0 ? row.dueAmount : row.unit.monthlyMaintenance;
      const isCurrentlyPaid = row.status === 'paid';
      const todayIso = new Date().toISOString().slice(0, 10);
      const paidDate = todayIso.startsWith(selectedMonth) ? todayIso : `${selectedMonth}-05`;
      const isTenant = row.unit.occupancyType === 'tenant' && Boolean(row.unit.tenantName);
      const defaultPayer = isTenant ? row.unit.tenantName : row.unit.ownerName;
      const receiptNo = `RCP-${selectedMonth.replace('-', '').slice(2)}-${row.unit.flatNumber}`;
      let latestRecord: EncryptedApartmentEnvelope | null = null;

      if (isCurrentlyPaid) {
        if (row.payments.length > 0) {
          const primary = row.payments[0];
          const res = await api.updatePayment(token, primary.id, {
            month: selectedMonth,
            dueAmount: targetDue,
            paidAmount: 0,
            status: 'pending',
            paidDate: '',
            paymentMode: primary.paymentMode,
            paidByRole: primary.paidByRole,
            payerName: primary.payerName || defaultPayer,
            receiptNo: '',
            notes: primary.notes || 'Monthly maintenance pending',
          });
          latestRecord = res.encryptedRecord;
          for (const extra of row.payments.slice(1)) {
            const delRes = await api.deletePayment(token, extra.id);
            latestRecord = delRes.encryptedRecord;
          }
        }
        await syncEncryptedRecordToCloud(latestRecord, 'ledger');
        showNotice('success', `Flat ${row.unit.flatNumber} marked as Pending.`);
      } else {
        if (row.payments.length > 0) {
          const primary = row.payments[0];
          const res = await api.updatePayment(token, primary.id, {
            month: selectedMonth,
            dueAmount: targetDue,
            paidAmount: targetDue,
            status: 'paid',
            paidDate: primary.paidDate || paidDate,
            paymentMode: primary.paymentMode || 'UPI',
            paidByRole: primary.paidByRole,
            payerName: primary.payerName || defaultPayer,
            receiptNo: primary.receiptNo || receiptNo,
            notes: primary.notes || 'Monthly maintenance payment',
          });
          latestRecord = res.encryptedRecord;
          for (const extra of row.payments.slice(1)) {
            const delRes = await api.deletePayment(token, extra.id);
            latestRecord = delRes.encryptedRecord;
          }
        } else {
          const res = await api.createPayment(token, {
            unitId: row.unit.id,
            month: selectedMonth,
            dueAmount: targetDue,
            paidAmount: targetDue,
            status: 'paid',
            paidDate,
            paymentMode: 'UPI',
            paidByRole: isTenant ? 'tenant' : 'owner',
            payerName: defaultPayer,
            receiptNo,
            notes: 'Monthly maintenance payment',
          });
          latestRecord = res.encryptedRecord;
        }
        await syncEncryptedRecordToCloud(latestRecord, 'ledger');
        showNotice(
          'success',
          `Flat ${row.unit.flatNumber} marked as Paid (${formatRs(targetDue)}).`
        );
      }

      await loadLedger(token);
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'Unable to update flat payment status.'
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConfirmDelete() {
    if (!token || !pendingDelete) return;
    setBusyAction('delete');
    try {
      let latestRecord: EncryptedApartmentEnvelope | null = null;
      if (pendingDelete.kind === 'unit') {
        const res = await api.deleteUnit(token, pendingDelete.id, true);
        latestRecord = res.encryptedRecord;
        if (selectedUnitId === pendingDelete.id) setSelectedUnitId(null);
        showNotice('success', 'Flat and its unit ledger entries deleted.');
      } else if (pendingDelete.kind === 'expense') {
        const res = await api.deleteExpense(token, pendingDelete.id);
        latestRecord = res.encryptedRecord;
        showNotice('success', 'Expense entry deleted.');
      } else if (pendingDelete.kind === 'payment') {
        const res = await api.deletePayment(token, pendingDelete.id);
        latestRecord = res.encryptedRecord;
        showNotice('success', 'Payment log entry deleted.');
      } else if (pendingDelete.kind === 'corpus') {
        const res = await api.deleteCorpusTransaction(token, pendingDelete.id);
        latestRecord = res.encryptedRecord;
        showNotice('success', 'Corpus fund entry deleted.');
      } else if (pendingDelete.kind === 'water') {
        const res = await api.deleteWaterReading(token, pendingDelete.id);
        latestRecord = res.encryptedRecord;
        showNotice('success', 'Water meter reading deleted.');
      }
      await syncEncryptedRecordToCloud(latestRecord, 'ledger');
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
        await syncEncryptedRecordToCloud(res.encryptedRecord, 'ledger');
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
        await syncEncryptedRecordToCloud(res.encryptedRecord, 'ledger');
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
    const res = await api.updateSettings(token, nextSettings);
    await syncEncryptedRecordToCloud(res.encryptedRecord, 'settings');
    setSession((prev) =>
      prev ? { ...prev, buildingName: nextSettings.buildingName } : prev
    );
    await loadLedger(token);
    loadAuthStatus();
  }

  async function handleUpdatePasswords(payload: {
    memberPassword?: string;
    adminPassword?: string;
    currentAdminPassword?: string;
  }) {
    if (!token) return;
    const res = await api.updatePasswords(token, payload);
    await syncEncryptedRecordToCloud(res.encryptedRecord, 'passwords');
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

  function handleDownloadMonthlyPdf(monthToExport: string) {
    if (!dataset) return;
    try {
      exportMonthlyStatementPdf(dataset, monthToExport);
      showNotice('success', `Downloaded PDF maintenance sheet for ${formatMonthLabel(monthToExport)}.`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'PDF export failed.');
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

  if (!mergedAuthStatus) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="text-sm text-slate-500">Loading encrypted apartment ledger...</div>
      </div>
    );
  }

  if (!token || !session) {
    return (
      <AuthGate
        status={mergedAuthStatus}
        initialApartmentId={lastApartmentId}
        firebaseUser={firebaseUser}
        firebaseReady={firebaseReady}
        cloudSyncBusy={cloudSyncBusy}
        cloudNotice={cloudNotice}
        onGoogleSignIn={async () => {
          await signInWithGoogle();
        }}
        onGoogleSignOut={async () => {
          await signOutGoogle();
        }}
        onAuthenticated={handleAuthenticated}
      />
    );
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
    { id: 'water', label: 'Water Meters', icon: Droplets },
    { id: 'payments', label: 'Payment History', icon: History },
    { id: 'reports', label: 'Export Reports', icon: FileSpreadsheet },
    { id: 'security', label: 'Access & Security', icon: Shield, adminOnly: true },
  ];

  const activeNavLabel = navItems.find((item) => item.id === activeTab)?.label || 'Monthly Sheet';
  const canvasTintClass =
    activeTab === 'water'
      ? 'bg-gradient-to-br from-sky-50 via-[#F4FAFF] to-cyan-50/70'
      : activeTab === 'expenses'
        ? 'bg-gradient-to-br from-slate-50 via-[#F8FAFC] to-amber-50/40'
        : activeTab === 'payments'
          ? 'bg-gradient-to-br from-slate-50 via-[#F8FAFC] to-emerald-50/40'
          : 'bg-gradient-to-br from-slate-50 via-[#F8FAFC] to-blue-50/40';

  return (
    <div className={`min-h-screen relative flex transition-colors duration-500 ${canvasTintClass}`}>
      {/* Contextual Animated Background (e.g., falling water drops in Water Meters) */}
      <AmbientBackdrop scene={activeTab} enabled={ambientMotion} />

      {/* Desktop Sidebar */}
      <aside className="no-print relative z-20 hidden lg:flex lg:flex-col w-64 bg-white/82 backdrop-blur-md border-r border-slate-200/85 shrink-0">
        <div className="px-6 py-5 border-b border-slate-200/80">
          <div className="text-base font-bold tracking-tight text-[#1B365D] whitespace-nowrap">
            NivasLedger
          </div>
          <div className="mt-1 text-xs text-slate-600 truncate">
            {dataset?.settings.buildingName || session.buildingName}
          </div>
          <div className="mt-0.5 text-xs font-mono text-slate-400">
            Code: {dataset?.apartmentCode || session.apartmentCode}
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
                  className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-all duration-200 cursor-pointer whitespace-nowrap ${
                    active
                      ? item.id === 'water'
                        ? 'bg-sky-700 text-white shadow-xs'
                        : 'bg-[#1B365D] text-white shadow-xs'
                      : 'text-slate-700 hover:bg-slate-900/5 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
        </nav>

        <div className="px-4 py-4 border-t border-slate-200/80 space-y-2.5">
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
            onClick={toggleAmbientMotion}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-900/5 rounded-md transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Waves className="w-3.5 h-3.5 shrink-0 text-sky-700" />
              <span>Background Motion</span>
            </span>
            <span className="font-mono text-[11px] text-slate-500">
              {ambientMotion ? 'On' : 'Off'}
            </span>
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-900/5 rounded-md transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Switch Apartment / Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs lg:hidden flex"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="w-64 bg-white/95 backdrop-blur-md h-full flex flex-col border-r border-slate-200"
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
      <div className="flex-1 min-w-0 flex flex-col relative z-10">
        {/* Top Bar Contract: Breadcrumb on Left, Month Selector + Primary Action on Right */}
        <header className="no-print bg-white/82 backdrop-blur-md border-b border-slate-200/85 px-4 sm:px-8 py-3.5 flex items-center justify-between gap-4 sticky top-0 z-30">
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

            {isAdmin &&
              (activeTab === 'water' && dataset && dataset.units.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditingWaterReading(null);
                    setWaterModalDefaultUnitId(null);
                    setWaterModalFocusEnd(false);
                    setWaterModalOpen(true);
                  }}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-[#1B365D] text-white hover:bg-[#142A4A] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>Add Meter Reading</span>
                </button>
              ) : (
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
              ))}
          </div>
        </header>

        {/* One-time Shareable Member Invite Banner right after registering apartment */}
        {memberInvite && (
          <div className="no-print px-4 sm:px-8 pt-4">
            <div className="max-w-6xl mx-auto px-4 py-3 rounded-md border border-[#CA8A04] bg-[#FEFCE8] flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-800">
                <span className="font-bold text-[#1B365D]">Share Member Login:</span>{' '}
                <span>
                  Apartment <strong>{memberInvite.buildingName}</strong> · Code{' '}
                  <strong className="font-mono">{memberInvite.apartmentCode}</strong> · Given
                  Password <strong className="font-mono">{memberInvite.memberPassword}</strong>
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyMemberInvite}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded bg-[#1B365D] text-white hover:bg-[#142A4A] cursor-pointer whitespace-nowrap"
                >
                  {copiedInvite ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedInvite ? 'Copied' : 'Copy Details'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMemberInvite(null)}
                  className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        )}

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
                    onToggleFlatPaid={handleToggleFlatPaid}
                    onAddUnit={() => {
                      setEditingUnit(null);
                      setUnitModalOpen(true);
                    }}
                    onEditUnit={(unit) => {
                      setEditingUnit(unit);
                      setUnitModalOpen(true);
                    }}
                    onDeleteUnit={(unit) =>
                      setPendingDelete({
                        kind: 'unit',
                        id: unit.id,
                        title: `Delete Flat ${unit.flatNumber}?`,
                        description: `This removes Flat ${unit.flatNumber} (${unit.ownerName}) and all of its associated payment history logs from the encrypted vault.`,
                      })
                    }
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
                    onAddCorpus={(type) => {
                      setEditingCorpus(null);
                      setCorpusModalType(type);
                      setCorpusModalOpen(true);
                    }}
                    onEditCorpus={(tx) => {
                      setEditingCorpus(tx);
                      setCorpusModalType(tx.type);
                      setCorpusModalOpen(true);
                    }}
                    onDeleteCorpus={(tx) =>
                      setPendingDelete({
                        kind: 'corpus',
                        id: tx.id,
                        title: `Delete "${tx.title}"?`,
                        description:
                          'This corpus fund entry will be removed and the closing corpus balance will recalculate automatically.',
                      })
                    }
                    onAddWaterReading={(defaultUnitId) => {
                      setEditingWaterReading(null);
                      setWaterModalDefaultUnitId(defaultUnitId ?? null);
                      setWaterModalFocusEnd(false);
                      setWaterModalOpen(true);
                    }}
                    onEditWaterReading={(reading, focusEnd) => {
                      setEditingWaterReading(reading);
                      setWaterModalDefaultUnitId(reading.unitId);
                      setWaterModalFocusEnd(Boolean(focusEnd));
                      setWaterModalOpen(true);
                    }}
                    onDeleteWaterReading={(reading) =>
                      setPendingDelete({
                        kind: 'water',
                        id: reading.id,
                        title: `Delete Water Reading for Flat ${reading.flatNumber}?`,
                        description: `Remove the ${formatMonthLabel(reading.month)} water meter entry (${reading.meterName}) from Flat ${reading.flatNumber}.`,
                      })
                    }
                    onOpenWaterTab={() => setActiveTab('water')}
                    onGenerateMonthDues={() => handleGenerateMonthDues(selectedMonth)}
                    onCopyRecurringExpenses={handleCopyRecurringExpenses}
                    onDownloadCsv={() => handleDownloadCsv(selectedMonth)}
                    onDownloadPdf={() => handleDownloadMonthlyPdf(selectedMonth)}
                    busyAction={busyAction}
                  />
                )}

                {activeTab === 'units' && (
                  <UnitsView
                    dataset={dataset}
                    selectedMonth={selectedMonth}
                    role={session.role}
                    onOpenLedger={(unit) => setSelectedUnitId(unit.id)}
                    onOpenWaterForUnit={(unit) => {
                      const monthReadings = (dataset.waterReadings ?? []).filter(
                        (w) => w.unitId === unit.id && w.month === selectedMonth
                      );
                      if (!isAdmin || monthReadings.length > 1) {
                        setSelectedUnitId(unit.id);
                      } else if (monthReadings.length === 1) {
                        const existing = monthReadings[0];
                        setEditingWaterReading(existing);
                        setWaterModalDefaultUnitId(unit.id);
                        setWaterModalFocusEnd(existing.endReading === null);
                        setWaterModalOpen(true);
                      } else {
                        setEditingWaterReading(null);
                        setWaterModalDefaultUnitId(unit.id);
                        setWaterModalFocusEnd(false);
                        setWaterModalOpen(true);
                      }
                    }}
                    onAddUnit={() => {
                      setEditingUnit(null);
                      setUnitModalOpen(true);
                    }}
                    onEditUnit={(unit) => {
                      setEditingUnit(unit);
                      setUnitModalOpen(true);
                    }}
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
                    onAddCorpus={(type) => {
                      setEditingCorpus(null);
                      setCorpusModalType(type);
                      setCorpusModalOpen(true);
                    }}
                    onEditCorpus={(tx) => {
                      setEditingCorpus(tx);
                      setCorpusModalType(tx.type);
                      setCorpusModalOpen(true);
                    }}
                    onDeleteCorpus={(tx) =>
                      setPendingDelete({
                        kind: 'corpus',
                        id: tx.id,
                        title: `Delete "${tx.title}"?`,
                        description:
                          'Removing this corpus entry will update the closing corpus balance.',
                      })
                    }
                    onCopyRecurring={handleCopyRecurringExpenses}
                    busyAction={busyAction}
                  />
                )}

                {activeTab === 'water' && (
                  <WaterMeterView
                    dataset={dataset}
                    month={selectedMonth}
                    role={session.role}
                    onAddReading={(defaultUnitId) => {
                      setEditingWaterReading(null);
                      setWaterModalDefaultUnitId(defaultUnitId ?? null);
                      setWaterModalFocusEnd(false);
                      setWaterModalOpen(true);
                    }}
                    onEditReading={(reading, focusEnd) => {
                      setEditingWaterReading(reading);
                      setWaterModalDefaultUnitId(reading.unitId);
                      setWaterModalFocusEnd(Boolean(focusEnd));
                      setWaterModalOpen(true);
                    }}
                    onDeleteReading={(reading) =>
                      setPendingDelete({
                        kind: 'water',
                        id: reading.id,
                        title: `Delete Water Reading for Flat ${reading.flatNumber}?`,
                        description: `Remove the ${formatMonthLabel(reading.month)} water meter entry (${reading.meterName}) from Flat ${reading.flatNumber}.`,
                      })
                    }
                    onCarryForward={handleCarryForwardWaterReadings}
                    onSaveWaterSettings={async (nextSettings) => {
                      await handleSaveSettings(nextSettings);
                      showNotice('success', 'Water usage calculation settings saved.');
                    }}
                    onAddUnit={() => {
                      setEditingUnit(null);
                      setUnitModalOpen(true);
                    }}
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
                    onDownloadMonthlyPdf={handleDownloadMonthlyPdf}
                    onPrintMonthlySheet={() => {
                      setActiveTab('sheet');
                      window.setTimeout(() => window.print(), 150);
                    }}
                    busyAction={busyAction}
                  />
                )}

                {activeTab === 'security' && isAdmin && (
                  <SecurityView
                    apartmentCode={dataset.apartmentCode}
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
          dataset={dataset}
          unit={selectedUnit}
          payments={dataset.payments}
          waterReadings={dataset.waterReadings ?? []}
          defaultMonth={selectedMonth}
          role={session.role}
          onClose={() => setSelectedUnitId(null)}
          onEditUnit={(unit) => {
            setEditingUnit(unit);
            setUnitModalOpen(true);
          }}
          onDeleteUnit={(unit) =>
            setPendingDelete({
              kind: 'unit',
              id: unit.id,
              title: `Delete Flat ${unit.flatNumber}?`,
              description: `This removes Flat ${unit.flatNumber} (${unit.ownerName}) and all of its associated payment history logs from the encrypted vault.`,
            })
          }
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
          onAddWaterReading={(unitId) => {
            setEditingWaterReading(null);
            setWaterModalDefaultUnitId(unitId);
            setWaterModalFocusEnd(false);
            setWaterModalOpen(true);
          }}
          onEditWaterReading={(reading, focusEnd) => {
            setEditingWaterReading(reading);
            setWaterModalDefaultUnitId(reading.unitId);
            setWaterModalFocusEnd(Boolean(focusEnd));
            setWaterModalOpen(true);
          }}
          onDeleteWaterReading={(reading) =>
            setPendingDelete({
              kind: 'water',
              id: reading.id,
              title: `Delete Water Reading for Flat ${reading.flatNumber}?`,
              description: `Remove the ${formatMonthLabel(reading.month)} water meter entry (${reading.meterName}) from Flat ${reading.flatNumber}.`,
            })
          }
        />
      )}

      {/* Flat & Resident Add/Edit Modal */}
      {dataset && (
        <UnitModal
          open={unitModalOpen}
          defaultMonthlyFee={dataset.settings.defaultMonthlyFee}
          editingUnit={editingUnit}
          onClose={() => {
            setUnitModalOpen(false);
            setEditingUnit(null);
          }}
          onSave={handleSaveUnit}
          onRequestDelete={(unit) =>
            setPendingDelete({
              kind: 'unit',
              id: unit.id,
              title: `Delete Flat ${unit.flatNumber}?`,
              description: `This removes Flat ${unit.flatNumber} (${unit.ownerName}) and all of its associated payment history logs from the encrypted vault.`,
            })
          }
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

      {/* Corpus Fund & Corpus Expense Modal */}
      {dataset && (
        <CorpusModal
          open={corpusModalOpen}
          defaultMonth={selectedMonth}
          defaultType={corpusModalType}
          editingTransaction={editingCorpus}
          units={dataset.units}
          onClose={() => {
            setCorpusModalOpen(false);
            setEditingCorpus(null);
          }}
          onSave={handleSaveCorpus}
        />
      )}

      {/* Water Meter Start/End Reading Modal */}
      {dataset && (
        <WaterReadingModal
          open={waterModalOpen}
          defaultMonth={selectedMonth}
          defaultUnitId={waterModalDefaultUnitId}
          focusEndReading={waterModalFocusEnd}
          editingReading={editingWaterReading}
          units={dataset.units}
          existingReadings={dataset.waterReadings ?? []}
          onClose={() => {
            setWaterModalOpen(false);
            setEditingWaterReading(null);
            setWaterModalDefaultUnitId(null);
            setWaterModalFocusEnd(false);
          }}
          onSave={handleSaveWaterReading}
        />
      )}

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
