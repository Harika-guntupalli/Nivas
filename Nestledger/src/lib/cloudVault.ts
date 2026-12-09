import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { ApartmentSummary, EncryptedApartmentEnvelope } from '../types/ledger';
import { db, handleFirestoreError, OperationType } from './firebase';

const BOOTSTRAPPED_ADMIN_EMAIL = 'guntupalliravikumar1@gmail.com';
const CODE_PATTERN = /^[A-Z0-9_-]{3,24}$/;
const ID_PATTERN = /^[a-zA-Z0-9_-]{4,64}$/;

function isBootstrappedAdmin(user: User): boolean {
  return Boolean(user.emailVerified && user.email === BOOTSTRAPPED_ADMIN_EMAIL);
}

function normalizeIsoTimestamp(value: string | null | undefined, fallback: string): string {
  const trimmed = (value || '').trim().slice(0, 40);
  return trimmed.length >= 10 ? trimmed : fallback;
}

function sanitizeVaultPayloadForFirestore(
  user: User,
  record: EncryptedApartmentEnvelope
): Record<string, unknown> {
  const nowIso = new Date().toISOString();
  const safeCode = record.code.trim().toUpperCase().slice(0, 24);
  const safeName = record.buildingName.trim().slice(0, 120) || safeCode;

  if (!ID_PATTERN.test(record.id) || !CODE_PATTERN.test(safeCode)) {
    throw new Error('Invalid apartment identifier or code format.');
  }
  if (!record.wrappedDekAdmin || !record.wrappedDekMember) {
    throw new Error('Apartment encryption wrappers are required for cloud persistence.');
  }
  if (!record.auth.adminPasswordHash || !record.auth.memberPasswordHash) {
    throw new Error('Both admin and shared member password hashes must be configured.');
  }

  return {
    id: record.id,
    code: safeCode,
    buildingName: safeName,
    ownerUid: user.uid,
    createdAtIso: normalizeIsoTimestamp(record.createdAt, nowIso),
    auth: {
      adminPasswordHash: record.auth.adminPasswordHash.slice(0, 300),
      memberPasswordHash: record.auth.memberPasswordHash.slice(0, 300),
      adminPasswordUpdatedAt: normalizeIsoTimestamp(record.auth.adminPasswordUpdatedAt, nowIso),
      memberPasswordUpdatedAt: normalizeIsoTimestamp(record.auth.memberPasswordUpdatedAt, nowIso),
      adminTokenVersion: Math.max(1, Math.trunc(record.auth.adminTokenVersion || 1)),
      memberTokenVersion: Math.max(1, Math.trunc(record.auth.memberTokenVersion || 1)),
    },
    wrappedDekAdmin: {
      algorithm: 'aes-256-gcm',
      pepperMode: record.wrappedDekAdmin.pepperMode === 'env' ? 'env' : 'none',
      salt: record.wrappedDekAdmin.salt,
      iv: record.wrappedDekAdmin.iv,
      tag: record.wrappedDekAdmin.tag,
      ciphertext: record.wrappedDekAdmin.ciphertext,
    },
    wrappedDekMember: {
      algorithm: 'aes-256-gcm',
      pepperMode: record.wrappedDekMember.pepperMode === 'env' ? 'env' : 'none',
      salt: record.wrappedDekMember.salt,
      iv: record.wrappedDekMember.iv,
      tag: record.wrappedDekMember.tag,
      ciphertext: record.wrappedDekMember.ciphertext,
    },
    encryptedLedger: {
      algorithm: 'aes-256-gcm',
      iv: record.encryptedLedger.iv,
      tag: record.encryptedLedger.tag,
      ciphertext: record.encryptedLedger.ciphertext,
      updatedAt: normalizeIsoTimestamp(record.encryptedLedger.updatedAt, nowIso),
    },
  };
}

