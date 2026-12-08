import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { StoredApartmentRecord } from './cryptoVault.ts';

export const DEFAULT_SUPABASE_PROJECT_REF = 'iixfeijnxpfpghcpazgo';
export const DEFAULT_SUPABASE_URL = `https://${DEFAULT_SUPABASE_PROJECT_REF}.supabase.co`;

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{4,64}$/;
const SAFE_CODE_REGEX = /^[A-Z0-9_-]{3,24}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type SupabaseAuditAction = 'register' | 'update' | 'password_rotate' | 'cloud_migrate';

interface SupabaseVaultRow {
  id: string;
  code: string;
  building_name: string;
  created_at: string;
  updated_at?: string;
  auth: StoredApartmentRecord['auth'];
  wrapped_dek_admin: StoredApartmentRecord['wrappedDekAdmin'];
  wrapped_dek_member: StoredApartmentRecord['wrappedDekMember'];
  wrapped_dek_env_admin: StoredApartmentRecord['wrappedDekEnvAdmin'];
  wrapped_dek_env: StoredApartmentRecord['wrappedDekEnv'];
  encrypted_ledger: StoredApartmentRecord['encryptedLedger'];
}

let cachedClient: SupabaseClient | null = null;
let cachedClientSignature = '';
let permissionBlockedSignature = '';
let permissionBlockedMessage = '';

type SupabaseKeyKind = 'missing' | 'service_role' | 'publishable_or_anon' | 'unknown';

function normalizeSupabaseUrl(raw: string | undefined): string {
  const candidate = (raw || '').trim() || DEFAULT_SUPABASE_URL;
  const withScheme = candidate.startsWith('http://') || candidate.startsWith('https://')
    ? candidate
    : `https://${candidate}.supabase.co`;

  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'https:') return DEFAULT_SUPABASE_URL;
    const host = parsed.hostname.toLowerCase();
    // Strictly allow only Supabase hosted project domains to prevent SSRF
    if (!host.endsWith('.supabase.co') && !host.endsWith('.supabase.in')) {
      return DEFAULT_SUPABASE_URL;
    }
    return `https://${host}`;
  } catch {
    return DEFAULT_SUPABASE_URL;
  }
}

export function getSupabaseUrl(): string {
  return normalizeSupabaseUrl(process.env.SUPABASE_URL);
}

function getServiceRoleKey(): string {
  return (
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    ''
  );
}

function classifySupabaseKey(key: string): SupabaseKeyKind {
  if (!key) return 'missing';
  if (key.startsWith('sb_secret_')) return 'service_role';
  if (key.startsWith('sb_publishable_')) return 'publishable_or_anon';

  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf8');
      const payload = JSON.parse(payloadJson) as { role?: unknown };
      if (payload.role === 'service_role') return 'service_role';
      if (payload.role === 'anon' || payload.role === 'authenticated') {
        return 'publishable_or_anon';
      }
    } catch {
      return 'unknown';
    }
  }
  return 'unknown';
}

function getConfigSignature(url: string, key: string): string {
  return `${url}:${key.length}:${key.slice(0, 6)}:${key.slice(-4)}`;
}

function isPermissionDeniedError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === '42501') return true;
  return typeof error.message === 'string' && /permission denied|row-level security/i.test(error.message);
}

export function getSupabaseConfigIssue(): string | null {
  const key = getServiceRoleKey();
  const kind = classifySupabaseKey(key);
  if (kind === 'publishable_or_anon') {
    return 'SUPABASE_SERVICE_ROLE_KEY is currently set to a publishable/anon key. Replace it in Settings -> Secrets with your Supabase Secret key (sb_secret_... or service_role JWT).';
  }
  const url = getSupabaseUrl();
  const sig = getConfigSignature(url, key);
  if (key && permissionBlockedSignature === sig && permissionBlockedMessage) {
    return permissionBlockedMessage;
  }
  return null;
}

export function isSupabaseConfigured(): boolean {
  const key = getServiceRoleKey();
  if (!key) return false;
  return classifySupabaseKey(key) !== 'publishable_or_anon';
}

function getSupabaseClient(forceRetry = false): SupabaseClient | null {
  const key = getServiceRoleKey();
  if (!key || classifySupabaseKey(key) === 'publishable_or_anon') return null;

  const url = getSupabaseUrl();
  const signature = getConfigSignature(url, key);
  if (!forceRetry && permissionBlockedSignature === signature) {
    return null;
  }

  if (!cachedClient || cachedClientSignature !== signature) {
    cachedClient = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    cachedClientSignature = signature;
    if (permissionBlockedSignature && permissionBlockedSignature !== signature) {
      permissionBlockedSignature = '';
      permissionBlockedMessage = '';
    }
  }
  return cachedClient;
}

