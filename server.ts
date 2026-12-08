import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  EXPENSE_CATEGORIES,
  OCCUPANCY_TYPES,
  PAYMENT_MODES,
  PAYMENT_STATUSES,
  WATER_METER_UNITS,
  type CorpusTransactionRecord,
  type CorpusTransactionType,
  type ExpenseCategory,
  type ExpenseRecord,
  type OccupancyType,
  type PaymentMode,
  type PaymentRecord,
  type PaymentStatus,
  type SessionPayload,
  type UnitRecord,
  type WaterBillingMode,
  type WaterMeterUnit,
  type WaterReadingRecord,
} from './src/types/ledger.ts';
import {
  EncryptedLedgerVault,
  MAX_STORED_APARTMENTS,
  revokeSessionToken,
  signSessionToken,
  verifySessionToken,
  type ApartmentVaultEntry,
} from './server/cryptoVault.ts';
import {
  getSupabaseConfigIssue,
  getSupabaseUrl,
  isSupabaseConfigured,
} from './server/supabaseVault.ts';

interface AuthenticatedRequest extends Request {
  auth?: SessionPayload;
  authToken?: string;
  apartment?: ApartmentVaultEntry;
}

const PORT = Number(process.env.PORT) || 3000;
const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const CODE_REGEX = /^[A-Za-z0-9_-]{3,24}$/;

const vault = new EncryptedLedgerVault();
const app = express();

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// Prevent browser/proxy caching of sensitive financial & resident API responses,
// and block cross-origin mutating API requests when an Origin header is supplied.
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const originHeader = req.headers.origin;
    if (originHeader) {
      const forwardedHost =
        typeof req.headers['x-forwarded-host'] === 'string'
          ? req.headers['x-forwarded-host'].split(',')[0].trim().toLowerCase()
          : '';
      const hostHeader = (forwardedHost || req.headers.host || '').toLowerCase();
      try {
        const originHost = new URL(originHeader).host.toLowerCase();
        if (!hostHeader || originHost !== hostHeader) {
          res.status(403).json({ error: 'Cross-origin request blocked.' });
          return;
        }
      } catch {
        res.status(403).json({ error: 'Invalid request origin.' });
        return;
      }
    }
  }
  next();
});

const authAttempts = new Map<string, { count: number; resetAt: number }>();
const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_ATTEMPTS = 15;

function rateLimitAuth(req: Request, res: Response, next: NextFunction): void {
  const key = req.ip || 'unknown';
  const now = Date.now();
  if (authAttempts.size > 1000) {
    for (const [ip, item] of authAttempts.entries()) {
      if (now > item.resetAt) authAttempts.delete(ip);
    }
  }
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
  return value.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, maxLength);
}

function parseFiniteNumber(value: unknown, min = 0, max = 100_000_000): number | null {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return Math.round(num * 100) / 100;
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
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
  const session = verifySessionToken(token, vault.getStoredApartmentsMap());
  if (!session) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  const apartment = vault.getUnlockedApartment(session.apartmentId);
  if (!apartment) {
    res.status(401).json({
      error: 'Apartment vault is locked after restart. Please sign in again to unlock.',
    });
    return;
  }
  req.auth = session;
  req.authToken = token;
  req.apartment = apartment;
  next();
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.auth || req.auth.role !== 'admin') {
    res.status(403).json({ error: 'Apartment admin permission is required for this action.' });
    return;
  }
  next();
}

// ---------- Multi-Apartment Auth Endpoints ----------

app.get('/api/auth/status', (_req, res) => {
  const apartments = vault.listApartmentSummaries();
  res.json({
    initialized: apartments.length > 0,
    apartments,
    envAdminConfigured: vault.isEnvAdminConfigured(),
  });
});

app.get('/api/vault/current-record', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  // Admin-only endpoint returning only the currently authenticated admin's own encrypted envelope
  // so it can be synced to Cloud Firestore without exposing any other apartment's hashes or ciphertext.
  const record = vault.exportEncryptedRecord(req.apartment!.id);
  if (!record) {
    res.status(404).json({ error: 'Encrypted apartment record not found.' });
    return;
  }
  res.json({ record });
});

app.post(
  '/api/vault/migrate-supabase',
  requireAuth,
  requireAdmin,
  async (req: AuthenticatedRequest, res) => {
    if (!isSupabaseConfigured()) {
      res.status(503).json({
        error:
          getSupabaseConfigIssue() ||
          'Supabase migration requires SUPABASE_SERVICE_ROLE_KEY to be set in server secrets.',
      });
      return;
    }
    const result = await vault.syncApartmentToSupabase(req.apartment!.id, 'cloud_migrate');
    if (!result.ok) {
      res.status(502).json({ error: result.error || 'Supabase migration failed.' });
      return;
    }
    res.json({
      ok: true,
      apartmentId: req.apartment!.id,
      projectUrl: getSupabaseUrl(),
    });
  }
);

