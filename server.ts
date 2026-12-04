import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  EXPENSE_CATEGORIES,
  OCCUPANCY_TYPES,
  PAYMENT_MODES,
  PAYMENT_STATUSES,
  type ExpenseCategory,
  type ExpenseRecord,
  type OccupancyType,
  type PaymentMode,
  type PaymentRecord,
  type PaymentStatus,
  type SessionPayload,
  type UnitRecord,
} from './src/types/ledger.ts';
import {
  EncryptedLedgerVault,
  hashPassword,
  signSessionToken,
  verifySessionToken,
} from './server/cryptoVault.ts';

interface AuthenticatedRequest extends Request {
  auth?: SessionPayload;
}

const PORT = Number(process.env.PORT) || 3000;
const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const vault = new EncryptedLedgerVault();
const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));

// Security headers (allow AI Studio iframe embedding; avoid X-Frame-Options)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

// In-memory rate limiter for authentication endpoints
const authAttempts = new Map<string, { count: number; resetAt: number }>();
const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_ATTEMPTS = 25;

function rateLimitAuth(req: Request, res: Response, next: NextFunction): void {
  const key = req.ip || 'unknown';
  const now = Date.now();
  const entry = authAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    authAttempts.set(key, { count: 1, resetAt: now + AUTH_WINDOW_MS });
    next();
    return;
  }
  if (entry.count >= AUTH_MAX_ATTEMPTS) {
    res.status(429).json({
      error: 'Too many sign-in attempts. Please wait a few minutes before trying again.',
    });
    return;
  }
  entry.count += 1;
  next();
}

function sanitizeText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function parseFiniteNumber(value: unknown, min = 0, max = 100_000_000): number | null {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return Math.round(num * 100) / 100;
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  // Neutralize spreadsheet formula injection characters
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const session = verifySessionToken(token, vault.getState().auth);
  if (!session) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  req.auth = session;
  next();
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.auth || req.auth.role !== 'admin') {
    res.status(403).json({ error: 'Apartment admin permission is required for this action.' });
    return;
  }
  next();
}

// ---------- Auth Endpoints ----------

app.get('/api/auth/status', (_req, res) => {
  const state = vault.getState();
  res.json({
    initialized: vault.isInitialized(),
    buildingName: state.settings.buildingName,
    envAdminConfigured: vault.isEnvAdminConfigured(),
    memberPasswordConfigured: Boolean(state.auth.memberPasswordHash),
  });
});

app.post('/api/auth/setup', rateLimitAuth, (req, res) => {
  if (vault.isInitialized()) {
    res.status(403).json({ error: 'Apartment security is already configured.' });
    return;
  }

  const buildingName = sanitizeText(req.body?.buildingName, 120);
  const adminPassword = typeof req.body?.adminPassword === 'string' ? req.body.adminPassword : '';
  const memberPassword = typeof req.body?.memberPassword === 'string' ? req.body.memberPassword : '';

  if (adminPassword.length < 8 || adminPassword.length > 128) {
    res.status(400).json({ error: 'Admin password must be between 8 and 128 characters.' });
    return;
  }
  if (memberPassword.length < 6 || memberPassword.length > 128) {
    res.status(400).json({ error: 'Shared member password must be between 6 and 128 characters.' });
    return;
  }
  if (adminPassword === memberPassword) {
    res.status(400).json({
      error: 'Admin password and shared member password must be different for security.',
    });
    return;
  }

  const state = vault.getState();
  const now = new Date().toISOString();
  if (buildingName) {
    state.settings.buildingName = buildingName;
  }
  state.auth.adminPasswordHash = hashPassword(adminPassword);
  state.auth.memberPasswordHash = hashPassword(memberPassword);
  state.auth.adminPasswordUpdatedAt = now;
  state.auth.memberPasswordUpdatedAt = now;
  vault.persist();

  const { token, session } = signSessionToken(
    'admin',
    state.settings.buildingName,
    state.auth.adminTokenVersion
  );

  res.status(201).json({ token, session });
});

