import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ApartmentSummary,
  EncryptedApartmentEnvelope,
  LedgerDataset,
  SecurityMetadata,
  SessionPayload,
  UserRole,
} from '../src/types/ledger.ts';
import { createSeedData, type VaultCoreData } from './seedData.ts';
import {
  isSupabaseConfigured,
  loadAllApartmentsFromSupabase,
  upsertApartmentToSupabase,
  type SupabaseAuditAction,
} from './supabaseVault.ts';

export interface AuthCredentials {
  adminPasswordHash: string | null;
  memberPasswordHash: string | null;
  adminPasswordUpdatedAt: string | null;
  memberPasswordUpdatedAt: string | null;
  adminTokenVersion: number;
  memberTokenVersion: number;
}

export interface ApartmentVaultEntry extends VaultCoreData {
  id: string;
  code: string;
  createdAt: string;
  auth: AuthCredentials;
}

interface WrappedKeyEnvelope {
  algorithm: 'aes-256-gcm';
  pepperMode: 'env' | 'none';
  salt: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

interface EncryptedLedgerEnvelope {
  algorithm: 'aes-256-gcm';
  iv: string;
  tag: string;
  ciphertext: string;
  updatedAt: string;
}

export interface StoredApartmentRecord {
  id: string;
  code: string;
  buildingName: string;
  createdAt: string;
  auth: AuthCredentials;
  wrappedDekAdmin: WrappedKeyEnvelope | null;
  wrappedDekMember: WrappedKeyEnvelope | null;
  wrappedDekEnvAdmin: WrappedKeyEnvelope | null;
  wrappedDekEnv: WrappedKeyEnvelope | null;
  encryptedLedger: EncryptedLedgerEnvelope;
}

interface VaultFileV3 {
  version: 3;
  algorithm: 'aes-256-gcm';
  updatedAt: string;
  apartments: Record<string, StoredApartmentRecord>;
}

interface LegacyEnvelopeV2 {
  version: 2;
  algorithm: 'aes-256-gcm';
  keySource: 'env' | 'ephemeral';
  salt: string;
  iv: string;
  tag: string;
  ciphertext: string;
  updatedAt: string;
}

interface UnlockedApartment {
  dek: Buffer;
  entry: ApartmentVaultEntry;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const VAULT_FILE = path.resolve(DATA_DIR, 'apartment_vault.enc');

// Session signing key stays strictly in memory if SESSION_SECRET is unset
const SESSION_SIGNING_KEY = process.env.SESSION_SECRET?.trim()
  ? crypto.createHash('sha256').update(process.env.SESSION_SECRET.trim()).digest()
  : crypto.randomBytes(32);

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
export const MAX_STORED_APARTMENTS = 100;

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{4,64}$/;
const SAFE_CODE_REGEX = /^[A-Z0-9_-]{3,24}$/;
const SCRYPT_HASH_REGEX = /^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/;
const HEX_12_BYTES_REGEX = /^[0-9a-f]{24}$/;
const HEX_16_BYTES_REGEX = /^[0-9a-f]{32}$/;
const HEX_EVEN_REGEX = /^(?:[0-9a-f]{2})+$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// In-memory denylist of explicitly signed-out tokens (sha256(token) -> expiresAt)
const revokedTokens = new Map<string, number>();

function hasOwn<T extends object>(obj: T, key: string): boolean {
  if (!key || FORBIDDEN_KEYS.has(key)) return false;
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function hashTokenForDenylist(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function pruneRevokedTokens(now: number): void {
  if (revokedTokens.size < 256) return;
  for (const [hash, exp] of revokedTokens.entries()) {
    if (now > exp) {
      revokedTokens.delete(hash);
    }
  }
}

export function revokeSessionToken(token: string, expiresAt: number): void {
  if (!token) return;
  const now = Date.now();
  pruneRevokedTokens(now);
  revokedTokens.set(hashTokenForDenylist(token), Math.max(expiresAt, now + 60_000));
}

function isTokenRevoked(token: string): boolean {
  const hash = hashTokenForDenylist(token);
  const exp = revokedTokens.get(hash);
  if (exp === undefined) return false;
  if (Date.now() > exp) {
    revokedTokens.delete(hash);
    return false;
  }
  return true;
}

function validateWrappedDekEnvelope(raw: unknown): WrappedKeyEnvelope | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const env = raw as Partial<WrappedKeyEnvelope>;
  if (
    env.algorithm !== 'aes-256-gcm' ||
    (env.pepperMode !== 'none' && env.pepperMode !== 'env') ||
    typeof env.salt !== 'string' ||
    !HEX_16_BYTES_REGEX.test(env.salt) ||
    typeof env.iv !== 'string' ||
    !HEX_12_BYTES_REGEX.test(env.iv) ||
    typeof env.tag !== 'string' ||
    !HEX_16_BYTES_REGEX.test(env.tag) ||
    typeof env.ciphertext !== 'string' ||
    env.ciphertext.length < 32 ||
    env.ciphertext.length > 256 ||
    !HEX_EVEN_REGEX.test(env.ciphertext)
  ) {
    return null;
  }
  return {
    algorithm: 'aes-256-gcm',
    pepperMode: env.pepperMode,
    salt: env.salt,
    iv: env.iv,
    tag: env.tag,
    ciphertext: env.ciphertext,
  };
}

function parseValidatedCloudRecord(raw: unknown): StoredApartmentRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Partial<EncryptedApartmentEnvelope>;
  if (
    typeof rec.id !== 'string' ||
    !SAFE_ID_REGEX.test(rec.id) ||
    FORBIDDEN_KEYS.has(rec.id) ||
    typeof rec.code !== 'string' ||
    !SAFE_CODE_REGEX.test(rec.code.trim().toUpperCase()) ||
    typeof rec.buildingName !== 'string' ||
    !rec.buildingName.trim() ||
    !rec.auth ||
    typeof rec.auth !== 'object' ||
    Array.isArray(rec.auth) ||
    !rec.encryptedLedger ||
    typeof rec.encryptedLedger !== 'object' ||
    Array.isArray(rec.encryptedLedger) ||
    rec.encryptedLedger.algorithm !== 'aes-256-gcm' ||
    typeof rec.encryptedLedger.iv !== 'string' ||
    !HEX_12_BYTES_REGEX.test(rec.encryptedLedger.iv) ||
    typeof rec.encryptedLedger.tag !== 'string' ||
    !HEX_16_BYTES_REGEX.test(rec.encryptedLedger.tag) ||
    typeof rec.encryptedLedger.ciphertext !== 'string' ||
    rec.encryptedLedger.ciphertext.length < 2 ||
    rec.encryptedLedger.ciphertext.length > 750_000 ||
    !HEX_EVEN_REGEX.test(rec.encryptedLedger.ciphertext)
  ) {
    return null;
  }

  const adminHash =
    typeof rec.auth.adminPasswordHash === 'string' &&
    SCRYPT_HASH_REGEX.test(rec.auth.adminPasswordHash)
      ? rec.auth.adminPasswordHash
      : null;
  const memberHash =
    typeof rec.auth.memberPasswordHash === 'string' &&
    SCRYPT_HASH_REGEX.test(rec.auth.memberPasswordHash)
      ? rec.auth.memberPasswordHash
      : null;
  if (!adminHash && !memberHash) return null;

  const wrappedDekAdmin = rec.wrappedDekAdmin
    ? validateWrappedDekEnvelope(rec.wrappedDekAdmin)
    : null;
  const wrappedDekMember = rec.wrappedDekMember
    ? validateWrappedDekEnvelope(rec.wrappedDekMember)
    : null;
  if (!wrappedDekAdmin && !wrappedDekMember) return null;

  const sanitizeIso = (v: unknown, fallback: string): string => {
    if (typeof v !== 'string') return fallback;
    const trimmed = v.trim().slice(0, 40);
    return trimmed.length >= 10 ? trimmed : fallback;
  };

  const nowIso = new Date().toISOString();
  const adminTokenVersion = Number.isInteger(rec.auth.adminTokenVersion)
    ? Math.max(1, Math.min(100_000, rec.auth.adminTokenVersion))
    : 1;
  const memberTokenVersion = Number.isInteger(rec.auth.memberTokenVersion)
    ? Math.max(1, Math.min(100_000, rec.auth.memberTokenVersion))
    : 1;

  return {
    id: rec.id,
    code: rec.code.trim().toUpperCase(),
    buildingName: rec.buildingName.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 120),
    createdAt: sanitizeIso(rec.createdAt, nowIso),
    auth: {
      adminPasswordHash: adminHash,
      memberPasswordHash: memberHash,
      adminPasswordUpdatedAt: rec.auth.adminPasswordUpdatedAt
        ? sanitizeIso(rec.auth.adminPasswordUpdatedAt, nowIso)
        : null,
      memberPasswordUpdatedAt: rec.auth.memberPasswordUpdatedAt
        ? sanitizeIso(rec.auth.memberPasswordUpdatedAt, nowIso)
        : null,
      adminTokenVersion,
      memberTokenVersion,
    },
    wrappedDekAdmin,
    wrappedDekMember,
    wrappedDekEnvAdmin: null,
    wrappedDekEnv: null,
    encryptedLedger: {
      algorithm: 'aes-256-gcm',
      iv: rec.encryptedLedger.iv,
      tag: rec.encryptedLedger.tag,
      ciphertext: rec.encryptedLedger.ciphertext,
      updatedAt: sanitizeIso(rec.encryptedLedger.updatedAt, nowIso),
    },
  };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto
    .scryptSync(password, salt, 64, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P })
    .toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash || !password) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64, {
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
    });
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = crypto.createHash('sha256').update(a).digest();
  const bufB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(bufA, bufB);
}

