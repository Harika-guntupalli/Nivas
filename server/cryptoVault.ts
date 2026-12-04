import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ApartmentSummary,
  LedgerDataset,
  SecurityMetadata,
  SessionPayload,
  UserRole,
} from '../src/types/ledger.ts';
import { createSeedData, type VaultCoreData } from './seedData.ts';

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

export interface MultiApartmentVaultState {
  apartments: Record<string, ApartmentVaultEntry>;
}

interface EncryptedEnvelope {
  version: number;
  algorithm: 'aes-256-gcm';
  keySource: 'env' | 'ephemeral';
  salt: string;
  iv: string;
  tag: string;
  ciphertext: string;
  updatedAt: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const VAULT_FILE = path.resolve(DATA_DIR, 'apartment_vault.enc');

// Session signing key stays strictly in memory if SESSION_SECRET is unset
const SESSION_SIGNING_KEY = process.env.SESSION_SECRET?.trim()
  ? crypto.createHash('sha256').update(process.env.SESSION_SECRET.trim()).digest()
  : crypto.randomBytes(32);

// Ephemeral AES-256 key fallback when DATA_ENCRYPTION_KEY is not yet configured in environment
const EPHEMERAL_VAULT_KEY = crypto.randomBytes(32);

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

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

interface InternalTokenClaims extends SessionPayload {
  tv: number;
}

export function signSessionToken(
  apartment: ApartmentVaultEntry,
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
  apartments: Record<string, ApartmentVaultEntry>
): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [payloadB64, signatureB64] = token.split('.');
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
      buildingName: apartment.settings.buildingName,
      issuedAt: claims.issuedAt,
      expiresAt: claims.expiresAt,
    };
  } catch {
    return null;
  }
}

export class EncryptedLedgerVault {
  private state: MultiApartmentVaultState;
  private lastEncryptedAt: string;
  private encryptedBytes: number;
  private keySource: 'env' | 'ephemeral';

  constructor() {
    this.keySource = process.env.DATA_ENCRYPTION_KEY?.trim() ? 'env' : 'ephemeral';
    this.lastEncryptedAt = new Date().toISOString();
    this.encryptedBytes = 0;
    this.state = this.loadOrInitialize();
  }

  private deriveKey(saltHex: string, keySource: 'env' | 'ephemeral'): Buffer {
    const envPassphrase = process.env.DATA_ENCRYPTION_KEY?.trim();
    if (keySource === 'env' && envPassphrase) {
      return crypto.scryptSync(envPassphrase, saltHex, 32, {
        N: SCRYPT_N,
        r: SCRYPT_R,
        p: SCRYPT_P,
      });
    }
    return EPHEMERAL_VAULT_KEY;
  }

  private createFreshState(): MultiApartmentVaultState {
    return { apartments: {} };
  }

  private loadOrInitialize(): MultiApartmentVaultState {
    if (fs.existsSync(VAULT_FILE)) {
      try {
        const raw = fs.readFileSync(VAULT_FILE, 'utf8');
        const envelope = JSON.parse(raw) as EncryptedEnvelope;
        if (
          envelope.version === 2 &&
          envelope.algorithm === 'aes-256-gcm' &&
          envelope.keySource === this.keySource &&
          typeof envelope.iv === 'string' &&
          typeof envelope.tag === 'string' &&
          typeof envelope.ciphertext === 'string'
        ) {
          const key = this.deriveKey(envelope.salt, envelope.keySource);
          const decipher = crypto.createDecipheriv(
            'aes-256-gcm',
            key,
            Buffer.from(envelope.iv, 'hex')
          );
          decipher.setAuthTag(Buffer.from(envelope.tag, 'hex'));
          const decrypted = Buffer.concat([
            decipher.update(Buffer.from(envelope.ciphertext, 'hex')),
            decipher.final(),
          ]).toString('utf8');
          const parsed = JSON.parse(decrypted) as MultiApartmentVaultState;
          if (parsed && typeof parsed.apartments === 'object' && parsed.apartments !== null) {
            this.lastEncryptedAt = envelope.updatedAt || new Date().toISOString();
            this.encryptedBytes = Buffer.byteLength(raw, 'utf8');
            return parsed;
          }
        }
      } catch {
        // Re-initialize fresh encrypted vault if key changed across dev restarts
      }
    }

    const fresh = this.createFreshState();
    this.state = fresh;
    this.persist();
    return fresh;
  }