app.post('/api/auth/login', rateLimitAuth, (req, res) => {
  if (!vault.isInitialized()) {
    res.status(409).json({ error: 'First-time apartment admin setup is required.' });
    return;
  }

  const role = req.body?.role === 'admin' ? 'admin' : req.body?.role === 'member' ? 'member' : null;
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!role || !password) {
    res.status(400).json({ error: 'Please select an access mode and enter a password.' });
    return;
  }

  const state = vault.getState();

  if (role === 'admin') {
    if (!vault.verifyAdminLogin(password)) {
      res.status(401).json({ error: 'Incorrect admin password.' });
      return;
    }
    const { token, session } = signSessionToken(
      'admin',
      state.settings.buildingName,
      state.auth.adminTokenVersion
    );
    res.json({ token, session });
    return;
  }

  if (!state.auth.memberPasswordHash) {
    res.status(403).json({
      error: 'The apartment admin has not created a shared member password yet.',
    });
    return;
  }
  if (!vault.verifyMemberLogin(password)) {
    res.status(401).json({ error: 'Incorrect shared member password.' });
    return;
  }

  const { token, session } = signSessionToken(
    'member',
    state.settings.buildingName,
    state.auth.memberTokenVersion
  );
  res.json({ token, session });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ session: req.auth });
});

app.put('/api/auth/passwords', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const state = vault.getState();
  const newMemberPassword =
    typeof req.body?.memberPassword === 'string' ? req.body.memberPassword : '';
  const newAdminPassword =
    typeof req.body?.adminPassword === 'string' ? req.body.adminPassword : '';

  if (!newMemberPassword && !newAdminPassword) {
    res.status(400).json({ error: 'Provide a new member password or admin password to update.' });
    return;
  }

  const now = new Date().toISOString();
  let refreshedToken: string | null = null;
  let refreshedSession: SessionPayload | null = null;

  if (newMemberPassword) {
    if (newMemberPassword.length < 6 || newMemberPassword.length > 128) {
      res.status(400).json({ error: 'Shared member password must be 6 to 128 characters.' });
      return;
    }
    if (vault.verifyAdminLogin(newMemberPassword)) {
      res.status(400).json({
        error: 'Shared member password must be different from the admin password.',
      });
      return;
    }
    state.auth.memberPasswordHash = hashPassword(newMemberPassword);
    state.auth.memberPasswordUpdatedAt = now;
    // Rotate token version so old member sessions must re-authenticate with the new password
    state.auth.memberTokenVersion += 1;
  }

  if (newAdminPassword) {
    if (vault.isEnvAdminConfigured()) {
      res.status(400).json({
        error:
          'Admin password is managed by the ADMIN_PASSCODE environment secret and cannot be overwritten here.',
      });
      return;
    }
    if (newAdminPassword.length < 8 || newAdminPassword.length > 128) {
      res.status(400).json({ error: 'Admin password must be 8 to 128 characters.' });
      return;
    }
    if (state.auth.memberPasswordHash && vault.verifyMemberLogin(newAdminPassword)) {
      res.status(400).json({
        error: 'Admin password must be different from the shared member password.',
      });
      return;
    }
    state.auth.adminPasswordHash = hashPassword(newAdminPassword);
    state.auth.adminPasswordUpdatedAt = now;
    state.auth.adminTokenVersion += 1;
    const signed = signSessionToken(
      'admin',
      state.settings.buildingName,
      state.auth.adminTokenVersion
    );
    refreshedToken = signed.token;
    refreshedSession = signed.session;
  }

  vault.persist();
  res.json({
    ok: true,
    security: vault.getSecurityMetadata(),
    token: refreshedToken,
    session: refreshedSession,
  });
});

// ---------- Ledger Read Endpoint (Admin + Member) ----------

app.get('/api/ledger', requireAuth, (_req, res) => {
  res.json(vault.toPublicDataset());
});

// ---------- Building Settings (Admin Only) ----------