function getEnvEncryptionKey(): string {
  return process.env.DATA_ENCRYPTION_KEY?.trim() || '';
}

function getEnvAdminPasscode(): string {
  return process.env.ADMIN_PASSCODE?.trim() || '';
}

function deriveWrappingKey(secret: string, saltHex: string, pepperMode: 'env' | 'none'): Buffer {
  const envPepper = pepperMode === 'env' ? getEnvEncryptionKey() : '';
  const material = envPepper ? `${secret}\0${envPepper}` : secret;
  return crypto.scryptSync(material, saltHex, 32, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
}

function wrapDekWithSecret(
  dek: Buffer,
  secret: string,
  useEnvPepper: boolean
): WrappedKeyEnvelope {
  const pepperMode: 'env' | 'none' = useEnvPepper && getEnvEncryptionKey() ? 'env' : 'none';
  const salt = crypto.randomBytes(16).toString('hex');
  const iv = crypto.randomBytes(12);
  const kek = deriveWrappingKey(secret, salt, pepperMode);
  const cipher = crypto.createCipheriv('aes-256-gcm', kek, iv);
  const ciphertext = Buffer.concat([cipher.update(dek), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    algorithm: 'aes-256-gcm',
    pepperMode,
    salt,
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ciphertext: ciphertext.toString('hex'),
  };
}

function unwrapDekWithSecret(envelope: WrappedKeyEnvelope | null, secret: string): Buffer | null {
  if (!envelope || !secret) return null;
  try {
    const kek = deriveWrappingKey(secret, envelope.salt, envelope.pepperMode);
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      kek,
      Buffer.from(envelope.iv, 'hex')
    );
    decipher.setAuthTag(Buffer.from(envelope.tag, 'hex'));
    const dek = Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, 'hex')),
      decipher.final(),
    ]);
    return dek.length === 32 ? dek : null;
  } catch {
    return null;
  }
}

