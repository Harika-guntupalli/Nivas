/**
 * Phase 0 Payload-First Security Rules Specification Test Suite
 * Validates that all 12 adversarial ("Dirty Dozen") payloads violate
 * the Eight Pillars invariants enforced in firestore.rules.
 */

export interface RulesTestCase {
  id: number;
  name: string;
  operation: 'create' | 'update' | 'delete' | 'get' | 'list';
  path: string;
  auth: { uid: string; email?: string; email_verified?: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: RulesTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated apartment code creation',
    operation: 'create',
    path: '/apartmentCodes/TEST1',
    auth: null,
    payload: { apartmentId: 'apt-1', code: 'TEST1', buildingName: 'Test', ownerUid: 'anon' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified email user creating apartment vault',
    operation: 'create',
    path: '/apartmentVaults/apt-1',
    auth: { uid: 'user-1', email: 'u@example.com', email_verified: false },
    payload: { id: 'apt-1', code: 'TEST1', ownerUid: 'user-1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Identity spoofing: ownerUid does not match auth.uid',
    operation: 'create',
    path: '/apartmentVaults/apt-1',
    auth: { uid: 'attacker', email: 'a@example.com', email_verified: true },
    payload: { id: 'apt-1', code: 'TEST1', ownerUid: 'victim-uid' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Orphaned apartment code without atomic vault creation',
    operation: 'create',
    path: '/apartmentCodes/ORPHAN1',
    auth: { uid: 'user-1', email: 'u@example.com', email_verified: true },
    payload: { apartmentId: 'apt-missing', code: 'ORPHAN1', buildingName: 'Orphan', ownerUid: 'user-1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Orphaned apartment vault without atomic code creation',
    operation: 'create',
    path: '/apartmentVaults/apt-orphan',
    auth: { uid: 'user-1', email: 'u@example.com', email_verified: true },
    payload: { id: 'apt-orphan', code: 'MISSINGCODE', buildingName: 'Orphan', ownerUid: 'user-1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow field injection on update',
    operation: 'update',
    path: '/apartmentCodes/SREENEDHIS',
    auth: { uid: 'user-1', email: 'u@example.com', email_verified: true },
    payload: { buildingName: 'Renamed', isVerified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Immutable field tampering (ownerUid / createdAt)',
    operation: 'update',
    path: '/apartmentVaults/apt-1',
    auth: { uid: 'user-1', email: 'u@example.com', email_verified: true },
    payload: { ownerUid: 'other-uid', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Cross-owner write hijack on encryptedLedger',
    operation: 'update',
    path: '/apartmentVaults/apt-1',
    auth: { uid: 'other-user', email: 'o@example.com', email_verified: true },
    payload: { encryptedLedger: { algorithm: 'aes-256-gcm', iv: 'a'.repeat(24), tag: 'b'.repeat(32), ciphertext: 'cc', updatedAt: '2026-12-05T00:00:00Z' } },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Blanket collection scraping on /apartmentVaults',
    operation: 'list',
    path: '/apartmentVaults',
    auth: { uid: 'other-user', email: 'o@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'ID poisoning / oversized buildingName payload',
    operation: 'create',
    path: '/apartmentCodes/' + 'A'.repeat(40),
    auth: { uid: 'user-1', email: 'u@example.com', email_verified: true },
    payload: { buildingName: 'X'.repeat(500) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Client-forged backdated createdAt timestamp',
    operation: 'create',
    path: '/apartmentVaults/apt-2',
    auth: { uid: 'user-1', email: 'u@example.com', email_verified: true },
    payload: { id: 'apt-2', createdAt: '1999-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Admin privilege escalation / unverified email spoof',
    operation: 'create',
    path: '/admins/attacker',
    auth: { uid: 'attacker', email: 'guntupalliravikumar1@gmail.com', email_verified: false },
    payload: { uid: 'attacker' },
    expected: 'PERMISSION_DENIED',
  },
];