app.put('/api/settings', requireAuth, requireAdmin, (req, res) => {
  const state = vault.getState();
  const buildingName = sanitizeText(req.body?.buildingName, 120);
  const address = sanitizeText(req.body?.address, 160);
  const footerNote = sanitizeText(req.body?.footerNote, 200);
  const defaultMonthlyFee = parseFiniteNumber(req.body?.defaultMonthlyFee, 0, 1_000_000);
  const openingCorpus = parseFiniteNumber(req.body?.openingCorpus, -100_000_000, 100_000_000);

  if (!buildingName) {
    res.status(400).json({ error: 'Building name is required.' });
    return;
  }
  if (defaultMonthlyFee === null || openingCorpus === null) {
    res.status(400).json({ error: 'Default monthly fee and opening corpus must be valid numbers.' });
    return;
  }

  state.settings = {
    buildingName,
    address,
    defaultMonthlyFee,
    openingCorpus,
    footerNote,
  };
  vault.persist();
  res.json({ settings: state.settings, security: vault.getSecurityMetadata() });
});

// ---------- Units CRUD (Admin Only) ----------

app.post('/api/units', requireAuth, requireAdmin, (req, res) => {
  const state = vault.getState();
  const flatNumber = sanitizeText(req.body?.flatNumber, 24);
  const floor = parseFiniteNumber(req.body?.floor, 0, 200);
  const monthlyMaintenance = parseFiniteNumber(req.body?.monthlyMaintenance, 0, 1_000_000);
  const openingBalance = parseFiniteNumber(req.body?.openingBalance ?? 0, -10_000_000, 10_000_000);
  const occupancyType = req.body?.occupancyType as OccupancyType;
  const ownerName = sanitizeText(req.body?.ownerName, 100);

  if (!flatNumber) {
    res.status(400).json({ error: 'Flat / unit number is required.' });
    return;
  }
  if (state.units.some((u) => u.flatNumber.toLowerCase() === flatNumber.toLowerCase())) {
    res.status(409).json({ error: `Flat ${flatNumber} already exists.` });
    return;
  }
  if (!ownerName) {
    res.status(400).json({ error: 'Owner name is required.' });
    return;
  }
  if (floor === null || monthlyMaintenance === null || openingBalance === null) {
    res.status(400).json({ error: 'Floor, monthly fee, and opening balance must be valid numbers.' });
    return;
  }
  if (!OCCUPANCY_TYPES.includes(occupancyType)) {
    res.status(400).json({ error: 'Invalid occupancy type.' });
    return;
  }

  const newUnit: UnitRecord = {
    id: `unit-${crypto.randomUUID().slice(0, 8)}`,
    flatNumber,
    floor: Math.trunc(floor),
    monthlyMaintenance,
    occupancyType,
    ownerName,
    ownerPhone: sanitizeText(req.body?.ownerPhone, 40),
    ownerEmail: sanitizeText(req.body?.ownerEmail, 120),
    tenantName: occupancyType === 'tenant' ? sanitizeText(req.body?.tenantName, 100) : '',
    tenantPhone: occupancyType === 'tenant' ? sanitizeText(req.body?.tenantPhone, 40) : '',
    tenantEmail: occupancyType === 'tenant' ? sanitizeText(req.body?.tenantEmail, 120) : '',
    leaseStart:
      occupancyType === 'tenant' && DATE_REGEX.test(String(req.body?.leaseStart || ''))
        ? String(req.body.leaseStart)
        : '',
    openingBalance,
    notes: sanitizeText(req.body?.notes, 240),
    updatedAt: new Date().toISOString(),
  };

  state.units.push(newUnit);
  state.units.sort((a, b) => a.flatNumber.localeCompare(b.flatNumber, undefined, { numeric: true }));
  vault.persist();
  res.status(201).json({ unit: newUnit, security: vault.getSecurityMetadata() });
});