export async function listCloudApartments(user: User): Promise<ApartmentSummary[]> {
  const path = 'apartmentCodes';
  try {
    const q = isBootstrappedAdmin(user)
      ? query(collection(db, path), limit(50))
      : query(collection(db, path), where('ownerUid', '==', user.uid), limit(50));

    const snap = await getDocs(q);
    const list: ApartmentSummary[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      const createdAtDate =
        data.createdAt && typeof data.createdAt.toDate === 'function'
          ? (data.createdAt.toDate() as Date).toISOString()
          : undefined;
      list.push({
        id: String(data.apartmentId || ''),
        code: String(data.code || docSnap.id),
        buildingName: String(data.buildingName || docSnap.id),
        createdAt: createdAtDate,
        memberPasswordConfigured: Boolean(data.memberPasswordConfigured),
      });
    });

    return list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchCloudApartmentRecord(
  identifier: string
): Promise<EncryptedApartmentEnvelope | null> {
  const trimmed = identifier.trim();
  if (!trimmed) return null;

  let apartmentId: string | null = null;
  const upperCode = trimmed.toUpperCase();

  // If identifier looks like a direct apartmentId (apt-xxxxxxxx), check apartmentVaults first
  if (trimmed.startsWith('apt-') && ID_PATTERN.test(trimmed)) {
    apartmentId = trimmed;
  } else if (CODE_PATTERN.test(upperCode)) {
    const codePath = `apartmentCodes/${upperCode}`;
    try {
      const codeSnap = await getDoc(doc(db, 'apartmentCodes', upperCode));
      if (codeSnap.exists()) {
        const codeData = codeSnap.data();
        if (typeof codeData.apartmentId === 'string' && ID_PATTERN.test(codeData.apartmentId)) {
          apartmentId = codeData.apartmentId;
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, codePath);
    }
  }

  if (!apartmentId) return null;

  const vaultPath = `apartmentVaults/${apartmentId}`;
  try {
    const vaultSnap = await getDoc(doc(db, 'apartmentVaults', apartmentId));
    if (!vaultSnap.exists()) return null;
    const data = vaultSnap.data();
    return {
      id: String(data.id || apartmentId),
      code: String(data.code || ''),
      buildingName: String(data.buildingName || ''),
      createdAt: String(data.createdAtIso || new Date().toISOString()),
      auth: data.auth,
      wrappedDekAdmin: data.wrappedDekAdmin ?? null,
      wrappedDekMember: data.wrappedDekMember ?? null,
      encryptedLedger: data.encryptedLedger,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, vaultPath);
  }
}

export async function createCloudApartment(
  user: User,
  record: EncryptedApartmentEnvelope
): Promise<void> {
  const safeCode = record.code.trim().toUpperCase().slice(0, 24);
  const safeName = record.buildingName.trim().slice(0, 120) || safeCode;
  const vaultData = sanitizeVaultPayloadForFirestore(user, record);
  const path = `apartmentVaults/${record.id}`;

  try {
    const batch = writeBatch(db);
    const codeRef = doc(db, 'apartmentCodes', safeCode);
    const vaultRef = doc(db, 'apartmentVaults', record.id);

    batch.set(codeRef, {
      apartmentId: record.id,
      code: safeCode,
      buildingName: safeName,
      ownerUid: user.uid,
      memberPasswordConfigured: Boolean(record.auth.memberPasswordHash),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(vaultRef, {
      ...vaultData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function syncCloudApartmentLedger(
  record: EncryptedApartmentEnvelope,
  buildingNameChanged = false
): Promise<void> {
  if (!ID_PATTERN.test(record.id)) {
    throw new Error('Invalid apartment identifier format.');
  }
  const safeCode = record.code.trim().toUpperCase().slice(0, 24);
  const safeName = record.buildingName.trim().slice(0, 120) || safeCode;
  const vaultPath = `apartmentVaults/${record.id}`;

  try {
    await updateDoc(doc(db, 'apartmentVaults', record.id), {
      buildingName: safeName,
      encryptedLedger: {
        algorithm: 'aes-256-gcm',
        iv: record.encryptedLedger.iv,
        tag: record.encryptedLedger.tag,
        ciphertext: record.encryptedLedger.ciphertext,
        updatedAt: normalizeIsoTimestamp(record.encryptedLedger.updatedAt, new Date().toISOString()),
      },
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, vaultPath);
  }

  if (buildingNameChanged && CODE_PATTERN.test(safeCode)) {
    const codePath = `apartmentCodes/${safeCode}`;
    try {
      await updateDoc(doc(db, 'apartmentCodes', safeCode), {
        buildingName: safeName,
        memberPasswordConfigured: Boolean(record.auth.memberPasswordHash),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, codePath);
    }
  }
}

export async function syncCloudApartmentPasswords(
  record: EncryptedApartmentEnvelope
): Promise<void> {
  if (!ID_PATTERN.test(record.id)) {
    throw new Error('Invalid apartment identifier format.');
  }
  const nowIso = new Date().toISOString();
  const vaultPath = `apartmentVaults/${record.id}`;
  if (!record.wrappedDekAdmin || !record.wrappedDekMember) return;
  if (!record.auth.adminPasswordHash || !record.auth.memberPasswordHash) return;

  try {
    await updateDoc(doc(db, 'apartmentVaults', record.id), {
      auth: {
        adminPasswordHash: record.auth.adminPasswordHash.slice(0, 300),
        memberPasswordHash: record.auth.memberPasswordHash.slice(0, 300),
        adminPasswordUpdatedAt: normalizeIsoTimestamp(record.auth.adminPasswordUpdatedAt, nowIso),
        memberPasswordUpdatedAt: normalizeIsoTimestamp(record.auth.memberPasswordUpdatedAt, nowIso),
        adminTokenVersion: Math.max(1, Math.trunc(record.auth.adminTokenVersion || 1)),
        memberTokenVersion: Math.max(1, Math.trunc(record.auth.memberTokenVersion || 1)),
      },
      wrappedDekAdmin: {
        algorithm: 'aes-256-gcm',
        pepperMode: record.wrappedDekAdmin.pepperMode === 'env' ? 'env' : 'none',
        salt: record.wrappedDekAdmin.salt,
        iv: record.wrappedDekAdmin.iv,
        tag: record.wrappedDekAdmin.tag,
        ciphertext: record.wrappedDekAdmin.ciphertext,
      },
      wrappedDekMember: {
        algorithm: 'aes-256-gcm',
        pepperMode: record.wrappedDekMember.pepperMode === 'env' ? 'env' : 'none',
        salt: record.wrappedDekMember.salt,
        iv: record.wrappedDekMember.iv,
        tag: record.wrappedDekMember.tag,
        ciphertext: record.wrappedDekMember.ciphertext,
      },
      encryptedLedger: {
        algorithm: 'aes-256-gcm',
        iv: record.encryptedLedger.iv,
        tag: record.encryptedLedger.tag,
        ciphertext: record.encryptedLedger.ciphertext,
        updatedAt: normalizeIsoTimestamp(record.encryptedLedger.updatedAt, nowIso),
      },
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, vaultPath);
  }
}

export async function migrateLocalRecordsToCloud(
  user: User,
  localRecords: EncryptedApartmentEnvelope[]
): Promise<number> {
  let migratedCount = 0;

  for (const record of localRecords) {
    const safeCode = record.code.trim().toUpperCase().slice(0, 24);
    if (!CODE_PATTERN.test(safeCode) || !ID_PATTERN.test(record.id)) continue;
    if (!record.wrappedDekAdmin || !record.wrappedDekMember) continue;

    const codePath = `apartmentCodes/${safeCode}`;
    let existsInCloud = false;
    try {
      const snap = await getDoc(doc(db, 'apartmentCodes', safeCode));
      existsInCloud = snap.exists();
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, codePath);
    }

    if (!existsInCloud) {
      await createCloudApartment(user, record);
      migratedCount += 1;
    }
  }

  return migratedCount;
}

export async function exportAllFirebaseApartments(
  user: User
): Promise<EncryptedApartmentEnvelope[]> {
  const summaries = await listCloudApartments(user);
  const records: EncryptedApartmentEnvelope[] = [];

  for (const item of summaries) {
    const key = item.id || item.code;
    if (!key) continue;
    try {
      const envelope = await fetchCloudApartmentRecord(key);
      if (envelope) {
        records.push(envelope);
      }
    } catch {
      // Skip any unreadable record and continue exporting remaining apartments
    }
  }

  return records;
}