  public persist(): void {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const salt = crypto.randomBytes(16).toString('hex');
    const iv = crypto.randomBytes(12);
    const key = this.deriveKey(salt, this.keySource);

    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const plaintext = Buffer.from(JSON.stringify(this.state), 'utf8');
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();
    const updatedAt = new Date().toISOString();

    const envelope: EncryptedEnvelope = {
      version: 2,
      algorithm: 'aes-256-gcm',
      keySource: this.keySource,
      salt,
      iv: iv.toString('hex'),
      tag: authTag.toString('hex'),
      ciphertext: ciphertext.toString('hex'),
      updatedAt,
    };

    const serialized = JSON.stringify(envelope, null, 2);
    const tmpPath = `${VAULT_FILE}.tmp.${process.pid}`;
    fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, VAULT_FILE);

    this.lastEncryptedAt = updatedAt;
    this.encryptedBytes = Buffer.byteLength(serialized, 'utf8');
  }

  public getApartmentsMap(): Record<string, ApartmentVaultEntry> {
    return this.state.apartments;
  }

  public listApartmentSummaries(): ApartmentSummary[] {
    return Object.values(this.state.apartments)
      .sort((a, b) => a.settings.buildingName.localeCompare(b.settings.buildingName))
      .map((apt) => ({
        id: apt.id,
        code: apt.code,
        buildingName: apt.settings.buildingName,
        memberPasswordConfigured: Boolean(apt.auth.memberPasswordHash),
      }));
  }

  public getApartmentById(id: string): ApartmentVaultEntry | null {
    return this.state.apartments[id] ?? null;
  }

  public findApartmentByIdentifier(identifier: string): ApartmentVaultEntry | null {
    const trimmed = identifier.trim();
    if (!trimmed) return null;
    if (this.state.apartments[trimmed]) return this.state.apartments[trimmed];
    const lower = trimmed.toLowerCase();
    return (
      Object.values(this.state.apartments).find(
        (apt) =>
          apt.code.toLowerCase() === lower ||
          apt.settings.buildingName.toLowerCase() === lower
      ) ?? null
    );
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

    const entry: ApartmentVaultEntry = {
      id,
      code: params.code.toUpperCase(),
      createdAt: now,
      settings: {
        ...seed.settings,
        buildingName: params.buildingName,
        openingCorpus: params.includeNovExpenses ? seed.settings.openingCorpus : 0,
      },
      units: [],
      payments: [],
      expenses: params.includeNovExpenses ? seed.expenses : [],
      auth: {
        adminPasswordHash: hashPassword(params.adminPassword),
        memberPasswordHash: hashPassword(params.memberPassword),
        adminPasswordUpdatedAt: now,
        memberPasswordUpdatedAt: now,
        adminTokenVersion: 1,
        memberTokenVersion: 1,
      },
    };

    this.state.apartments[id] = entry;
    this.persist();
    return entry;
  }

  public isEnvAdminConfigured(): boolean {
    return Boolean(process.env.ADMIN_PASSCODE?.trim());
  }

  public verifyAdminLogin(apartment: ApartmentVaultEntry, password: string): boolean {
    const envPass = process.env.ADMIN_PASSCODE?.trim();
    if (envPass && timingSafeEqualString(password, envPass)) {
      return true;
    }
    return verifyPassword(password, apartment.auth.adminPasswordHash);
  }

  public verifyMemberLogin(apartment: ApartmentVaultEntry, password: string): boolean {
    return verifyPassword(password, apartment.auth.memberPasswordHash);
  }

  public getSecurityMetadata(apartment: ApartmentVaultEntry): SecurityMetadata {
    return {
      algorithm: 'AES-256-GCM',
      keySource: this.keySource,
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
      security: this.getSecurityMetadata(apartment),
    };
  }
}
