export type UserRole = 'admin' | 'member';

export type OccupancyType = 'owner' | 'tenant' | 'vacant';

export type PaymentStatus = 'paid' | 'partial' | 'pending';

export type PaymentMode = 'UPI' | 'Bank Transfer' | 'Cash' | 'Cheque';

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

export interface BuildingSettings {
  buildingName: string;
  address: string;
  defaultMonthlyFee: number;
  openingCorpus: number;
  footerNote: string;
}

export interface SecurityMetadata {
  algorithm: string;
  keySource: 'env' | 'ephemeral';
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
  memberPasswordConfigured: boolean;
}

export interface LedgerDataset {
  apartmentId: string;
  apartmentCode: string;
  settings: BuildingSettings;
  units: UnitRecord[];
  payments: PaymentRecord[];
  expenses: ExpenseRecord[];
  security: SecurityMetadata;
}

export interface AuthStatusResponse {
  initialized: boolean;
  apartments: ApartmentSummary[];
  envAdminConfigured: boolean;
}

export interface SessionPayload {
  apartmentId: string;
  apartmentCode: string;
  role: UserRole;
  buildingName: string;
  issuedAt: number;
  expiresAt: number;
}