app.put('/api/units/:id', requireAuth, requireAdmin, (req, res) => {
  const state = vault.getState();
  const unit = state.units.find((u) => u.id === req.params.id);
  if (!unit) {
    res.status(404).json({ error: 'Unit not found.' });
    return;
  }

  const flatNumber = sanitizeText(req.body?.flatNumber, 24);
  const floor = parseFiniteNumber(req.body?.floor, 0, 200);
  const monthlyMaintenance = parseFiniteNumber(req.body?.monthlyMaintenance, 0, 1_000_000);
  const openingBalance = parseFiniteNumber(req.body?.openingBalance ?? 0, -10_000_000, 10_000_000);
  const occupancyType = req.body?.occupancyType as OccupancyType;
  const ownerName = sanitizeText(req.body?.ownerName, 100);

  if (!flatNumber || !ownerName) {
    res.status(400).json({ error: 'Flat number and owner name are required.' });
    return;
  }
  if (
    state.units.some(
      (u) => u.id !== unit.id && u.flatNumber.toLowerCase() === flatNumber.toLowerCase()
    )
  ) {
    res.status(409).json({ error: `Flat ${flatNumber} already exists.` });
    return;
  }
  if (floor === null || monthlyMaintenance === null || openingBalance === null) {
    res.status(400).json({ error: 'Floor, monthly fee, and opening balance must be valid numbers.' });
    return;
  }
  if (!OCCUPANCY_TYPES.includes(occupancyType)) {
    res.status(400).json({ error: 'Invalid occupancy type.' });
    return;
  }

  unit.flatNumber = flatNumber;
  unit.floor = Math.trunc(floor);
  unit.monthlyMaintenance = monthlyMaintenance;
  unit.occupancyType = occupancyType;
  unit.ownerName = ownerName;
  unit.ownerPhone = sanitizeText(req.body?.ownerPhone, 40);
  unit.ownerEmail = sanitizeText(req.body?.ownerEmail, 120);
  unit.tenantName = occupancyType === 'tenant' ? sanitizeText(req.body?.tenantName, 100) : '';
  unit.tenantPhone = occupancyType === 'tenant' ? sanitizeText(req.body?.tenantPhone, 40) : '';
  unit.tenantEmail = occupancyType === 'tenant' ? sanitizeText(req.body?.tenantEmail, 120) : '';
  unit.leaseStart =
    occupancyType === 'tenant' && DATE_REGEX.test(String(req.body?.leaseStart || ''))
      ? String(req.body.leaseStart)
      : '';
  unit.openingBalance = openingBalance;
  unit.notes = sanitizeText(req.body?.notes, 240);
  unit.updatedAt = new Date().toISOString();

  // Keep flatNumber synced across payment logs for this unit
  for (const payment of state.payments) {
    if (payment.unitId === unit.id) {
      payment.flatNumber = unit.flatNumber;
    }
  }

  state.units.sort((a, b) => a.flatNumber.localeCompare(b.flatNumber, undefined, { numeric: true }));
  vault.persist();
  res.json({ unit, security: vault.getSecurityMetadata() });
});

app.delete('/api/units/:id', requireAuth, requireAdmin, (req, res) => {
  const state = vault.getState();
  const idx = state.units.findIndex((u) => u.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Unit not found.' });
    return;
  }
  const [removed] = state.units.splice(idx, 1);
  // Optionally remove associated payment entries if requested
  if (req.query.deletePayments === 'true') {
    state.payments = state.payments.filter((p) => p.unitId !== removed.id);
  }
  vault.persist();
  res.json({ deletedId: removed.id, security: vault.getSecurityMetadata() });
});

// ---------- Payments & Unit Ledger CRUD (Admin Only) ----------

function resolvePaymentStatus(dueAmount: number, paidAmount: number, requested?: PaymentStatus): PaymentStatus {
  if (requested && PAYMENT_STATUSES.includes(requested)) {
    if (paidAmount >= dueAmount && dueAmount > 0) return 'paid';
    if (paidAmount <= 0) return 'pending';
    return 'partial';
  }
  if (paidAmount >= dueAmount && dueAmount > 0) return 'paid';
  if (paidAmount > 0) return 'partial';
  return 'pending';
}