app.post('/api/auth/register-apartment', rateLimitAuth, (req, res) => {
  if (vault.getApartmentCount() >= MAX_STORED_APARTMENTS) {
    res.status(429).json({
      error: 'Maximum apartment capacity reached on this server instance.',
    });
    return;
  }

  const buildingName = sanitizeText(req.body?.buildingName, 120);
  const rawCode = sanitizeText(req.body?.apartmentCode, 24).toUpperCase();
  const adminPassword = typeof req.body?.adminPassword === 'string' ? req.body.adminPassword : '';
  const memberPassword = typeof req.body?.memberPassword === 'string' ? req.body.memberPassword : '';
  const includeNovExpenses = Boolean(req.body?.includeNovExpenses);

  if (!buildingName) {
    res.status(400).json({ error: 'Apartment name is required.' });
    return;
  }
  if (!CODE_REGEX.test(rawCode)) {
    res.status(400).json({
      error: 'Apartment code must be 3–24 characters using letters, numbers, hyphens, or underscores.',
    });
    return;
  }
  if (vault.findStoredApartmentByIdentifier(rawCode)) {
    res.status(409).json({
      error: `Apartment code "${rawCode}" is already registered. Choose a unique code.`,
    });
    return;
  }
  if (adminPassword.length < 8 || adminPassword.length > 128) {
    res.status(400).json({ error: 'Admin password must be between 8 and 128 characters.' });
    return;
  }
  if (memberPassword.length < 6 || memberPassword.length > 128) {
    res.status(400).json({ error: 'Given member password must be between 6 and 128 characters.' });
    return;
  }
  if (adminPassword === memberPassword) {
    res.status(400).json({
      error: 'Admin password and shared member password must be different for security.',
    });
    return;
  }

  const apartment = vault.registerApartment({
    buildingName,
    code: rawCode,
    adminPassword,
    memberPassword,
    includeNovExpenses,
  });

  const { token, session } = signSessionToken(apartment, 'admin');
  res.status(201).json({
    token,
    session,
    encryptedRecord: vault.exportEncryptedRecord(apartment.id),
  });
});

app.post('/api/auth/login', rateLimitAuth, (req, res) => {
  const identifier = sanitizeText(req.body?.apartmentIdentifier, 120);
  const role = req.body?.role === 'admin' ? 'admin' : req.body?.role === 'member' ? 'member' : null;
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!identifier) {
    res.status(400).json({ error: 'Please select or enter the required apartment.' });
    return;
  }
  if (!role || !password) {
    res.status(400).json({ error: 'Please select an access mode and enter the given password.' });
    return;
  }
  if (password.length > 128) {
    res.status(400).json({ error: 'Password exceeds maximum allowed length.' });
    return;
  }

  const result = vault.authenticateAndUnlock(identifier, role, password, req.body?.cloudRecord);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  const { token, session } = signSessionToken(result.apartment, role);
  res.json({ token, session });
});

app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
  if (req.authToken && req.auth) {
    revokeSessionToken(req.authToken, req.auth.expiresAt);
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ session: req.auth });
});

app.put(
  '/api/auth/passwords',
  rateLimitAuth,
  requireAuth,
  requireAdmin,
  (req: AuthenticatedRequest, res) => {
    const apartment = req.apartment!;
    const newMemberPassword =
      typeof req.body?.memberPassword === 'string' ? req.body.memberPassword : '';
    const newAdminPassword =
      typeof req.body?.adminPassword === 'string' ? req.body.adminPassword : '';
    const currentAdminPassword =
      typeof req.body?.currentAdminPassword === 'string' ? req.body.currentAdminPassword : '';

    if (!newMemberPassword && !newAdminPassword) {
      res.status(400).json({ error: 'Provide a new member password or admin password to update.' });
      return;
    }

    if (newMemberPassword) {
      if (newMemberPassword.length < 6 || newMemberPassword.length > 128) {
        res.status(400).json({ error: 'Shared member password must be 6 to 128 characters.' });
        return;
      }
      if (
        (newAdminPassword && newMemberPassword === newAdminPassword) ||
        (!newAdminPassword && vault.verifyAdminLogin(apartment, newMemberPassword))
      ) {
        res.status(400).json({
          error: 'Shared member password must be different from the admin password.',
        });
        return;
      }
    }

    if (newAdminPassword) {
      if (vault.isEnvAdminConfigured()) {
        res.status(400).json({
          error:
            'Admin password is managed by the ADMIN_PASSCODE environment secret and cannot be overwritten here.',
        });
        return;
      }
      if (
        !currentAdminPassword ||
        currentAdminPassword.length > 128 ||
        !vault.verifyAdminLogin(apartment, currentAdminPassword)
      ) {
        res.status(403).json({
          error: 'Current admin password is required and must match to set a new admin password.',
        });
        return;
      }
      if (newAdminPassword.length < 8 || newAdminPassword.length > 128) {
        res.status(400).json({ error: 'Admin password must be 8 to 128 characters.' });
        return;
      }
      if (
        !newMemberPassword &&
        apartment.auth.memberPasswordHash &&
        vault.verifyMemberLogin(apartment, newAdminPassword)
      ) {
        res.status(400).json({
          error: 'Admin password must be different from the shared member password.',
        });
        return;
      }
    }

    vault.updateApartmentPasswords(apartment.id, {
      newMemberPassword: newMemberPassword || undefined,
      newAdminPassword: newAdminPassword || undefined,
    });

    let refreshedToken: string | null = null;
    let refreshedSession: SessionPayload | null = null;
    if (newAdminPassword) {
      const signed = signSessionToken(apartment, 'admin');
      refreshedToken = signed.token;
      refreshedSession = signed.session;
    }

    res.json({
      ok: true,
      security: vault.getSecurityMetadata(apartment),
      token: refreshedToken,
      session: refreshedSession,
      encryptedRecord: vault.exportEncryptedRecord(apartment.id),
    });
  }
);

// ---------- Scoped Apartment Ledger Read Endpoint ----------

app.get('/api/ledger', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json(vault.toPublicDataset(req.apartment!));
});

// ---------- Building Settings (Admin Only) ----------

