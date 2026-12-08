export type UserRole = 'admin' | 'member';

export type OccupancyType = 'owner' | 'tenant' | 'vacant';

export type PaymentStatus = 'paid' | 'partial' | 'pending';

export type PaymentMode = 'UPI' | 'Bank Transfer' | 'Cash' | 'Cheque';

export type CorpusTransactionType = 'addition' | 'expense';

export const WATER_METER_UNITS = ['Units', 'KL', 'Liters'] as const;
export type WaterMeterUnit = (typeof WATER_METER_UNITS)[number];
export type WaterBillingMode = 'rate' | 'tanker_split';

export type ExpenseCategory =
  | 'Watchman & Staff'
  | 'Electricity / Power'
  | 'Water Tanker'
  | 'Sanitation & Garbage'
  | 'Common Area & Puja'
  | 'Repairs & Maintenance'
  | 'Other Utilities';

export const EXPENSE_CATEGORIES: readonly ExpenseCategory[] = [
  'Watchman & Staff',
  'Electricity / Power',
  'Water Tanker',
  'Sanitation & Garbage',
  'Common Area & Puja',
  'Repairs & Maintenance',
  'Other Utilities',
] as const;

export const PAYMENT_MODES: readonly PaymentMode[] = [
  'UPI',
  'Bank Transfer',
  'Cash',
  'Cheque',
] as const;

export const PAYMENT_STATUSES: readonly PaymentStatus[] = [
  'paid',
  'partial',
  'pending',
] as const;

export const OCCUPANCY_TYPES: readonly OccupancyType[] = [
  'owner',
  'tenant',
  'vacant',
] as const;

export interface UnitRecord {
  id: string;
  flatNumber: string;
  floor: number;
  monthlyMaintenance: number;
  occupancyType: OccupancyType;
  ownerName: string;
  ownerPhone: string;
  ownerEmail: string;
  tenantName: string;
  tenantPhone: string;
  tenantEmail: string;
  leaseStart: string;
  openingBalance: number;
  notes: string;
  updatedAt: string;
}

export interface PaymentRecord {
  id: string;
  unitId: string;
  flatNumber: string;
  month: string; // YYYY-MM
  dueAmount: number;
  paidAmount: number;
  status: PaymentStatus;
  paidDate: string; // YYYY-MM-DD or ''
  paymentMode: PaymentMode;
  paidByRole: 'owner' | 'tenant';
  payerName: string;
  receiptNo: string;
  notes: string;
  updatedAt: string;
}

export interface ExpenseRecord {
  id: string;
  month: string; // YYYY-MM
  title: string;
  category: ExpenseCategory;
  amount: number;
  date: string; // YYYY-MM-DD
  quantityNote: string;
  vendor: string;
  paymentMode: PaymentMode;
  isRecurring: boolean;
  notes: string;
  updatedAt: string;
}

export interface CorpusTransactionRecord {
  id: string;
  month: string; // YYYY-MM
  type: CorpusTransactionType; // 'addition' | 'expense'
  title: string;
  amount: number;
  date: string; // YYYY-MM-DD
  flatNumber: string;
  vendor: string;
  paymentMode: PaymentMode;
  notes: string;
  updatedAt: string;
}

export interface WaterReadingRecord {
  id: string;
  unitId: string;
  flatNumber: string;
  month: string; // YYYY-MM
  meterName: string;
  meterNumber: string;
  unitLabel: WaterMeterUnit;
  startReading: number;
  startDate: string; // YYYY-MM-DD
  endReading: number | null;
  endDate: string; // YYYY-MM-DD or ''
  notes: string;
  updatedAt: string;
}

export interface BuildingSettings {
  buildingName: string;
  address: string;
  defaultMonthlyFee: number;
  openingCorpus: number;
  footerNote: string;
  waterRatePerUnit?: number;
  waterBillingMode?: WaterBillingMode;
}

export interface SecurityMetadata {
  algorithm: string;
  keySource: 'env' | 'password-wrapped';
  lastEncryptedAt: string;
  memberPasswordUpdatedAt: string | null;
  adminPasswordUpdatedAt: string | null;
  envAdminOverride: boolean;
  memberPasswordConfigured: boolean;
  encryptedBytes: number;
}

export interface ApartmentSummary {
  id: string;
  code: string;
  buildingName: string;
  createdAt?: string;
  memberPasswordConfigured: boolean;
}

export interface LedgerDataset {
  apartmentId: string;
  apartmentCode: string;
  settings: BuildingSettings;
  units: UnitRecord[];
  payments: PaymentRecord[];
  expenses: ExpenseRecord[];
  corpusTransactions: CorpusTransactionRecord[];
  waterReadings: WaterReadingRecord[];
  security: SecurityMetadata;
}

export interface SupabaseStatusInfo {
  configured: boolean;
  projectId: string;
}

export interface SupabaseMigrationResponse {
  ok: boolean;
  projectId: string;
  migratedCount: number;
  updatedCount: number;
  skippedCount: number;
  apartments: Array<{
    code: string;
    buildingName: string;
    action: 'migrated' | 'updated' | 'skipped';
  }>;
  error?: string;
  schemaMissing?: boolean;
}

export interface AuthStatusResponse {
  initialized: boolean;
  apartments: ApartmentSummary[];
  envAdminConfigured: boolean;
  supabase?: SupabaseStatusInfo;
}

export interface SessionPayload {
  apartmentId: string;
  apartmentCode: string;
  role: UserRole;
  buildingName: string;
  issuedAt: number;
  expiresAt: number;
}

export interface WrappedKeyEnvelope {
  algorithm: 'aes-256-gcm';
  pepperMode: 'env' | 'none';
  salt: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

export interface EncryptedLedgerEnvelope {
  algorithm: 'aes-256-gcm';
  iv: string;
  tag: string;
  ciphertext: string;
  updatedAt: string;
}

export interface AuthEnvelopeBlock {
  adminPasswordHash: string | null;
  memberPasswordHash: string | null;
  adminPasswordUpdatedAt: string | null;
  memberPasswordUpdatedAt: string | null;
  adminTokenVersion: number;
  memberTokenVersion: number;
}

export interface EncryptedApartmentEnvelope {
  id: string;
  code: string;
  buildingName: string;
  createdAt: string;
  auth: AuthEnvelopeBlock;
  wrappedDekAdmin: WrappedKeyEnvelope | null;
  wrappedDekMember: WrappedKeyEnvelope | null;
  encryptedLedger: EncryptedLedgerEnvelope;
}