function encryptLedgerPayload(core: VaultCoreData, dek: Buffer): EncryptedLedgerEnvelope {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', dek, iv);
  const plaintext = Buffer.from(JSON.stringify(core), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    algorithm: 'aes-256-gcm',
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ciphertext: ciphertext.toString('hex'),
    updatedAt: new Date().toISOString(),
  };
}

function decryptLedgerPayload(envelope: EncryptedLedgerEnvelope, dek: Buffer): VaultCoreData | null {
  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      dek,
      Buffer.from(envelope.iv, 'hex')
    );
    decipher.setAuthTag(Buffer.from(envelope.tag, 'hex'));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, 'hex')),
      decipher.final(),
    ]).toString('utf8');
    const parsed = JSON.parse(plaintext) as VaultCoreData;
    if (!parsed || typeof parsed !== 'object' || !parsed.settings) return null;
    return {
      settings: parsed.settings,
      units: Array.isArray(parsed.units) ? parsed.units : [],
      payments: Array.isArray(parsed.payments) ? parsed.payments : [],
      expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
      corpusTransactions: Array.isArray(parsed.corpusTransactions)
        ? parsed.corpusTransactions
        : [],
      waterReadings: Array.isArray(parsed.waterReadings) ? parsed.waterReadings : [],
    };
  } catch {
    return null;
  }
}

interface InternalTokenClaims extends SessionPayload {
  tv: number;
}

export function signSessionToken(
  apartment: Pick<ApartmentVaultEntry, 'id' | 'code' | 'auth'> & {
    settings: { buildingName: string };
  },
  role: UserRole
): { token: string; session: SessionPayload } {
  const issuedAt = Date.now();
  const expiresAt = issuedAt + SESSION_TTL_MS;
  const tokenVersion =
    role === 'admin' ? apartment.auth.adminTokenVersion : apartment.auth.memberTokenVersion;

  const claims: InternalTokenClaims = {
    apartmentId: apartment.id,
    apartmentCode: apartment.code,
    role,
    buildingName: apartment.settings.buildingName,
    issuedAt,
    expiresAt,
    tv: tokenVersion,
  };
  const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const signatureB64 = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payloadB64)
    .digest('base64url');

  return {
    token: `${payloadB64}.${signatureB64}`,
    session: {
      apartmentId: claims.apartmentId,
      apartmentCode: claims.apartmentCode,
      role: claims.role,
      buildingName: claims.buildingName,
      issuedAt,
      expiresAt,
    },
  };
}