app.put('/api/settings', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const apartment = req.apartment!;
  const buildingName = sanitizeText(req.body?.buildingName, 120);
  const address = sanitizeText(req.body?.address, 160);
  const footerNote = sanitizeText(req.body?.footerNote, 200);
  const defaultMonthlyFee = parseFiniteNumber(req.body?.defaultMonthlyFee, 0, 1_000_000);
  const openingCorpus = parseFiniteNumber(req.body?.openingCorpus, -100_000_000, 100_000_000);

  let waterRatePerUnit =
    typeof apartment.settings.waterRatePerUnit === 'number' &&
    Number.isFinite(apartment.settings.waterRatePerUnit)
      ? apartment.settings.waterRatePerUnit
      : 0;
  if (req.body?.waterRatePerUnit !== undefined) {
    const rawRate = Number(req.body.waterRatePerUnit);
    if (!Number.isFinite(rawRate) || rawRate < 0 || rawRate > 1_000_000) {
      res.status(400).json({ error: 'Water rate per unit must be a valid non-negative number.' });
      return;
    }
    waterRatePerUnit = Math.round(rawRate * 10000) / 10000;
  }

  let waterBillingMode: WaterBillingMode =
    apartment.settings.waterBillingMode === 'tanker_split' ? 'tanker_split' : 'rate';
  if (req.body?.waterBillingMode !== undefined) {
    if (req.body.waterBillingMode !== 'rate' && req.body.waterBillingMode !== 'tanker_split') {
      res.status(400).json({ error: 'Invalid water billing mode.' });
      return;
    }
    waterBillingMode = req.body.waterBillingMode;
  }

  if (!buildingName) {
    res.status(400).json({ error: 'Building name is required.' });
    return;
  }
  if (defaultMonthlyFee === null || openingCorpus === null) {
    res.status(400).json({ error: 'Default monthly fee and opening corpus must be valid numbers.' });
    return;
  }

  apartment.settings = {
    buildingName,
    address,
    defaultMonthlyFee,
    openingCorpus,
    footerNote,
    waterRatePerUnit,
    waterBillingMode,
  };
  vault.persist(apartment.id);
  res.json({
    settings: apartment.settings,
    security: vault.getSecurityMetadata(apartment),
    encryptedRecord: vault.exportEncryptedRecord(apartment.id),
  });
});

// ---------- Units CRUD (Admin Only) ----------

app.post('/api/units', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const apartment = req.apartment!;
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
  if (apartment.units.some((u) => u.flatNumber.toLowerCase() === flatNumber.toLowerCase())) {
    res.status(409).json({ error: `Flat ${flatNumber} already exists in this apartment.` });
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

  apartment.units.push(newUnit);
  apartment.units.sort((a, b) =>
    a.flatNumber.localeCompare(b.flatNumber, undefined, { numeric: true })
  );
  vault.persist(apartment.id);
  res.status(201).json({
    unit: newUnit,
    security: vault.getSecurityMetadata(apartment),
    encryptedRecord: vault.exportEncryptedRecord(apartment.id),
  });
});

app.put('/api/units/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const apartment = req.apartment!;
  const unit = apartment.units.find((u) => u.id === req.params.id);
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
    apartment.units.some(
      (u) => u.id !== unit.id && u.flatNumber.toLowerCase() === flatNumber.toLowerCase()
    )
  ) {
    res.status(409).json({ error: `Flat ${flatNumber} already exists in this apartment.` });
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

  for (const payment of apartment.payments) {
    if (payment.unitId === unit.id) {
      payment.flatNumber = unit.flatNumber;
    }
  }
  for (const reading of apartment.waterReadings ?? []) {
    if (reading.unitId === unit.id) {
      reading.flatNumber = unit.flatNumber;
    }
  }

  apartment.units.sort((a, b) =>
    a.flatNumber.localeCompare(b.flatNumber, undefined, { numeric: true })
  );
  vault.persist(apartment.id);
  res.json({
    unit,
    security: vault.getSecurityMetadata(apartment),
    encryptedRecord: vault.exportEncryptedRecord(apartment.id),
  });
});

app.delete('/api/units/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const apartment = req.apartment!;
  const idx = apartment.units.findIndex((u) => u.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Unit not found.' });
    return;
  }
  const [removed] = apartment.units.splice(idx, 1);
  if (req.query.deletePayments === 'true') {
    apartment.payments = apartment.payments.filter((p) => p.unitId !== removed.id);
    if (Array.isArray(apartment.waterReadings)) {
      apartment.waterReadings = apartment.waterReadings.filter((w) => w.unitId !== removed.id);
    }
  }
  vault.persist(apartment.id);
  res.json({
    deletedId: removed.id,
    security: vault.getSecurityMetadata(apartment),
    encryptedRecord: vault.exportEncryptedRecord(apartment.id),
  });
});

// ---------- Payments & Unit Ledger CRUD (Admin Only) ----------

function resolvePaymentStatus(
  dueAmount: number,
  paidAmount: number,
  requested?: PaymentStatus
): PaymentStatus {
  if (requested && PAYMENT_STATUSES.includes(requested)) {
    if (paidAmount >= dueAmount && dueAmount > 0) return 'paid';
    if (paidAmount <= 0) return 'pending';
    return 'partial';
  }
  if (paidAmount >= dueAmount && dueAmount > 0) return 'paid';
  if (paidAmount > 0) return 'partial';
  return 'pending';
}

app.post('/api/payments', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const apartment = req.apartment!;
  const unitId = sanitizeText(req.body?.unitId, 64);
  const unit = apartment.units.find((u) => u.id === unitId);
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

  apartment.payments.push(payment);
  vault.persist(apartment.id);
  res.status(201).json({
    payment,
    security: vault.getSecurityMetadata(apartment),
    encryptedRecord: vault.exportEncryptedRecord(apartment.id),
  });
});

app.put('/api/payments/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const apartment = req.apartment!;
  const payment = apartment.payments.find((p) => p.id === req.params.id);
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

  vault.persist(apartment.id);
  res.json({
    payment,
    security: vault.getSecurityMetadata(apartment),
    encryptedRecord: vault.exportEncryptedRecord(apartment.id),
  });
});

