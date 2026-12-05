# Firestore Security Specification

## 1. Data Invariants
1. **Atomic Apartment Creation**: An `/apartmentCodes/{code}` document cannot be created unless its paired `/apartmentVaults/{apartmentId}` document is created in the same atomic batch (`existsAfter`), and vice versa.
2. **Ownership & Role Integrity**: `ownerUid` must equal `request.auth.uid` on creation and is immutable forever on updates. Non-owners (except verified application admins) can never modify or delete an apartment vault or code record.
3. **Zero Plaintext PII in Cloud Storage**: All resident names, phone numbers, email addresses, flat balances, payments, expenses, and corpus entries reside strictly inside `encryptedLedger.ciphertext` (AES-256-GCM).
4. **Scoped List Queries**: Listing `/apartmentCodes` or `/apartmentVaults` is strictly restricted to documents where `resource.data.ownerUid == request.auth.uid` (or verified application admin). Blanket listing is forbidden.
5. **Temporal & Schema Integrity**: `createdAt == request.time` on creation (immutable on update); `updatedAt == request.time` on every write; strict `hasAll` + `hasOnly` key allowlists and `.size()` bounds on every string.
6. **Verified Identity & Admin Isolation**: All writes require `request.auth != null && request.auth.token.email_verified == true`. `/admins/{userId}` cannot be self-created or modified by non-admins.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Create**: Creating `/apartmentCodes/TEST1` without `request.auth`.
2. **Unverified Email Write**: Creating `/apartmentVaults/apt-1` with `email_verified: false`.
3. **Identity Spoofing**: Creating `/apartmentVaults/apt-1` with `ownerUid: "victim-uid"` different from `request.auth.uid`.
4. **Orphaned Code Creation**: Creating `/apartmentCodes/ORPHAN1` without atomically creating `/apartmentVaults/{apartmentId}`.
5. **Orphaned Vault Creation**: Creating `/apartmentVaults/apt-orphan` without atomically creating `/apartmentCodes/{code}`.
6. **Shadow Field Injection**: Updating `/apartmentCodes/SREENEDHIS` with an extra ghost field `{ isVerified: true }`.
7. **Immutable Field Tampering**: Updating `/apartmentVaults/apt-1` to change `ownerUid`, `code`, or `createdAt`.
8. **Cross-Owner Write Hijack**: Authenticated non-owner attempting to update `encryptedLedger` or `auth` on another user's `/apartmentVaults/{id}`.
9. **Blanket Collection Scraping**: Non-admin running `list` on `/apartmentVaults` without `where('ownerUid', '==', uid)`.
10. **ID Poisoning / Oversized Payload**: Writing `/apartmentVaults/` with a 200-char invalid doc ID or `buildingName` > 120 chars.
11. **Client Timestamp Forgery**: Creating a vault with a backdated `createdAt` instead of `serverTimestamp()` (`request.time`).
12. **Admin Privilege Escalation**: Non-admin attempting to create `/admins/{selfUid}` or spoof bootstrapped admin email with `email_verified: false`.
