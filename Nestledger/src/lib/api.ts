import type {
  AuthStatusResponse,
  BuildingSettings,
  CorpusTransactionRecord,
  EncryptedApartmentEnvelope,
  ExpenseRecord,
  LedgerDataset,
  PaymentRecord,
  SecurityMetadata,
  SessionPayload,
  SupabaseMigrationResponse,
  UnitRecord,
  UserRole,
  WaterReadingRecord,
} from '../types/ledger';

export class ApiError extends Error {
  public readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function requestJson<T>(
  url: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const res = await fetch(url, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const errMsg =
      data &&
      typeof data === 'object' &&
      'error' in data &&
      typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${res.status})`;
    throw new ApiError(errMsg, res.status);
  }

  return data as T;
}

export const api = {
  getAuthStatus(): Promise<AuthStatusResponse> {
    return requestJson<AuthStatusResponse>('/api/auth/status');
  },

  getCurrentVaultRecord(token: string): Promise<{ record: EncryptedApartmentEnvelope }> {
    return requestJson<{ record: EncryptedApartmentEnvelope }>('/api/vault/current-record', {
      token,
    });
  },

  migrateFirebaseToSupabase(
    token: string,
    payload: { firebaseRecords: EncryptedApartmentEnvelope[]; ownerUid?: string }
  ): Promise<SupabaseMigrationResponse> {
    return requestJson<SupabaseMigrationResponse>('/api/migrate/firebase-to-supabase', {
      method: 'POST',
      token,
      body: payload,
    });
  },

  registerApartment(payload: {
    buildingName: string;
    apartmentCode: string;
    adminPassword: string;
    memberPassword: string;
    includeNovExpenses: boolean;
  }): Promise<{
    token: string;
    session: SessionPayload;
    encryptedRecord: EncryptedApartmentEnvelope | null;
  }> {
    return requestJson('/api/auth/register-apartment', { method: 'POST', body: payload });
  },

  login(payload: {
    apartmentIdentifier: string;
    role: UserRole;
    password: string;
    cloudRecord?: EncryptedApartmentEnvelope | null;
  }): Promise<{ token: string; session: SessionPayload }> {
    return requestJson('/api/auth/login', { method: 'POST', body: payload });
  },

  logout(token: string): Promise<{ ok: boolean }> {
    return requestJson('/api/auth/logout', { method: 'POST', token });
  },

  getLedger(token: string): Promise<LedgerDataset> {
    return requestJson<LedgerDataset>('/api/ledger', { token });
  },

  updateSettings(
    token: string,
    settings: BuildingSettings
  ): Promise<{
    settings: BuildingSettings;
    security: SecurityMetadata;
    encryptedRecord: EncryptedApartmentEnvelope | null;
  }> {
    return requestJson('/api/settings', { method: 'PUT', token, body: settings });
  },

  updatePasswords(
    token: string,
    payload: { memberPassword?: string; adminPassword?: string; currentAdminPassword?: string }
  ): Promise<{
    ok: boolean;
    security: SecurityMetadata;
    token: string | null;
    session: SessionPayload | null;
    encryptedRecord: EncryptedApartmentEnvelope | null;
  }> {
    return requestJson('/api/auth/passwords', { method: 'PUT', token, body: payload });
  },

  createUnit(
    token: string,
    unit: Omit<UnitRecord, 'id' | 'updatedAt'>
  ): Promise<{
    unit: UnitRecord;
    security: SecurityMetadata;
    encryptedRecord: EncryptedApartmentEnvelope | null;
  }> {
    return requestJson('/api/units', { method: 'POST', token, body: unit });
  },

  updateUnit(
    token: string,
    id: string,
    unit: Omit<UnitRecord, 'id' | 'updatedAt'>
  ): Promise<{
    unit: UnitRecord;
    security: SecurityMetadata;
    encryptedRecord: EncryptedApartmentEnvelope | null;
  }> {
    return requestJson(`/api/units/${encodeURIComponent(id)}`, {
      method: 'PUT',
      token,
      body: unit,
    });
  },

  deleteUnit(
    token: string,
    id: string,
    deletePayments = false
  ): Promise<{
    deletedId: string;
    security: SecurityMetadata;
    encryptedRecord: EncryptedApartmentEnvelope | null;
  }> {
    const qs = deletePayments ? '?deletePayments=true' : '';
    return requestJson(`/api/units/${encodeURIComponent(id)}${qs}`, {
      method: 'DELETE',
      token,
    });
  },

  createPayment(
    token: string,
    payment: Omit<PaymentRecord, 'id' | 'flatNumber' | 'updatedAt'>
  ): Promise<{
    payment: PaymentRecord;
    security: SecurityMetadata;
    encryptedRecord: EncryptedApartmentEnvelope | null;
  }> {
    return requestJson('/api/payments', { method: 'POST', token, body: payment });
  },

  updatePayment(
    token: string,
    id: string,
    payment: Omit<PaymentRecord, 'id' | 'unitId' | 'flatNumber' | 'updatedAt'>
  ): Promise<{
    payment: PaymentRecord;
    security: SecurityMetadata;
    encryptedRecord: EncryptedApartmentEnvelope | null;
  }> {
    return requestJson(`/api/payments/${encodeURIComponent(id)}`, {
      method: 'PUT',
      token,
      body: payment,
    });
  },

  deletePayment(
    token: string,
    id: string
  ): Promise<{
    deletedId: string;
    security: SecurityMetadata;
    encryptedRecord: EncryptedApartmentEnvelope | null;
  }> {
    return requestJson(`/api/payments/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      token,
    });
  },

  generateMonthDues(
    token: string,
    month: string
  ): Promise<{
    createdCount: number;
    payments: PaymentRecord[];
    security: SecurityMetadata;
    encryptedRecord: EncryptedApartmentEnvelope | null;
  }> {
    return requestJson('/api/payments/generate-month', {
      method: 'POST',
      token,
      body: { month },
    });
  },

  createExpense(
    token: string,
    expense: Omit<ExpenseRecord, 'id' | 'updatedAt'>
  ): Promise<{
    expense: ExpenseRecord;
    security: SecurityMetadata;
    encryptedRecord: EncryptedApartmentEnvelope | null;
  }> {
    return requestJson('/api/expenses', { method: 'POST', token, body: expense });
  },

  updateExpense(
    token: string,
    id: string,
    expense: Omit<ExpenseRecord, 'id' | 'updatedAt'>
  ): Promise<{
    expense: ExpenseRecord;
    security: SecurityMetadata;
    encryptedRecord: EncryptedApartmentEnvelope | null;
  }> {
    return requestJson(`/api/expenses/${encodeURIComponent(id)}`, {
      method: 'PUT',
      token,
      body: expense,
    });
  },

  deleteExpense(
    token: string,
    id: string
  ): Promise<{
    deletedId: string;
    security: SecurityMetadata;
    encryptedRecord: EncryptedApartmentEnvelope | null;
  }> {
    return requestJson(`/api/expenses/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      token,
    });
  },

  copyRecurringExpenses(
    token: string,
    sourceMonth: string,
    targetMonth: string
  ): Promise<{
    createdCount: number;
    expenses: ExpenseRecord[];
    security: SecurityMetadata;
    encryptedRecord: EncryptedApartmentEnvelope | null;
  }> {
    return requestJson('/api/expenses/copy-recurring', {
      method: 'POST',
      token,
      body: { sourceMonth, targetMonth },
    });
  },

  createCorpusTransaction(
    token: string,
    tx: Omit<CorpusTransactionRecord, 'id' | 'updatedAt'>
  ): Promise<{
    transaction: CorpusTransactionRecord;
    security: SecurityMetadata;
    encryptedRecord: EncryptedApartmentEnvelope | null;
  }> {
    return requestJson('/api/corpus', { method: 'POST', token, body: tx });
  },

  updateCorpusTransaction(
    token: string,
    id: string,
    tx: Omit<CorpusTransactionRecord, 'id' | 'updatedAt'>
  ): Promise<{
    transaction: CorpusTransactionRecord;
    security: SecurityMetadata;
    encryptedRecord: EncryptedApartmentEnvelope | null;
  }> {
    return requestJson(`/api/corpus/${encodeURIComponent(id)}`, {
      method: 'PUT',
      token,
      body: tx,
    });
  },

  deleteCorpusTransaction(
    token: string,
    id: string
  ): Promise<{
    deletedId: string;
    security: SecurityMetadata;
    encryptedRecord: EncryptedApartmentEnvelope | null;
  }> {
    return requestJson(`/api/corpus/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      token,
    });
  },

  createWaterReading(
    token: string,
    reading: Omit<WaterReadingRecord, 'id' | 'flatNumber' | 'updatedAt'>
  ): Promise<{
    reading: WaterReadingRecord;
    security: SecurityMetadata;
    encryptedRecord: EncryptedApartmentEnvelope | null;
  }> {
    return requestJson('/api/water-readings', { method: 'POST', token, body: reading });
  },

  updateWaterReading(
    token: string,
    id: string,
    reading: Omit<WaterReadingRecord, 'id' | 'flatNumber' | 'updatedAt'>
  ): Promise<{
    reading: WaterReadingRecord;
    security: SecurityMetadata;
    encryptedRecord: EncryptedApartmentEnvelope | null;
  }> {
    return requestJson(`/api/water-readings/${encodeURIComponent(id)}`, {
      method: 'PUT',
      token,
      body: reading,
    });
  },

  deleteWaterReading(
    token: string,
    id: string
  ): Promise<{
    deletedId: string;
    security: SecurityMetadata;
    encryptedRecord: EncryptedApartmentEnvelope | null;
  }> {
    return requestJson(`/api/water-readings/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      token,
    });
  },

  carryForwardWaterReadings(
    token: string,
    sourceMonth: string,
    targetMonth: string
  ): Promise<{
    createdCount: number;
    readings: WaterReadingRecord[];
    security: SecurityMetadata;
    encryptedRecord: EncryptedApartmentEnvelope | null;
  }> {
    return requestJson('/api/water-readings/carry-forward', {
      method: 'POST',
      token,
      body: { sourceMonth, targetMonth },
    });
  },

  async downloadMonthlyCsv(token: string, month: string): Promise<void> {
    const res = await fetch(`/api/export/csv?month=${encodeURIComponent(month)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new ApiError('Failed to export CSV statement.', res.status);
    }
    const blob = await res.blob();
    triggerFileDownload(blob, `building-maintenance-${month}.csv`);
  },
};

export function triggerFileDownload(blob: Blob, filename: string): void {
  const safeFilename = filename.replace(/[^A-Za-z0-9._-]/g, '_') || 'download';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