app.delete('/api/payments/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const apartment = req.apartment!;
  const idx = apartment.payments.findIndex((p) => p.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Payment record not found.' });
    return;
  }
  const [removed] = apartment.payments.splice(idx, 1);
  vault.persist(apartment.id);
  res.json({
    deletedId: removed.id,
    security: vault.getSecurityMetadata(apartment),
    encryptedRecord: vault.exportEncryptedRecord(apartment.id),
  });
});

app.post(
  '/api/payments/generate-month',
  requireAuth,
  requireAdmin,
  (req: AuthenticatedRequest, res) => {
    const apartment = req.apartment!;
    const month = sanitizeText(req.body?.month, 10);
    if (!MONTH_REGEX.test(month)) {
      res.status(400).json({ error: 'Month must use YYYY-MM format.' });
      return;
    }

    const now = new Date().toISOString();
    const created: PaymentRecord[] = [];

    for (const unit of apartment.units) {
      const exists = apartment.payments.some((p) => p.unitId === unit.id && p.month === month);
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
      apartment.payments.push(entry);
      created.push(entry);
    }

    if (created.length > 0) {
      vault.persist(apartment.id);
    }

    res.status(201).json({
      createdCount: created.length,
      payments: created,
      security: vault.getSecurityMetadata(apartment),
      encryptedRecord: created.length > 0 ? vault.exportEncryptedRecord(apartment.id) : null,
    });
  }
);

// ---------- Expenses & Utilities CRUD (Admin Only) ----------

app.post('/api/expenses', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const apartment = req.apartment!;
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

  apartment.expenses.push(expense);
  vault.persist(apartment.id);
  res.status(201).json({
    expense,
    security: vault.getSecurityMetadata(apartment),
    encryptedRecord: vault.exportEncryptedRecord(apartment.id),
  });
});

app.put('/api/expenses/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const apartment = req.apartment!;
  const expense = apartment.expenses.find((e) => e.id === req.params.id);
  if (!expense) {
    res.status(404).json({ error: 'Expense record not found.' });
    return;
  }

  const month = sanitizeText(req.body?.month ?? expense.month, 10);
  const title = sanitizeText(req.body?.title, 120);
  const category = req.body?.category as ExpenseCategory;
  const amount = parseFiniteNumber(req.body?.amount, 0.01, 50_000_000);
  const dateRaw = sanitizeText(req.body?.date, 16);

  if (
    !MONTH_REGEX.test(month) ||
    !title ||
    amount === null ||
    !EXPENSE_CATEGORIES.includes(category)
  ) {
    res
      .status(400)
      .json({ error: 'Please provide valid expense title, category, month, and amount.' });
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

  vault.persist(apartment.id);
  res.json({
    expense,
    security: vault.getSecurityMetadata(apartment),
    encryptedRecord: vault.exportEncryptedRecord(apartment.id),
  });
});

app.delete('/api/expenses/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const apartment = req.apartment!;
  const idx = apartment.expenses.findIndex((e) => e.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Expense record not found.' });
    return;
  }
  const [removed] = apartment.expenses.splice(idx, 1);
  vault.persist(apartment.id);
  res.json({
    deletedId: removed.id,
    security: vault.getSecurityMetadata(apartment),
    encryptedRecord: vault.exportEncryptedRecord(apartment.id),
  });
});

app.post(
  '/api/expenses/copy-recurring',
  requireAuth,
  requireAdmin,
  (req: AuthenticatedRequest, res) => {
    const apartment = req.apartment!;
    const sourceMonth = sanitizeText(req.body?.sourceMonth, 10);
    const targetMonth = sanitizeText(req.body?.targetMonth, 10);

    if (
      !MONTH_REGEX.test(sourceMonth) ||
      !MONTH_REGEX.test(targetMonth) ||
      sourceMonth === targetMonth
    ) {
      res
        .status(400)
        .json({ error: 'Valid distinct sourceMonth and targetMonth (YYYY-MM) are required.' });
      return;
    }

    const recurringSource = apartment.expenses.filter(
      (e) => e.month === sourceMonth && e.isRecurring
    );
    const existingTitles = new Set(
      apartment.expenses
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
      apartment.expenses.push(copy);
      created.push(copy);
    }

    if (created.length > 0) {
      vault.persist(apartment.id);
    }

    res.status(201).json({
      createdCount: created.length,
      expenses: created,
      security: vault.getSecurityMetadata(apartment),
      encryptedRecord: created.length > 0 ? vault.exportEncryptedRecord(apartment.id) : null,
    });
  }
);

// ---------- Corpus Fund & Corpus Expenses CRUD (Admin Only) ----------

app.post('/api/corpus', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const apartment = req.apartment!;
  if (!Array.isArray(apartment.corpusTransactions)) {
    apartment.corpusTransactions = [];
  }

  const month = sanitizeText(req.body?.month, 10);
  const type: CorpusTransactionType | null =
    req.body?.type === 'addition'
      ? 'addition'
      : req.body?.type === 'expense'
        ? 'expense'
        : null;
  const title = sanitizeText(req.body?.title, 120);
  const amount = parseFiniteNumber(req.body?.amount, 0.01, 100_000_000);
  const dateRaw = sanitizeText(req.body?.date, 16);

  if (!MONTH_REGEX.test(month)) {
    res.status(400).json({ error: 'Month must use YYYY-MM format.' });
    return;
  }
  if (!type) {
    res.status(400).json({ error: 'Transaction type must be addition or expense.' });
    return;
  }
  if (!title) {
    res.status(400).json({ error: 'Title / description is required.' });
    return;
  }
  if (amount === null) {
    res.status(400).json({ error: 'Amount must be greater than zero.' });
    return;
  }

  const paymentMode = PAYMENT_MODES.includes(req.body?.paymentMode as PaymentMode)
    ? (req.body.paymentMode as PaymentMode)
    : 'Bank Transfer';

  const record: CorpusTransactionRecord = {
    id: `crp-${crypto.randomUUID().slice(0, 8)}`,
    month,
    type,
    title,
    amount,
    date: DATE_REGEX.test(dateRaw) ? dateRaw : `${month}-01`,
    flatNumber: sanitizeText(req.body?.flatNumber, 24),
    vendor: sanitizeText(req.body?.vendor, 100),
    paymentMode,
    notes: sanitizeText(req.body?.notes, 240),
    updatedAt: new Date().toISOString(),
  };

  apartment.corpusTransactions.push(record);
  vault.persist(apartment.id);
  res.status(201).json({
    transaction: record,
    security: vault.getSecurityMetadata(apartment),
    encryptedRecord: vault.exportEncryptedRecord(apartment.id),
  });
});