function markPermissionBlocked(context: string): string {
  const key = getServiceRoleKey();
  const url = getSupabaseUrl();
  const signature = getConfigSignature(url, key);
  const message =
    'Supabase denied access to apartment_vaults. Ensure SUPABASE_SERVICE_ROLE_KEY uses the Supabase Secret (service_role) key and run supabase/migrations/20261208000002_grant_service_role_access.sql in your Supabase SQL Editor.';
  if (permissionBlockedSignature !== signature) {
    permissionBlockedSignature = signature;
    permissionBlockedMessage = message;
    console.info(`Supabase ${context} paused: ${message}`);
  }
  return message;
}

function rowToStoredRecord(row: SupabaseVaultRow): StoredApartmentRecord | null {
  if (
    !row ||
    typeof row.id !== 'string' ||
    !SAFE_ID_REGEX.test(row.id) ||
    FORBIDDEN_KEYS.has(row.id) ||
    typeof row.code !== 'string' ||
    !SAFE_CODE_REGEX.test(row.code.trim().toUpperCase()) ||
    typeof row.building_name !== 'string' ||
    !row.auth ||
    typeof row.auth !== 'object' ||
    !row.encrypted_ledger ||
    typeof row.encrypted_ledger !== 'object' ||
    row.encrypted_ledger.algorithm !== 'aes-256-gcm'
  ) {
    return null;
  }

  return {
    id: row.id,
    code: row.code.trim().toUpperCase(),
    buildingName: row.building_name.trim().slice(0, 120),
    createdAt:
      typeof row.created_at === 'string' && row.created_at.length >= 10
        ? row.created_at
        : new Date().toISOString(),
    auth: row.auth,
    wrappedDekAdmin: row.wrapped_dek_admin ?? null,
    wrappedDekMember: row.wrapped_dek_member ?? null,
    wrappedDekEnvAdmin: row.wrapped_dek_env_admin ?? null,
    wrappedDekEnv: row.wrapped_dek_env ?? null,
    encryptedLedger: row.encrypted_ledger,
  };
}

function storedRecordToRow(record: StoredApartmentRecord): SupabaseVaultRow {
  return {
    id: record.id,
    code: record.code.trim().toUpperCase(),
    building_name: record.buildingName.trim().slice(0, 120),
    created_at: record.createdAt || new Date().toISOString(),
    auth: record.auth,
    wrapped_dek_admin: record.wrappedDekAdmin ?? null,
    wrapped_dek_member: record.wrappedDekMember ?? null,
    wrapped_dek_env_admin: record.wrappedDekEnvAdmin ?? null,
    wrapped_dek_env: record.wrappedDekEnv ?? null,
    encrypted_ledger: record.encryptedLedger,
  };
}

export async function loadAllApartmentsFromSupabase(): Promise<StoredApartmentRecord[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from('apartment_vaults')
      .select(
        'id, code, building_name, created_at, updated_at, auth, wrapped_dek_admin, wrapped_dek_member, wrapped_dek_env_admin, wrapped_dek_env, encrypted_ledger'
      )
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      if (isPermissionDeniedError(error)) {
        markPermissionBlocked('vault load');
        return null;
      }
      console.info('Supabase vault load skipped:', error.message);
      return null;
    }

    const parsed: StoredApartmentRecord[] = [];
    for (const row of (data || []) as SupabaseVaultRow[]) {
      const rec = rowToStoredRecord(row);
      if (rec) parsed.push(rec);
    }
    return parsed;
  } catch (err) {
    console.info('Supabase vault load unavailable:', err instanceof Error ? err.message : 'unknown error');
    return null;
  }
}

export async function upsertApartmentToSupabase(
  record: StoredApartmentRecord,
  action: SupabaseAuditAction = 'update',
  options?: { forceRetry?: boolean }
): Promise<{ ok: boolean; error?: string }> {
  const configIssue = getSupabaseConfigIssue();
  const forceRetry = Boolean(options?.forceRetry);

  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      error: configIssue || 'Supabase service role key is not configured on the server.',
    };
  }

  const client = getSupabaseClient(forceRetry);
  if (!client) {
    return {
      ok: false,
      error: configIssue || 'Supabase sync is currently paused due to permissions.',
    };
  }

  try {
    const row = storedRecordToRow(record);
    const { error } = await client
      .from('apartment_vaults')
      .upsert(row, { onConflict: 'id' });

    if (error) {
      if (isPermissionDeniedError(error)) {
        const message = markPermissionBlocked('sync');
        return { ok: false, error: message };
      }
      console.info(`Supabase sync skipped for ${record.id}:`, error.message);
      return { ok: false, error: 'Unable to sync apartment vault to Supabase.' };
    }

    // Clear any previous permission block once an upsert succeeds
    permissionBlockedSignature = '';
    permissionBlockedMessage = '';

    // Best-effort migration/audit log entry
    await client
      .from('apartment_migration_log')
      .insert({ apartment_id: record.id, action })
      .then(() => undefined, () => undefined);

    return { ok: true };
  } catch (err) {
    console.info(
      `Supabase sync unavailable for ${record.id}:`,
      err instanceof Error ? err.message : 'unknown error'
    );
    return { ok: false, error: 'Unable to connect to Supabase.' };
  }
}