app.post('/api/payments', requireAuth, requireAdmin, (req, res) => {
  const state = vault.getState();
  const unitId = sanitizeText(req.body?.unitId, 64);
  const unit = state.units.find((u) => u.id === unitId);
  if (!unit) {
    res.status(404).json({ error: 'Selected flat does not exist.' });
    return;
  }

  const month = sanitizeText(req.body?.month, 10);
  if (!MONTH_REGEX.test(month)) {
    res.status(400).json({ error: 'Month must use YYYY-MM format.' });
    return;
  }

  const dueAmount = parseFiniteNumber(req.body?.dueAmount, 0, 1_000_000);
  const paidAmount = parseFiniteNumber(req.body?.paidAmount, 0, 1_000_000);
  if (dueAmount === null || paidAmount === null) {
    res.status(400).json({ error: 'Due amount and paid amount must be valid non-negative numbers.' });
    return;
  }

  const paymentMode = PAYMENT_MODES.includes(req.body?.paymentMode as PaymentMode)
    ? (req.body.paymentMode as PaymentMode)
    : 'UPI';
  const paidByRole = req.body?.paidByRole === 'tenant' ? 'tenant' : 'owner';
  const paidDateRaw = sanitizeText(req.body?.paidDate, 16);
  const paidDate = paidAmount > 0 && DATE_REGEX.test(paidDateRaw) ? paidDateRaw : '';
  const status = resolvePaymentStatus(dueAmount, paidAmount, req.body?.status as PaymentStatus);

  const defaultPayer =
    paidByRole === 'tenant' && unit.tenantName ? unit.tenantName : unit.ownerName;

  const payment: PaymentRecord = {
    id: `pay-${crypto.randomUUID().slice(0, 8)}`,
    unitId: unit.id,
    flatNumber: unit.flatNumber,
    month,
    dueAmount,
    paidAmount,
    status,
    paidDate,
    paymentMode,
    paidByRole,
    payerName: sanitizeText(req.body?.payerName, 100) || defaultPayer,
    receiptNo:
      sanitizeText(req.body?.receiptNo, 40) ||
      (paidAmount > 0 ? `RCP-${month.replace('-', '').slice(2)}-${unit.flatNumber}` : ''),
    notes: sanitizeText(req.body?.notes, 240),
    updatedAt: new Date().toISOString(),
  };

  state.payments.push(payment);
  vault.persist();
  res.status(201).json({ payment, security: vault.getSecurityMetadata() });
});

app.put('/api/payments/:id', requireAuth, requireAdmin, (req, res) => {
  const state = vault.getState();
  const payment = state.payments.find((p) => p.id === req.params.id);
  if (!payment) {
    res.status(404).json({ error: 'Payment record not found.' });
    return;
  }

  const month = sanitizeText(req.body?.month ?? payment.month, 10);
  if (!MONTH_REGEX.test(month)) {
    res.status(400).json({ error: 'Month must use YYYY-MM format.' });
    return;
  }

  const dueAmount = parseFiniteNumber(req.body?.dueAmount, 0, 1_000_000);
  const paidAmount = parseFiniteNumber(req.body?.paidAmount, 0, 1_000_000);
  if (dueAmount === null || paidAmount === null) {
    res.status(400).json({ error: 'Due amount and paid amount must be valid non-negative numbers.' });
    return;
  }

  const paymentMode = PAYMENT_MODES.includes(req.body?.paymentMode as PaymentMode)
    ? (req.body.paymentMode as PaymentMode)
    : payment.paymentMode;
  const paidByRole = req.body?.paidByRole === 'tenant' ? 'tenant' : 'owner';
  const paidDateRaw = sanitizeText(req.body?.paidDate, 16);

  payment.month = month;
  payment.dueAmount = dueAmount;
  payment.paidAmount = paidAmount;
  payment.status = resolvePaymentStatus(dueAmount, paidAmount, req.body?.status as PaymentStatus);
  payment.paidDate = paidAmount > 0 && DATE_REGEX.test(paidDateRaw) ? paidDateRaw : '';
  payment.paymentMode = paymentMode;
  payment.paidByRole = paidByRole;
  payment.payerName = sanitizeText(req.body?.payerName, 100) || payment.payerName;
  payment.receiptNo = sanitizeText(req.body?.receiptNo, 40);
  payment.notes = sanitizeText(req.body?.notes, 240);
  payment.updatedAt = new Date().toISOString();

  vault.persist();
  res.json({ payment, security: vault.getSecurityMetadata() });
});