app.put('/api/corpus/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const apartment = req.apartment!;
  if (!Array.isArray(apartment.corpusTransactions)) {
    apartment.corpusTransactions = [];
  }
  const record = apartment.corpusTransactions.find((c) => c.id === req.params.id);
  if (!record) {
    res.status(404).json({ error: 'Corpus entry not found.' });
    return;
  }

  const month = sanitizeText(req.body?.month ?? record.month, 10);
  const type: CorpusTransactionType | null =
    req.body?.type === 'addition'
      ? 'addition'
      : req.body?.type === 'expense'
        ? 'expense'
        : null;
  const title = sanitizeText(req.body?.title, 120);
  const amount = parseFiniteNumber(req.body?.amount, 0.01, 100_000_000);
  const dateRaw = sanitizeText(req.body?.date, 16);

  if (!MONTH_REGEX.test(month) || !type || !title || amount === null) {
    res.status(400).json({ error: 'Provide valid month, type, title, and amount.' });
    return;
  }

  record.month = month;
  record.type = type;
  record.title = title;
  record.amount = amount;
  record.date = DATE_REGEX.test(dateRaw) ? dateRaw : record.date;
  record.flatNumber = sanitizeText(req.body?.flatNumber, 24);
  record.vendor = sanitizeText(req.body?.vendor, 100);
  record.paymentMode = PAYMENT_MODES.includes(req.body?.paymentMode as PaymentMode)
    ? (req.body.paymentMode as PaymentMode)
    : record.paymentMode;
  record.notes = sanitizeText(req.body?.notes, 240);
  record.updatedAt = new Date().toISOString();

  vault.persist(apartment.id);
  res.json({
    transaction: record,
    security: vault.getSecurityMetadata(apartment),
    encryptedRecord: vault.exportEncryptedRecord(apartment.id),
  });
});

app.delete('/api/corpus/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const apartment = req.apartment!;
  if (!Array.isArray(apartment.corpusTransactions)) {
    apartment.corpusTransactions = [];
  }
  const idx = apartment.corpusTransactions.findIndex((c) => c.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Corpus entry not found.' });
    return;
  }
  const [removed] = apartment.corpusTransactions.splice(idx, 1);
  vault.persist(apartment.id);
  res.json({
    deletedId: removed.id,
    security: vault.getSecurityMetadata(apartment),
    encryptedRecord: vault.exportEncryptedRecord(apartment.id),
  });
});

// ---------- Water Meter Readings CRUD (Admin Only) ----------

function getMonthEndIso(month: string): string {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return `${month}-28`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

app.post('/api/water-readings', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const apartment = req.apartment!;
  if (!Array.isArray(apartment.waterReadings)) {
    apartment.waterReadings = [];
  }

  const unitId = sanitizeText(req.body?.unitId, 64);
  const unit = apartment.units.find((u) => u.id === unitId);
  if (!unit) {
    res.status(404).json({ error: 'Selected flat does not exist.' });
    return;
  }

  const month = sanitizeText(req.body?.month, 10);
  if (!MONTH_REGEX.test(month)) {
    res.status(400).json({ error: 'Month must use YYYY-MM format.' });
    return;
  }

  const meterName = sanitizeText(req.body?.meterName, 60) || 'Main Meter';
  const meterNumber = sanitizeText(req.body?.meterNumber, 40);
  const unitLabel: WaterMeterUnit = WATER_METER_UNITS.includes(
    req.body?.unitLabel as WaterMeterUnit
  )
    ? (req.body.unitLabel as WaterMeterUnit)
    : 'Units';

  const startReading = parseFiniteNumber(req.body?.startReading, 0, 100_000_000);
  if (startReading === null) {
    res
      .status(400)
      .json({ error: 'Start-of-month meter reading must be a valid non-negative number.' });
    return;
  }

  const hasEndReading =
    req.body?.endReading !== null &&
    req.body?.endReading !== undefined &&
    req.body?.endReading !== '';
  let endReading: number | null = null;
  if (hasEndReading) {
    const parsedEnd = parseFiniteNumber(req.body?.endReading, 0, 100_000_000);
    if (parsedEnd === null) {
      res
        .status(400)
        .json({ error: 'End-of-month meter reading must be a valid non-negative number.' });
      return;
    }
    if (parsedEnd < startReading) {
      res
        .status(400)
        .json({ error: 'End-of-month reading cannot be less than the start-of-month reading.' });
      return;
    }
    endReading = parsedEnd;
  }

  const duplicate = apartment.waterReadings.some(
    (w) =>
      w.unitId === unit.id &&
      w.month === month &&
      w.meterName.toLowerCase() === meterName.toLowerCase()
  );
  if (duplicate) {
    res.status(409).json({
      error: `A reading for Flat ${unit.flatNumber} (${meterName}) already exists for ${month}. Edit the existing entry or use a distinct meter name.`,
    });
    return;
  }

  const startDateRaw = sanitizeText(req.body?.startDate, 16);
  const endDateRaw = sanitizeText(req.body?.endDate, 16);

  const record: WaterReadingRecord = {
    id: `wtr-${crypto.randomUUID().slice(0, 8)}`,
    unitId: unit.id,
    flatNumber: unit.flatNumber,
    month,
    meterName,
    meterNumber,
    unitLabel,
    startReading,
    startDate: DATE_REGEX.test(startDateRaw) ? startDateRaw : `${month}-01`,
    endReading,
    endDate:
      endReading !== null
        ? DATE_REGEX.test(endDateRaw)
          ? endDateRaw
          : getMonthEndIso(month)
        : '',
    notes: sanitizeText(req.body?.notes, 240),
    updatedAt: new Date().toISOString(),
  };

  apartment.waterReadings.push(record);
  vault.persist(apartment.id);
  res.status(201).json({
    reading: record,
    security: vault.getSecurityMetadata(apartment),
    encryptedRecord: vault.exportEncryptedRecord(apartment.id),
  });
});

