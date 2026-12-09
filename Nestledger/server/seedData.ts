import type {
  BuildingSettings,
  CorpusTransactionRecord,
  ExpenseRecord,
  PaymentRecord,
  UnitRecord,
  WaterReadingRecord,
} from '../src/types/ledger.ts';

export interface VaultCoreData {
  settings: BuildingSettings;
  units: UnitRecord[];
  payments: PaymentRecord[];
  expenses: ExpenseRecord[];
  corpusTransactions: CorpusTransactionRecord[];
  waterReadings: WaterReadingRecord[];
}

export function createSeedData(): VaultCoreData {
  const now = '2026-11-30T18:00:00.000Z';

  const settings: BuildingSettings = {
    buildingName: 'Apartment Maintenance Association',
    address: 'All Members',
    defaultMonthlyFee: 2000,
    openingCorpus: 121408,
    footerNote: 'Prepared from monthly ledger · Please verify & share',
    waterRatePerUnit: 0,
    waterBillingMode: 'rate',
  };

  // Start with no pre-seeded demo flats, owner names, tenant names, or payments.
  // The apartment admin creates, edits, removes, and deletes flats and residents directly.
  const units: UnitRecord[] = [];
  const payments: PaymentRecord[] = [];

  // November 2026 building expenses matching the uploaded maintenance sheet (editable/deletable)
  const expenses: ExpenseRecord[] = [
    {
      id: 'exp-2026-11-watchman',
      month: '2026-11',
      title: 'Watchman',
      category: 'Watchman & Staff',
      amount: 10000,
      date: '2026-11-05',
      quantityNote: 'Monthly salary',
      vendor: '',
      paymentMode: 'Bank Transfer',
      isRecurring: true,
      notes: '',
      updatedAt: now,
    },
    {
      id: 'exp-2026-11-power',
      month: '2026-11',
      title: 'Power',
      category: 'Electricity / Power',
      amount: 3855,
      date: '2026-11-12',
      quantityNote: '',
      vendor: '',
      paymentMode: 'UPI',
      isRecurring: true,
      notes: '',
      updatedAt: now,
    },
    {
      id: 'exp-2026-11-water-2',
      month: '2026-11',
      title: 'Water Tanker (2 tankers)',
      category: 'Water Tanker',
      amount: 3000,
      date: '2026-11-10',
      quantityNote: '2 tankers',
      vendor: '',
      paymentMode: 'UPI',
      isRecurring: false,
      notes: '',
      updatedAt: now,
    },
    {
      id: 'exp-2026-11-water-5',
      month: '2026-11',
      title: 'Water Tanker (5 tankers)',
      category: 'Water Tanker',
      amount: 7500,
      date: '2026-11-22',
      quantityNote: '5 tankers',
      vendor: '',
      paymentMode: 'UPI',
      isRecurring: false,
      notes: '',
      updatedAt: now,
    },
    {
      id: 'exp-2026-11-flowers',
      month: '2026-11',
      title: 'Flowers + Oil',
      category: 'Common Area & Puja',
      amount: 1334,
      date: '2026-11-16',
      quantityNote: '',
      vendor: '',
      paymentMode: 'Cash',
      isRecurring: true,
      notes: '',
      updatedAt: now,
    },
    {
      id: 'exp-2026-11-garbage',
      month: '2026-11',
      title: 'Garbage',
      category: 'Sanitation & Garbage',
      amount: 800,
      date: '2026-11-28',
      quantityNote: '',
      vendor: '',
      paymentMode: 'Cash',
      isRecurring: true,
      notes: '',
      updatedAt: now,
    },
    {
      id: 'exp-2026-11-sump',
      month: '2026-11',
      title: 'Water Sump Cleaning',
      category: 'Repairs & Maintenance',
      amount: 1500,
      date: '2026-11-24',
      quantityNote: '',
      vendor: '',
      paymentMode: 'UPI',
      isRecurring: false,
      notes: '',
      updatedAt: now,
    },
  ];

  const corpusTransactions: CorpusTransactionRecord[] = [];
  const waterReadings: WaterReadingRecord[] = [];

  return { settings, units, payments, expenses, corpusTransactions, waterReadings };
}