export function verifySessionToken(
  token: string,
  apartments: Record<string, StoredApartmentRecord>
): SessionPayload | null {
  if (!token || !token.includes('.') || token.length > 4096) return null;
  if (isTokenRevoked(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, signatureB64] = parts;
  if (!payloadB64 || !signatureB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payloadB64)
    .digest();

  let providedSig: Buffer;
  try {
    providedSig = Buffer.from(signatureB64, 'base64url');
  } catch {
    return null;
  }

  if (expectedSig.length !== providedSig.length) return null;
  if (!crypto.timingSafeEqual(expectedSig, providedSig)) return null;

  try {
    const claims = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as InternalTokenClaims;

    if (claims.role !== 'admin' && claims.role !== 'member') return null;
    if (typeof claims.expiresAt !== 'number' || Date.now() > claims.expiresAt) return null;
    if (typeof claims.apartmentId !== 'string' || !hasOwn(apartments, claims.apartmentId)) {
      return null;
    }

    const apartment = apartments[claims.apartmentId];
    if (!apartment) return null;

    const currentVersion =
      claims.role === 'admin'
        ? apartment.auth.adminTokenVersion
        : apartment.auth.memberTokenVersion;
    if (claims.tv !== currentVersion) return null;

    return {
      apartmentId: apartment.id,
      apartmentCode: apartment.code,
      role: claims.role,
      buildingName: apartment.buildingName,
      issuedAt: claims.issuedAt,
      expiresAt: claims.expiresAt,
    };
  } catch {
    return null;
  }
}

export class EncryptedLedgerVault {
  private storedApartments: Record<string, StoredApartmentRecord>;
  private unlockedCache: Map<string, UnlockedApartment>;
  private lastEncryptedAt: string;
  private encryptedBytes: number;

  constructor() {
    this.unlockedCache = new Map();
    this.lastEncryptedAt = new Date().toISOString();
    this.encryptedBytes = 0;
    this.storedApartments = this.loadOrInitialize();
  }

  private getKeySource(): 'env' | 'password-wrapped' {
    return getEnvEncryptionKey() ? 'env' : 'password-wrapped';
  }

  private loadOrInitialize(): Record<string, StoredApartmentRecord> {
    if (fs.existsSync(VAULT_FILE)) {
      try {
        const raw = fs.readFileSync(VAULT_FILE, 'utf8');
        const parsed = JSON.parse(raw) as VaultFileV3 | LegacyEnvelopeV2;

        // Version 3: Persistent per-apartment envelope encryption (survives restarts without ephemeral key loss)
        if (
          parsed.version === 3 &&
          parsed.algorithm === 'aes-256-gcm' &&
          parsed.apartments &&
          typeof parsed.apartments === 'object'
        ) {
          this.lastEncryptedAt = parsed.updatedAt || new Date().toISOString();
          this.encryptedBytes = Buffer.byteLength(raw, 'utf8');
          const safeMap: Record<string, StoredApartmentRecord> = Object.create(null);
          for (const [key, val] of Object.entries(parsed.apartments)) {
            if (!FORBIDDEN_KEYS.has(key) && val && typeof val === 'object') {
              safeMap[key] = val;
            }
          }
          return safeMap;
        }

        // Legacy Version 2 migration if DATA_ENCRYPTION_KEY was configured
        if (
          parsed.version === 2 &&
          parsed.algorithm === 'aes-256-gcm' &&
          parsed.keySource === 'env' &&
          getEnvEncryptionKey() &&
          typeof parsed.salt === 'string' &&
          typeof parsed.iv === 'string' &&
          typeof parsed.tag === 'string' &&
          typeof parsed.ciphertext === 'string'
        ) {
          const legacyKey = crypto.scryptSync(getEnvEncryptionKey(), parsed.salt, 32, {
            N: SCRYPT_N,
            r: SCRYPT_R,
            p: SCRYPT_P,
          });
          const decipher = crypto.createDecipheriv(
            'aes-256-gcm',
            legacyKey,
            Buffer.from(parsed.iv, 'hex')
          );
          decipher.setAuthTag(Buffer.from(parsed.tag, 'hex'));
          const decrypted = Buffer.concat([
            decipher.update(Buffer.from(parsed.ciphertext, 'hex')),
            decipher.final(),
          ]).toString('utf8');
          const legacyState = JSON.parse(decrypted) as {
            apartments?: Record<string, ApartmentVaultEntry>;
          };
          if (legacyState.apartments && typeof legacyState.apartments === 'object') {
            const migrated: Record<string, StoredApartmentRecord> = {};
            for (const [id, entry] of Object.entries(legacyState.apartments)) {
              const dek = crypto.randomBytes(32);
              const envKey = getEnvEncryptionKey();
              migrated[id] = {
                id: entry.id,
                code: entry.code,
                buildingName: entry.settings.buildingName,
                createdAt: entry.createdAt,
                auth: entry.auth,
                wrappedDekAdmin: null,
                wrappedDekMember: null,
                wrappedDekEnvAdmin: getEnvAdminPasscode()
                  ? wrapDekWithSecret(dek, getEnvAdminPasscode(), true)
                  : null,
                wrappedDekEnv: envKey ? wrapDekWithSecret(dek, envKey, false) : null,
                encryptedLedger: encryptLedgerPayload(
                  {
                    settings: entry.settings,
                    units: entry.units ?? [],
                    payments: entry.payments ?? [],
                    expenses: entry.expenses ?? [],
                    corpusTransactions: entry.corpusTransactions ?? [],
                    waterReadings: entry.waterReadings ?? [],
                  },
                  dek
                ),
              };
              this.unlockedCache.set(id, { dek, entry });
            }
            this.storedApartments = migrated;
            this.writeVaultFile();
            return migrated;
          }
        }
      } catch {
        // Backup unrecognized/corrupt file rather than silently discarding user data
        try {
          const backupPath = `${VAULT_FILE}.backup.${Date.now()}`;
          fs.copyFileSync(VAULT_FILE, backupPath);
        } catch {
          // Ignore backup error if filesystem is unavailable
        }
      }
    }

    this.storedApartments = Object.create(null);
    this.writeVaultFile();
    return this.storedApartments;
  }

  private writeVaultFile(): void {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const updatedAt = new Date().toISOString();
    const filePayload: VaultFileV3 = {
      version: 3,
      algorithm: 'aes-256-gcm',
      updatedAt,
      apartments: this.storedApartments,
    };

    const serialized = JSON.stringify(filePayload, null, 2);
    const tmpPath = `${VAULT_FILE}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, VAULT_FILE);

    this.lastEncryptedAt = updatedAt;
    this.encryptedBytes = Buffer.byteLength(serialized, 'utf8');
  }

  public persist(apartmentId?: string): void {
    const idsToSync = apartmentId
      ? [apartmentId]
      : Array.from(this.unlockedCache.keys());

    for (const id of idsToSync) {
      const unlocked = this.unlockedCache.get(id);
      const stored = this.storedApartments[id];
      if (!unlocked || !stored) continue;

      const core: VaultCoreData = {
        settings: unlocked.entry.settings,
        units: unlocked.entry.units,
        payments: unlocked.entry.payments,
        expenses: unlocked.entry.expenses,
        corpusTransactions: unlocked.entry.corpusTransactions ?? [],
        waterReadings: unlocked.entry.waterReadings ?? [],
      };
      stored.buildingName = unlocked.entry.settings.buildingName;
      stored.auth = unlocked.entry.auth;
      stored.encryptedLedger = encryptLedgerPayload(core, unlocked.dek);

      // Keep env wrappers synced if environment secrets were added
      const envKey = getEnvEncryptionKey();
      if (envKey && !stored.wrappedDekEnv) {
        stored.wrappedDekEnv = wrapDekWithSecret(unlocked.dek, envKey, false);
      }
      const envAdmin = getEnvAdminPasscode();
      if (envAdmin && !stored.wrappedDekEnvAdmin) {
        stored.wrappedDekEnvAdmin = wrapDekWithSecret(unlocked.dek, envAdmin, true);
      }
    }

    this.writeVaultFile();

    if (isSupabaseConfigured()) {
      for (const id of idsToSync) {
        if (hasOwn(this.storedApartments, id)) {
          this.syncStoredToSupabase(this.storedApartments[id], 'update');
        }
      }
    }
  }

  private syncStoredToSupabase(
    record: StoredApartmentRecord,
    action: SupabaseAuditAction
  ): void {
    if (!isSupabaseConfigured()) return;
    void upsertApartmentToSupabase(record, action).catch(() => {
      // Non-fatal; local encrypted vault already persisted
    });
  }

  public async hydrateFromSupabaseOnStartup(): Promise<number> {
    if (!isSupabaseConfigured()) return 0;
    const remoteRecords = await loadAllApartmentsFromSupabase();
    if (!remoteRecords) return 0;

    let changed = false;
    const remoteIds = new Set<string>();

    for (const remote of remoteRecords) {
      if (FORBIDDEN_KEYS.has(remote.id)) continue;
      remoteIds.add(remote.id);

      const existing = hasOwn(this.storedApartments, remote.id)
        ? this.storedApartments[remote.id]
        : null;
      const remoteUpdated = remote.encryptedLedger.updatedAt || '';
      const existingUpdated = existing?.encryptedLedger.updatedAt || '';
      const remotePwTime =
        (remote.auth.adminPasswordUpdatedAt || '') > (remote.auth.memberPasswordUpdatedAt || '')
          ? remote.auth.adminPasswordUpdatedAt || ''
          : remote.auth.memberPasswordUpdatedAt || '';
      const existingPwTime = existing
        ? (existing.auth.adminPasswordUpdatedAt || '') >
          (existing.auth.memberPasswordUpdatedAt || '')
          ? existing.auth.adminPasswordUpdatedAt || ''
          : existing.auth.memberPasswordUpdatedAt || ''
        : '';

      if (!existing || remoteUpdated > existingUpdated || remotePwTime > existingPwTime) {
        this.storedApartments[remote.id] = remote;
        this.unlockedCache.delete(remote.id);
        changed = true;
      } else if (existing && (existingUpdated > remoteUpdated || existingPwTime > remotePwTime)) {
        // Local record is newer than Supabase; push local update up to Supabase
        void upsertApartmentToSupabase(existing, 'cloud_migrate');
      }
    }

    // Backfill any local-only apartments into Supabase
    for (const local of Object.values(this.storedApartments)) {
      if (!remoteIds.has(local.id)) {
        void upsertApartmentToSupabase(local, 'cloud_migrate');
      }
    }

    if (changed) {
      this.writeVaultFile();
    }

    return remoteRecords.length;
  }

  public async syncApartmentToSupabase(
    apartmentId: string,
    action: SupabaseAuditAction = 'cloud_migrate'
  ): Promise<{ ok: boolean; error?: string }> {
    if (!hasOwn(this.storedApartments, apartmentId)) {
      return { ok: false, error: 'Apartment not found.' };
    }
    return upsertApartmentToSupabase(this.storedApartments[apartmentId], action, {
      forceRetry: true,
    });
  }

  public getStoredApartmentsMap(): Record<string, StoredApartmentRecord> {
    return this.storedApartments;
  }

  public getApartmentCount(): number {
    return Object.keys(this.storedApartments).length;
  }

  public listApartmentSummaries(): ApartmentSummary[] {
    return Object.values(this.storedApartments)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((apt) => ({
        id: apt.id,
        code: apt.code,
        buildingName: apt.buildingName,
        createdAt: apt.createdAt,
        memberPasswordConfigured: Boolean(apt.auth.memberPasswordHash),
      }));
  }

  public findStoredApartmentByIdentifier(identifier: string): StoredApartmentRecord | null {
    const trimmed = identifier.trim();
    if (!trimmed) return null;
    if (hasOwn(this.storedApartments, trimmed)) return this.storedApartments[trimmed];
    const lower = trimmed.toLowerCase();
    return (
      Object.values(this.storedApartments).find(
        (apt) =>
          apt.code.toLowerCase() === lower || apt.buildingName.toLowerCase() === lower
      ) ?? null
    );
  }

  public exportEncryptedRecord(apartmentId: string): EncryptedApartmentEnvelope | null {
    if (!hasOwn(this.storedApartments, apartmentId)) return null;
    const stored = this.storedApartments[apartmentId];
    if (!stored) return null;
    return {
      id: stored.id,
      code: stored.code,
      buildingName: stored.buildingName,
      createdAt: stored.createdAt,
      auth: stored.auth,
      wrappedDekAdmin: stored.wrappedDekAdmin,
      wrappedDekMember: stored.wrappedDekMember,
      encryptedLedger: stored.encryptedLedger,
    };
  }

  private tryAuthenticateCloudRecord(
    raw: unknown,
    role: UserRole,
    password: string
  ):
    | { ok: true; apartment: ApartmentVaultEntry }
    | { ok: false; rejectedOverwrite?: boolean } {
    const incoming = parseValidatedCloudRecord(raw);
    if (!incoming) return { ok: false };

    // 1. Verify caller knows a valid password for the incoming cloud record BEFORE touching disk
    if (role === 'admin') {
      if (!this.verifyAdminLogin(incoming, password)) return { ok: false };
    } else {
      if (!incoming.auth.memberPasswordHash || !this.verifyMemberLogin(incoming, password)) {
        return { ok: false };
      }
    }

    // 2. Unwrap DEK and verify AES-256-GCM integrity of incoming ledger in memory
    const incomingDek =
      role === 'admin'
        ? unwrapDekWithSecret(incoming.wrappedDekAdmin, password)
        : unwrapDekWithSecret(incoming.wrappedDekMember, password);
    if (!incomingDek) return { ok: false };

    const incomingCore = decryptLedgerPayload(incoming.encryptedLedger, incomingDek);
    if (!incomingCore) return { ok: false };

    // 3. Check for existing local record by ID or colliding apartment code
    const existingById = hasOwn(this.storedApartments, incoming.id)
      ? this.storedApartments[incoming.id]
      : null;
    const existingByCode = Object.values(this.storedApartments).find(
      (apt) => apt.code.toUpperCase() === incoming.code && apt.id !== incoming.id
    );
    if (existingByCode) {
      // Block apartment code hijacking against a different local apartment
      return { ok: false, rejectedOverwrite: true };
    }

    if (existingById) {
      // Cryptographic DEK-continuity proof: incomingDek MUST decrypt existingById's
      // AES-256-GCM ledger ciphertext. Because an apartment's 256-bit DEK never changes
      // across ledger edits or password rotations, forged cloudRecords cannot pass this check.
      const existingCheck = decryptLedgerPayload(existingById.encryptedLedger, incomingDek);
      if (!existingCheck) {
        return { ok: false, rejectedOverwrite: true };
      }

      const incomingUpdated = incoming.encryptedLedger.updatedAt || '';
      const existingUpdated = existingById.encryptedLedger.updatedAt || '';
      const incomingPwTime =
        (incoming.auth.adminPasswordUpdatedAt || '') >
        (incoming.auth.memberPasswordUpdatedAt || '')
          ? incoming.auth.adminPasswordUpdatedAt || ''
          : incoming.auth.memberPasswordUpdatedAt || '';
      const existingPwTime =
        (existingById.auth.adminPasswordUpdatedAt || '') >
        (existingById.auth.memberPasswordUpdatedAt || '')
          ? existingById.auth.adminPasswordUpdatedAt || ''
          : existingById.auth.memberPasswordUpdatedAt || '';

      const shouldReplace =
        incomingUpdated > existingUpdated || incomingPwTime > existingPwTime;

      if (shouldReplace) {
        const merged: StoredApartmentRecord = {
          ...incoming,
          wrappedDekAdmin: incoming.wrappedDekAdmin ?? existingById.wrappedDekAdmin,
          wrappedDekMember: incoming.wrappedDekMember ?? existingById.wrappedDekMember,
          wrappedDekEnvAdmin: existingById.wrappedDekEnvAdmin,
          wrappedDekEnv: existingById.wrappedDekEnv,
        };
        this.storedApartments[incoming.id] = merged;
        const entry: ApartmentVaultEntry = {
          id: merged.id,
          code: merged.code,
          createdAt: merged.createdAt,
          ...incomingCore,
          auth: merged.auth,
        };
        this.unlockedCache.set(merged.id, { dek: incomingDek, entry });
        this.writeVaultFile();
        this.syncStoredToSupabase(merged, 'cloud_migrate');
        return { ok: true, apartment: entry };
      }

      // Local copy is newer or equal; return unlocked local copy
      const localEntry: ApartmentVaultEntry = {
        id: existingById.id,
        code: existingById.code,
        createdAt: existingById.createdAt,
        ...existingCheck,
        auth: existingById.auth,
      };
      this.unlockedCache.set(existingById.id, { dek: incomingDek, entry: localEntry });
      return { ok: true, apartment: localEntry };
    }

    // 4. Hydrating a cloud-saved apartment not yet present on this server instance
    if (this.getApartmentCount() >= MAX_STORED_APARTMENTS) {
      return { ok: false };
    }

    const envKey = getEnvEncryptionKey();
    const envAdmin = getEnvAdminPasscode();
    const stored: StoredApartmentRecord = {
      ...incoming,
      wrappedDekEnvAdmin: envAdmin ? wrapDekWithSecret(incomingDek, envAdmin, true) : null,
      wrappedDekEnv: envKey ? wrapDekWithSecret(incomingDek, envKey, false) : null,
    };
    const entry: ApartmentVaultEntry = {
      id: stored.id,
      code: stored.code,
      createdAt: stored.createdAt,
      ...incomingCore,
      auth: stored.auth,
    };
    this.storedApartments[stored.id] = stored;
    this.unlockedCache.set(stored.id, { dek: incomingDek, entry });
    this.writeVaultFile();
    this.syncStoredToSupabase(stored, 'cloud_migrate');
    return { ok: true, apartment: entry };
  }

  public registerApartment(params: {
    buildingName: string;
    code: string;
    adminPassword: string;
    memberPassword: string;
    includeNovExpenses: boolean;
  }): ApartmentVaultEntry {
    const id = `apt-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const seed = createSeedData();
    const dek = crypto.randomBytes(32);

    const core: VaultCoreData = {
      settings: {
        ...seed.settings,
        buildingName: params.buildingName,
        openingCorpus: params.includeNovExpenses ? seed.settings.openingCorpus : 0,
      },
      units: [],
      payments: [],
      expenses: params.includeNovExpenses ? seed.expenses : [],
      corpusTransactions: [],
      waterReadings: [],
    };

    const auth: AuthCredentials = {
      adminPasswordHash: hashPassword(params.adminPassword),
      memberPasswordHash: hashPassword(params.memberPassword),
      adminPasswordUpdatedAt: now,
      memberPasswordUpdatedAt: now,
      adminTokenVersion: 1,
      memberTokenVersion: 1,
    };

    const entry: ApartmentVaultEntry = {
      id,
      code: params.code.toUpperCase(),
      createdAt: now,
      ...core,
      auth,
    };

    const envKey = getEnvEncryptionKey();
    const envAdmin = getEnvAdminPasscode();

    const stored: StoredApartmentRecord = {
      id: entry.id,
      code: entry.code,
      buildingName: params.buildingName,
      createdAt: now,
      auth,
      wrappedDekAdmin: wrapDekWithSecret(dek, params.adminPassword, true),
      wrappedDekMember: wrapDekWithSecret(dek, params.memberPassword, true),
      wrappedDekEnvAdmin: envAdmin ? wrapDekWithSecret(dek, envAdmin, true) : null,
      wrappedDekEnv: envKey ? wrapDekWithSecret(dek, envKey, false) : null,
      encryptedLedger: encryptLedgerPayload(core, dek),
    };

    this.storedApartments[id] = stored;
    this.unlockedCache.set(id, { dek, entry });
    this.writeVaultFile();
    this.syncStoredToSupabase(stored, 'register');
    return entry;
  }

  public isEnvAdminConfigured(): boolean {
    return Boolean(getEnvAdminPasscode());
  }

  public verifyAdminLogin(apartment: { auth: AuthCredentials }, password: string): boolean {
    const envPass = getEnvAdminPasscode();
    if (envPass && timingSafeEqualString(password, envPass)) {
      return true;
    }
    return verifyPassword(password, apartment.auth.adminPasswordHash);
  }

  public verifyMemberLogin(apartment: { auth: AuthCredentials }, password: string): boolean {
    return verifyPassword(password, apartment.auth.memberPasswordHash);
  }

  private resolveDekForLogin(
    stored: StoredApartmentRecord,
    role: UserRole,
    password: string
  ): Buffer | null {
    const cached = this.unlockedCache.get(stored.id);
    if (cached) return cached.dek;

    let dek: Buffer | null = null;
    let shouldPersistUpgrade = false;

    if (role === 'admin') {
      const envPass = getEnvAdminPasscode();
      const isEnvOverride = Boolean(envPass && timingSafeEqualString(password, envPass));
      if (isEnvOverride) {
        dek = unwrapDekWithSecret(stored.wrappedDekEnvAdmin, envPass);
      }
      if (!dek) {
        dek = unwrapDekWithSecret(stored.wrappedDekAdmin, password);
        if (dek && stored.wrappedDekAdmin?.pepperMode === 'none' && getEnvEncryptionKey()) {
          stored.wrappedDekAdmin = wrapDekWithSecret(dek, password, true);
          shouldPersistUpgrade = true;
        }
      }
    } else {
      dek = unwrapDekWithSecret(stored.wrappedDekMember, password);
      if (dek && stored.wrappedDekMember?.pepperMode === 'none' && getEnvEncryptionKey()) {
        stored.wrappedDekMember = wrapDekWithSecret(dek, password, true);
        shouldPersistUpgrade = true;
      }
    }

    // Fallback to DATA_ENCRYPTION_KEY wrapper (e.g. migrated v2 apartments or env-override admin)
    if (!dek && stored.wrappedDekEnv && getEnvEncryptionKey()) {
      dek = unwrapDekWithSecret(stored.wrappedDekEnv, getEnvEncryptionKey());
      if (dek) {
        if (role === 'admin' && !stored.wrappedDekAdmin) {
          stored.wrappedDekAdmin = wrapDekWithSecret(dek, password, true);
          shouldPersistUpgrade = true;
        } else if (role === 'member' && !stored.wrappedDekMember) {
          stored.wrappedDekMember = wrapDekWithSecret(dek, password, true);
          shouldPersistUpgrade = true;
        }
      }
    }

    if (dek && shouldPersistUpgrade) {
      this.writeVaultFile();
    }

    return dek;
  }

  public authenticateAndUnlock(
    identifier: string,
    role: UserRole,
    password: string,
    cloudRecord?: unknown
  ):
    | { ok: true; apartment: ApartmentVaultEntry }
    | { ok: false; status: number; error: string } {
    if (cloudRecord !== undefined && cloudRecord !== null) {
      const cloudResult = this.tryAuthenticateCloudRecord(cloudRecord, role, password);
      if (cloudResult.ok) {
        return { ok: true, apartment: cloudResult.apartment };
      }
      if (cloudResult.rejectedOverwrite) {
        return {
          ok: false,
          status: 401,
          error: 'Cloud apartment record could not be verified against the existing encrypted vault.',
        };
      }
    }

    const stored = this.findStoredApartmentByIdentifier(identifier);
    if (!stored) {
      return {
        ok: false,
        status: 401,
        error: 'Apartment not found or password is incorrect.',
      };
    }

    if (role === 'admin') {
      if (!this.verifyAdminLogin(stored, password)) {
        return {
          ok: false,
          status: 401,
          error: 'Incorrect admin password for this apartment.',
        };
      }
    } else {
      if (!stored.auth.memberPasswordHash) {
        return {
          ok: false,
          status: 403,
          error: 'The apartment admin has not set a shared member password yet.',
        };
      }
      if (!this.verifyMemberLogin(stored, password)) {
        return {
          ok: false,
          status: 401,
          error: 'Incorrect shared member password for this apartment.',
        };
      }
    }

    const existing = this.unlockedCache.get(stored.id);
    if (existing) {
      return { ok: true, apartment: existing.entry };
    }

    const dek = this.resolveDekForLogin(stored, role, password);
    if (!dek) {
      return {
        ok: false,
        status: 500,
        error:
          'Unable to unlock this apartment vault. Ensure the original encryption secret or password is used.',
      };
    }

    const core = decryptLedgerPayload(stored.encryptedLedger, dek);
    if (!core) {
      return {
        ok: false,
        status: 500,
        error: 'Encrypted apartment data could not be verified.',
      };
    }

    const entry: ApartmentVaultEntry = {
      id: stored.id,
      code: stored.code,
      createdAt: stored.createdAt,
      ...core,
      auth: stored.auth,
    };

    this.unlockedCache.set(stored.id, { dek, entry });
    return { ok: true, apartment: entry };
  }

  public getUnlockedApartment(id: string): ApartmentVaultEntry | null {
    const cached = this.unlockedCache.get(id);
    if (cached) return cached.entry;

    if (!hasOwn(this.storedApartments, id)) return null;
    const stored = this.storedApartments[id];
    if (!stored) return null;

    // Auto-unlock if DATA_ENCRYPTION_KEY is configured and wrappedDekEnv is available
    const envKey = getEnvEncryptionKey();
    if (envKey && stored.wrappedDekEnv) {
      const dek = unwrapDekWithSecret(stored.wrappedDekEnv, envKey);
      if (dek) {
        const core = decryptLedgerPayload(stored.encryptedLedger, dek);
        if (core) {
          const entry: ApartmentVaultEntry = {
            id: stored.id,
            code: stored.code,
            createdAt: stored.createdAt,
            ...core,
            auth: stored.auth,
          };
          this.unlockedCache.set(id, { dek, entry });
          return entry;
        }
      }
    }

    return null;
  }

  public updateApartmentPasswords(
    apartmentId: string,
    updates: { newAdminPassword?: string; newMemberPassword?: string }
  ): void {
    const unlocked = this.unlockedCache.get(apartmentId);
    const stored = this.storedApartments[apartmentId];
    if (!unlocked || !stored) return;

    const now = new Date().toISOString();

    if (updates.newMemberPassword) {
      unlocked.entry.auth.memberPasswordHash = hashPassword(updates.newMemberPassword);
      unlocked.entry.auth.memberPasswordUpdatedAt = now;
      unlocked.entry.auth.memberTokenVersion += 1;
      stored.wrappedDekMember = wrapDekWithSecret(
        unlocked.dek,
        updates.newMemberPassword,
        true
      );
    }

    if (updates.newAdminPassword) {
      unlocked.entry.auth.adminPasswordHash = hashPassword(updates.newAdminPassword);
      unlocked.entry.auth.adminPasswordUpdatedAt = now;
      unlocked.entry.auth.adminTokenVersion += 1;
      stored.wrappedDekAdmin = wrapDekWithSecret(
        unlocked.dek,
        updates.newAdminPassword,
        true
      );
    }

    stored.auth = unlocked.entry.auth;
    this.persist(apartmentId);
  }

  public getSecurityMetadata(apartment: ApartmentVaultEntry): SecurityMetadata {
    return {
      algorithm: 'AES-256-GCM',
      keySource: this.getKeySource(),
      lastEncryptedAt: this.lastEncryptedAt,
      memberPasswordUpdatedAt: apartment.auth.memberPasswordUpdatedAt,
      adminPasswordUpdatedAt: apartment.auth.adminPasswordUpdatedAt,
      envAdminOverride: this.isEnvAdminConfigured(),
      memberPasswordConfigured: Boolean(apartment.auth.memberPasswordHash),
      encryptedBytes: this.encryptedBytes,
    };
  }

  public toPublicDataset(apartment: ApartmentVaultEntry): LedgerDataset {
    return {
      apartmentId: apartment.id,
      apartmentCode: apartment.code,
      settings: apartment.settings,
      units: apartment.units,
      payments: apartment.payments,
      expenses: apartment.expenses,
      corpusTransactions: apartment.corpusTransactions ?? [],
      waterReadings: apartment.waterReadings ?? [],
      security: this.getSecurityMetadata(apartment),
    };
  }
}