app.put('/api/water-readings/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const apartment = req.apartment!;
  if (!Array.isArray(apartment.waterReadings)) {
    apartment.waterReadings = [];
  }
  const record = apartment.waterReadings.find((w) => w.id === req.params.id);
  if (!record) {
    res.status(404).json({ error: 'Water meter reading not found.' });
    return;
  }

  const requestedUnitId = sanitizeText(req.body?.unitId ?? record.unitId, 64);
  const unit = apartment.units.find((u) => u.id === requestedUnitId);
  if (!unit) {
    res.status(404).json({ error: 'Selected flat does not exist.' });
    return;
  }

  const month = sanitizeText(req.body?.month ?? record.month, 10);
  if (!MONTH_REGEX.test(month)) {
    res.status(400).json({ error: 'Month must use YYYY-MM format.' });
    return;
  }

  const meterName = sanitizeText(req.body?.meterName, 60) || 'Main Meter';
  const meterNumber = sanitizeText(req.body?.meterNumber, 40);
  const unitLabel: WaterMeterUnit = WATER_METER_UNITS.includes(
    req.body?.unitLabel as WaterMeterUnit
  )
    ? (req.body.unitLabel as WaterMeterUnit)
    : record.unitLabel;

  const startReading = parseFiniteNumber(req.body?.startReading, 0, 100_000_000);
  if (startReading === null) {
    res
      .status(400)
      .json({ error: 'Start-of-month meter reading must be a valid non-negative number.' });
    return;
  }

  const hasEndReading =
    req.body?.endReading !== null &&
    req.body?.endReading !== undefined &&
    req.body?.endReading !== '';
  let endReading: number | null = null;
  if (hasEndReading) {
    const parsedEnd = parseFiniteNumber(req.body?.endReading, 0, 100_000_000);
    if (parsedEnd === null) {
      res
        .status(400)
        .json({ error: 'End-of-month meter reading must be a valid non-negative number.' });
      return;
    }
    if (parsedEnd < startReading) {
      res
        .status(400)
        .json({ error: 'End-of-month reading cannot be less than the start-of-month reading.' });
      return;
    }
    endReading = parsedEnd;
  }

  const duplicate = apartment.waterReadings.some(
    (w) =>
      w.id !== record.id &&
      w.unitId === unit.id &&
      w.month === month &&
      w.meterName.toLowerCase() === meterName.toLowerCase()
  );
  if (duplicate) {
    res.status(409).json({
      error: `Another reading for Flat ${unit.flatNumber} (${meterName}) already exists for ${month}.`,
    });
    return;
  }

  const startDateRaw = sanitizeText(req.body?.startDate, 16);
  const endDateRaw = sanitizeText(req.body?.endDate, 16);

  record.unitId = unit.id;
  record.flatNumber = unit.flatNumber;
  record.month = month;
  record.meterName = meterName;
  record.meterNumber = meterNumber;
  record.unitLabel = unitLabel;
  record.startReading = startReading;
  record.startDate = DATE_REGEX.test(startDateRaw) ? startDateRaw : `${month}-01`;
  record.endReading = endReading;
  record.endDate =
    endReading !== null
      ? DATE_REGEX.test(endDateRaw)
        ? endDateRaw
        : getMonthEndIso(month)
      : '';
  record.notes = sanitizeText(req.body?.notes, 240);
  record.updatedAt = new Date().toISOString();

  vault.persist(apartment.id);
  res.json({
    reading: record,
    security: vault.getSecurityMetadata(apartment),
    encryptedRecord: vault.exportEncryptedRecord(apartment.id),
  });
});

app.delete('/api/water-readings/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const apartment = req.apartment!;
  if (!Array.isArray(apartment.waterReadings)) {
    apartment.waterReadings = [];
  }
  const idx = apartment.waterReadings.findIndex((w) => w.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Water meter reading not found.' });
    return;
  }
  const [removed] = apartment.waterReadings.splice(idx, 1);
  vault.persist(apartment.id);
  res.json({
    deletedId: removed.id,
    security: vault.getSecurityMetadata(apartment),
    encryptedRecord: vault.exportEncryptedRecord(apartment.id),
  });
});