app.delete('/api/payments/:id', requireAuth, requireAdmin, (req, res) => {
  const state = vault.getState();
  const idx = state.payments.findIndex((p) => p.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Payment record not found.' });
    return;
  }
  const [removed] = state.payments.splice(idx, 1);
  vault.persist();
  res.json({ deletedId: removed.id, security: vault.getSecurityMetadata() });
});

app.post('/api/payments/generate-month', requireAuth, requireAdmin, (req, res) => {
  const state = vault.getState();
  const month = sanitizeText(req.body?.month, 10);
  if (!MONTH_REGEX.test(month)) {
    res.status(400).json({ error: 'Month must use YYYY-MM format.' });
    return;
  }

  const now = new Date().toISOString();
  const created: PaymentRecord[] = [];

  for (const unit of state.units) {
    const exists = state.payments.some((p) => p.unitId === unit.id && p.month === month);
    if (exists) continue;
    const isTenant = unit.occupancyType === 'tenant' && Boolean(unit.tenantName);
    const entry: PaymentRecord = {
      id: `pay-${crypto.randomUUID().slice(0, 8)}`,
      unitId: unit.id,
      flatNumber: unit.flatNumber,
      month,
      dueAmount: unit.monthlyMaintenance,
      paidAmount: 0,
      status: 'pending',
      paidDate: '',
      paymentMode: 'UPI',
      paidByRole: isTenant ? 'tenant' : 'owner',
      payerName: isTenant ? unit.tenantName : unit.ownerName,
      receiptNo: '',
      notes: 'Recurring monthly maintenance due',
      updatedAt: now,
    };
    state.payments.push(entry);
    created.push(entry);
  }

  if (created.length > 0) {
    vault.persist();
  }

  res.status(201).json({
    createdCount: created.length,
    payments: created,
    security: vault.getSecurityMetadata(),
  });
});

// ---------- Expenses & Utilities CRUD (Admin Only) ----------

app.post('/api/expenses', requireAuth, requireAdmin, (req, res) => {
  const state = vault.getState();
  const month = sanitizeText(req.body?.month, 10);
  const title = sanitizeText(req.body?.title, 120);
  const category = req.body?.category as ExpenseCategory;
  const amount = parseFiniteNumber(req.body?.amount, 0.01, 50_000_000);
  const dateRaw = sanitizeText(req.body?.date, 16);

  if (!MONTH_REGEX.test(month)) {
    res.status(400).json({ error: 'Month must use YYYY-MM format.' });
    return;
  }
  if (!title) {
    res.status(400).json({ error: 'Expense title is required.' });
    return;
  }
  if (!EXPENSE_CATEGORIES.includes(category)) {
    res.status(400).json({ error: 'Invalid expense category.' });
    return;
  }
  if (amount === null) {
    res.status(400).json({ error: 'Expense amount must be greater than zero.' });
    return;
  }

  const paymentMode = PAYMENT_MODES.includes(req.body?.paymentMode as PaymentMode)
    ? (req.body.paymentMode as PaymentMode)
    : 'UPI';

  const expense: ExpenseRecord = {
    id: `exp-${crypto.randomUUID().slice(0, 8)}`,
    month,
    title,
    category,
    amount,
    date: DATE_REGEX.test(dateRaw) ? dateRaw : `${month}-01`,
    quantityNote: sanitizeText(req.body?.quantityNote, 80),
    vendor: sanitizeText(req.body?.vendor, 100),
    paymentMode,
    isRecurring: Boolean(req.body?.isRecurring),
    notes: sanitizeText(req.body?.notes, 240),
    updatedAt: new Date().toISOString(),
  };

  state.expenses.push(expense);
  vault.persist();
  res.status(201).json({ expense, security: vault.getSecurityMetadata() });
});