app.post(
  '/api/water-readings/carry-forward',
  requireAuth,
  requireAdmin,
  (req: AuthenticatedRequest, res) => {
    const apartment = req.apartment!;
    if (!Array.isArray(apartment.waterReadings)) {
      apartment.waterReadings = [];
    }

    const sourceMonth = sanitizeText(req.body?.sourceMonth, 10);
    const targetMonth = sanitizeText(req.body?.targetMonth, 10);
    if (
      !MONTH_REGEX.test(sourceMonth) ||
      !MONTH_REGEX.test(targetMonth) ||
      sourceMonth === targetMonth
    ) {
      res
        .status(400)
        .json({ error: 'Valid distinct sourceMonth and targetMonth (YYYY-MM) are required.' });
      return;
    }

    const completedSource = apartment.waterReadings.filter(
      (w) => w.month === sourceMonth && w.endReading !== null && Number.isFinite(w.endReading)
    );
    const existingKeys = new Set(
      apartment.waterReadings
        .filter((w) => w.month === targetMonth)
        .map((w) => `${w.unitId}::${w.meterName.toLowerCase()}`)
    );

    const unitMap = new Map(apartment.units.map((u) => [u.id, u]));
    const now = new Date().toISOString();
    const created: WaterReadingRecord[] = [];

    for (const prev of completedSource) {
      const unit = unitMap.get(prev.unitId);
      if (!unit) continue;
      const key = `${prev.unitId}::${prev.meterName.toLowerCase()}`;
      if (existingKeys.has(key)) continue;

      const entry: WaterReadingRecord = {
        id: `wtr-${crypto.randomUUID().slice(0, 8)}`,
        unitId: unit.id,
        flatNumber: unit.flatNumber,
        month: targetMonth,
        meterName: prev.meterName,
        meterNumber: prev.meterNumber,
        unitLabel: prev.unitLabel,
        startReading: prev.endReading!,
        startDate: `${targetMonth}-01`,
        endReading: null,
        endDate: '',
        notes: `Carried forward from ${sourceMonth} closing reading`,
        updatedAt: now,
      };
      apartment.waterReadings.push(entry);
      existingKeys.add(key);
      created.push(entry);
    }

    if (created.length > 0) {
      vault.persist(apartment.id);
    }

    res.status(201).json({
      createdCount: created.length,
      readings: created,
      security: vault.getSecurityMetadata(apartment),
      encryptedRecord: created.length > 0 ? vault.exportEncryptedRecord(apartment.id) : null,
    });
  }
);

// ---------- Exportable Monthly Financial Statement CSV ----------