app.put('/api/expenses/:id', requireAuth, requireAdmin, (req, res) => {
  const state = vault.getState();
  const expense = state.expenses.find((e) => e.id === req.params.id);
  if (!expense) {
    res.status(404).json({ error: 'Expense record not found.' });
    return;
  }

  const month = sanitizeText(req.body?.month ?? expense.month, 10);
  const title = sanitizeText(req.body?.title, 120);
  const category = req.body?.category as ExpenseCategory;
  const amount = parseFiniteNumber(req.body?.amount, 0.01, 50_000_000);
  const dateRaw = sanitizeText(req.body?.date, 16);

  if (!MONTH_REGEX.test(month) || !title || amount === null || !EXPENSE_CATEGORIES.includes(category)) {
    res.status(400).json({ error: 'Please provide valid expense title, category, month, and amount.' });
    return;
  }

  expense.month = month;
  expense.title = title;
  expense.category = category;
  expense.amount = amount;
  expense.date = DATE_REGEX.test(dateRaw) ? dateRaw : expense.date;
  expense.quantityNote = sanitizeText(req.body?.quantityNote, 80);
  expense.vendor = sanitizeText(req.body?.vendor, 100);
  expense.paymentMode = PAYMENT_MODES.includes(req.body?.paymentMode as PaymentMode)
    ? (req.body.paymentMode as PaymentMode)
    : expense.paymentMode;
  expense.isRecurring = Boolean(req.body?.isRecurring);
  expense.notes = sanitizeText(req.body?.notes, 240);
  expense.updatedAt = new Date().toISOString();

  vault.persist();
  res.json({ expense, security: vault.getSecurityMetadata() });
});

app.delete('/api/expenses/:id', requireAuth, requireAdmin, (req, res) => {
  const state = vault.getState();
  const idx = state.expenses.findIndex((e) => e.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Expense record not found.' });
    return;
  }
  const [removed] = state.expenses.splice(idx, 1);
  vault.persist();
  res.json({ deletedId: removed.id, security: vault.getSecurityMetadata() });
});

app.post('/api/expenses/copy-recurring', requireAuth, requireAdmin, (req, res) => {
  const state = vault.getState();
  const sourceMonth = sanitizeText(req.body?.sourceMonth, 10);
  const targetMonth = sanitizeText(req.body?.targetMonth, 10);

  if (!MONTH_REGEX.test(sourceMonth) || !MONTH_REGEX.test(targetMonth) || sourceMonth === targetMonth) {
    res.status(400).json({ error: 'Valid distinct sourceMonth and targetMonth (YYYY-MM) are required.' });
    return;
  }

  const recurringSource = state.expenses.filter((e) => e.month === sourceMonth && e.isRecurring);
  const existingTitles = new Set(
    state.expenses
      .filter((e) => e.month === targetMonth)
      .map((e) => e.title.toLowerCase())
  );

  const now = new Date().toISOString();
  const created: ExpenseRecord[] = [];
  for (const item of recurringSource) {
    if (existingTitles.has(item.title.toLowerCase())) continue;
    const copy: ExpenseRecord = {
      ...item,
      id: `exp-${crypto.randomUUID().slice(0, 8)}`,
      month: targetMonth,
      date: `${targetMonth}-05`,
      updatedAt: now,
    };
    state.expenses.push(copy);
    created.push(copy);
  }

  if (created.length > 0) {
    vault.persist();
  }

  res.status(201).json({
    createdCount: created.length,
    expenses: created,
    security: vault.getSecurityMetadata(),
  });
});

// ---------- Server-Side Exportable Monthly Financial Statement CSV ----------