app.get('/api/export/csv', requireAuth, (req: AuthenticatedRequest, res) => {
  const apartment = req.apartment!;
  const month = sanitizeText(req.query.month, 10);
  if (!MONTH_REGEX.test(month)) {
    res.status(400).json({ error: 'Provide a valid month query parameter (YYYY-MM).' });
    return;
  }

  const corpusList = apartment.corpusTransactions ?? [];
  const waterList = apartment.waterReadings ?? [];
  const monthPayments = apartment.payments.filter((p) => p.month === month);
  const monthExpenses = apartment.expenses.filter((e) => e.month === month);
  const monthCorpus = corpusList.filter((c) => c.month === month);
  const monthWater = waterList
    .filter((w) => w.month === month)
    .sort(
      (a, b) =>
        a.flatNumber.localeCompare(b.flatNumber, undefined, { numeric: true }) ||
        a.meterName.localeCompare(b.meterName, undefined, { numeric: true })
    );

  const totalCollected = monthPayments.reduce((sum, p) => sum + p.paidAmount, 0);
  const totalBilled = monthPayments.reduce((sum, p) => sum + p.dueAmount, 0);
  const totalExpenses = monthExpenses.reduce((sum, e) => sum + e.amount, 0);
  const totalCorpusAdded = monthCorpus
    .filter((c) => c.type === 'addition')
    .reduce((sum, c) => sum + c.amount, 0);
  const totalCorpusExpenses = monthCorpus
    .filter((c) => c.type === 'expense')
    .reduce((sum, c) => sum + c.amount, 0);
  const netBalance = totalCollected - totalExpenses;

  const priorIncome = apartment.payments
    .filter((p) => p.month <= month)
    .reduce((sum, p) => sum + p.paidAmount, 0);
  const priorExpenses = apartment.expenses
    .filter((e) => e.month <= month)
    .reduce((sum, e) => sum + e.amount, 0);
  const priorCorpusAdded = corpusList
    .filter((c) => c.month <= month && c.type === 'addition')
    .reduce((sum, c) => sum + c.amount, 0);
  const priorCorpusExpenses = corpusList
    .filter((c) => c.month <= month && c.type === 'expense')
    .reduce((sum, c) => sum + c.amount, 0);
  const closingCorpus =
    apartment.settings.openingCorpus +
    priorIncome -
    priorExpenses +
    priorCorpusAdded -
    priorCorpusExpenses;

  const lines: string[] = [];
  lines.push(
    [
      escapeCsvCell('BUILDING MAINTENANCE SHEET'),
      escapeCsvCell(apartment.settings.buildingName),
      escapeCsvCell(apartment.code),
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

  for (const unit of apartment.units) {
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
  lines.push(
    ['Item', 'Category', 'Date', 'Quantity / Unit', 'Vendor', 'Mode', 'Recurring', 'Amount (Rs.)'].join(
      ','
    )
  );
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
  lines.push('3. CORPUS FUND & CORPUS EXPENSES');
  lines.push(['Type', 'Description', 'Date', 'Flat / Vendor', 'Mode', 'Notes', 'Amount (Rs.)'].join(','));
  for (const crp of monthCorpus) {
    lines.push(
      [
        escapeCsvCell(crp.type === 'addition' ? 'Corpus Fund Added' : 'Corpus Expense'),
        escapeCsvCell(crp.title),
        escapeCsvCell(crp.date),
        escapeCsvCell(crp.flatNumber ? `Flat ${crp.flatNumber}` : crp.vendor || '-'),
        escapeCsvCell(crp.paymentMode),
        escapeCsvCell(crp.notes || '-'),
        escapeCsvCell(crp.type === 'addition' ? crp.amount : -crp.amount),
      ].join(',')
    );
  }
  lines.push(['CORPUS FUND ADDED', '', '', '', '', '', totalCorpusAdded].map(escapeCsvCell).join(','));
  lines.push(['CORPUS EXPENSES', '', '', '', '', '', totalCorpusExpenses].map(escapeCsvCell).join(','));
  lines.push('');
  lines.push('4. MONTHLY SUMMARY');
  lines.push(['Income (Rs.)', totalCollected].map(escapeCsvCell).join(','));
  lines.push(['Expenses (Rs.)', totalExpenses].map(escapeCsvCell).join(','));
  lines.push(
    [netBalance >= 0 ? 'Surplus C/F (Rs.)' : 'Deficit C/F (Rs.)', netBalance]
      .map(escapeCsvCell)
      .join(',')
  );
  lines.push(['Corpus Fund Added (Rs.)', totalCorpusAdded].map(escapeCsvCell).join(','));
  lines.push(['Corpus Expenses (Rs.)', totalCorpusExpenses].map(escapeCsvCell).join(','));
  lines.push([`Corpus Till ${month} (Rs.)`, closingCorpus].map(escapeCsvCell).join(','));

  if (monthWater.length > 0) {
    const unitMap = new Map(apartment.units.map((u) => [u.id, u]));
    const totalWaterUsage = monthWater.reduce((sum, w) => {
      if (w.endReading === null || !Number.isFinite(w.endReading)) return sum;
      return sum + Math.max(0, Math.round((w.endReading - w.startReading) * 100) / 100);
    }, 0);
    const waterTankerExpense = monthExpenses
      .filter((e) => e.category === 'Water Tanker')
      .reduce((sum, e) => sum + e.amount, 0);
    const billingMode =
      apartment.settings.waterBillingMode === 'tanker_split' ? 'tanker_split' : 'rate';
    const configuredRate =
      typeof apartment.settings.waterRatePerUnit === 'number' &&
      Number.isFinite(apartment.settings.waterRatePerUnit)
        ? apartment.settings.waterRatePerUnit
        : 0;
    const effectiveRate =
      billingMode === 'tanker_split'
        ? totalWaterUsage > 0
          ? waterTankerExpense / totalWaterUsage
          : 0
        : configuredRate;

    let totalWaterCharge = 0;
    lines.push('');
    lines.push('5. WATER METER USAGE & CALCULATION BY FLAT');
    lines.push(
      [
        'Flat',
        'Resident',
        'Meter Name',
        'Meter No',
        'Start Date',
        'Start Reading',
        'End Date',
        'End Reading',
        'Usage Count',
        'Unit',
        'Usage Share (%)',
        'Rate (Rs./Unit)',
        'Water Charge (Rs.)',
        'Status',
      ].join(',')
    );
    for (const w of monthWater) {
      const unit = unitMap.get(w.unitId);
      const resident = unit
        ? unit.occupancyType === 'tenant' && unit.tenantName
          ? `${unit.tenantName} (Tenant)`
          : unit.ownerName
        : '-';
      const usage =
        w.endReading !== null && Number.isFinite(w.endReading)
          ? Math.max(0, Math.round((w.endReading - w.startReading) * 100) / 100)
          : null;
      const sharePct =
        usage !== null && totalWaterUsage > 0
          ? Math.round((usage / totalWaterUsage) * 10000) / 100
          : null;
      const charge =
        usage !== null ? Math.round(usage * effectiveRate * 100) / 100 : null;
      if (charge !== null) totalWaterCharge += charge;
      lines.push(
        [
          escapeCsvCell(`Flat ${w.flatNumber}`),
          escapeCsvCell(resident),
          escapeCsvCell(w.meterName),
          escapeCsvCell(w.meterNumber || '-'),
          escapeCsvCell(w.startDate || '-'),
          escapeCsvCell(w.startReading),
          escapeCsvCell(w.endDate || '-'),
          escapeCsvCell(w.endReading !== null ? w.endReading : 'Pending'),
          escapeCsvCell(usage !== null ? usage : 'Awaiting End'),
          escapeCsvCell(w.unitLabel),
          escapeCsvCell(sharePct !== null ? `${sharePct.toFixed(1)}%` : '-'),
          escapeCsvCell(Math.round(effectiveRate * 10000) / 10000),
          escapeCsvCell(charge !== null ? charge : '-'),
          escapeCsvCell(usage !== null ? 'Completed' : 'Awaiting End Reading'),
        ].join(',')
      );
    }
    lines.push(
      [
        'TOTAL WATER USAGE & CHARGES',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        Math.round(totalWaterUsage * 100) / 100,
        '',
        totalWaterUsage > 0 ? '100%' : '-',
        Math.round(effectiveRate * 10000) / 10000,
        Math.round(totalWaterCharge * 100) / 100,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  const safeCode = apartment.code.replace(/[^A-Za-z0-9_-]/g, '');
  const filename = `building-maintenance-${safeCode}-${month}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(lines.join('\r\n'));
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (!req.path.startsWith('/api')) {
    next(err);
    return;
  }
  if (
    err &&
    typeof err === 'object' &&
    'type' in err &&
    (err as { type?: string }).type === 'entity.too.large'
  ) {
    res.status(413).json({ error: 'Request payload is too large.' });
    return;
  }
  if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }
  res.status(500).json({ error: 'An unexpected server error occurred.' });
});

async function startServer(): Promise<void> {
  const supabaseIssue = getSupabaseConfigIssue();
  if (supabaseIssue) {
    console.info(`Supabase vault sync paused: ${supabaseIssue}`);
  } else if (isSupabaseConfigured()) {
    const loaded = await vault.hydrateFromSupabaseOnStartup();
    const postHydrateIssue = getSupabaseConfigIssue();
    if (!postHydrateIssue) {
      console.log(
        `Supabase vault sync ready (${getSupabaseUrl()}): ${loaded} apartment(s) hydrated.`
      );
    }
  }

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`NivasLedger server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