app.get('/api/export/csv', requireAuth, (req, res) => {
  const month = sanitizeText(req.query.month, 10);
  if (!MONTH_REGEX.test(month)) {
    res.status(400).json({ error: 'Provide a valid month query parameter (YYYY-MM).' });
    return;
  }

  const state = vault.getState();
  const monthPayments = state.payments.filter((p) => p.month === month);
  const monthExpenses = state.expenses.filter((e) => e.month === month);

  const totalCollected = monthPayments.reduce((sum, p) => sum + p.paidAmount, 0);
  const totalBilled = monthPayments.reduce((sum, p) => sum + p.dueAmount, 0);
  const totalExpenses = monthExpenses.reduce((sum, e) => sum + e.amount, 0);
  const netBalance = totalCollected - totalExpenses;

  // Corpus up to and including selected month
  const priorIncome = state.payments
    .filter((p) => p.month <= month)
    .reduce((sum, p) => sum + p.paidAmount, 0);
  const priorExpenses = state.expenses
    .filter((e) => e.month <= month)
    .reduce((sum, e) => sum + e.amount, 0);
  const closingCorpus = state.settings.openingCorpus + priorIncome - priorExpenses;

  const lines: string[] = [];
  lines.push(
    [
      escapeCsvCell('BUILDING MAINTENANCE SHEET'),
      escapeCsvCell(state.settings.buildingName),
      escapeCsvCell(month),
    ].join(',')
  );
  lines.push('');
  lines.push('1. COLLECTION BY FLAT');
  lines.push(
    [
      'Flat',
      'Owner',
      'Tenant',
      'Occupancy',
      'Billed (Rs.)',
      'Collected (Rs.)',
      'Status',
      'Paid Date',
      'Mode',
      'Receipt No',
    ].join(',')
  );

  for (const unit of state.units) {
    const unitPayments = monthPayments.filter((p) => p.unitId === unit.id);
    const due = unitPayments.reduce((s, p) => s + p.dueAmount, 0) || unit.monthlyMaintenance;
    const paid = unitPayments.reduce((s, p) => s + p.paidAmount, 0);
    const latest = unitPayments[unitPayments.length - 1];
    const status = paid >= due && due > 0 ? 'Paid' : paid > 0 ? 'Partial' : 'Pending';
    lines.push(
      [
        escapeCsvCell(`Flat ${unit.flatNumber}`),
        escapeCsvCell(unit.ownerName),
        escapeCsvCell(unit.tenantName || '-'),
        escapeCsvCell(unit.occupancyType),
        escapeCsvCell(due),
        escapeCsvCell(paid),
        escapeCsvCell(status),
        escapeCsvCell(latest?.paidDate || '-'),
        escapeCsvCell(latest?.paymentMode || '-'),
        escapeCsvCell(latest?.receiptNo || '-'),
      ].join(',')
    );
  }
  lines.push(['TOTAL COLLECTED', '', '', '', totalBilled, totalCollected].map(escapeCsvCell).join(','));
  lines.push('');
  lines.push('2. EXPENSES');
  lines.push(['Item', 'Category', 'Date', 'Quantity / Unit', 'Vendor', 'Mode', 'Recurring', 'Amount (Rs.)'].join(','));
  for (const exp of monthExpenses) {
    lines.push(
      [
        escapeCsvCell(exp.title),
        escapeCsvCell(exp.category),
        escapeCsvCell(exp.date),
        escapeCsvCell(exp.quantityNote || '-'),
        escapeCsvCell(exp.vendor || '-'),
        escapeCsvCell(exp.paymentMode),
        escapeCsvCell(exp.isRecurring ? 'Yes' : 'No'),
        escapeCsvCell(exp.amount),
      ].join(',')
    );
  }
  lines.push(['TOTAL EXPENSES', '', '', '', '', '', '', totalExpenses].map(escapeCsvCell).join(','));
  lines.push('');
  lines.push('3. MONTHLY SUMMARY');
  lines.push(['Income (Rs.)', totalCollected].map(escapeCsvCell).join(','));
  lines.push(['Expenses (Rs.)', totalExpenses].map(escapeCsvCell).join(','));
  lines.push([netBalance >= 0 ? 'Surplus C/F (Rs.)' : 'Deficit C/F (Rs.)', netBalance].map(escapeCsvCell).join(','));
  lines.push([`Corpus Till ${month} (Rs.)`, closingCorpus].map(escapeCsvCell).join(','));

  const filename = `building-maintenance-${month}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(lines.join('\r\n'));
});

// Unknown API routes return JSON 404
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

async function startServer(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NivasLedger server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
