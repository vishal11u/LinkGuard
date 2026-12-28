# LinkGuard Firestore Security Specification

## 1. Data Invariants
1. **Strict Ownership & PII Isolation:** Every document under `/users/{userId}` (including `email`, `displayName`, `photoURL`, scan history, logs, and heatmap buckets) can ONLY be read, listed, created, updated, or deleted by the authenticated, email-verified user whose `request.auth.uid == userId`.
2. **No Shadow Fields:** Every document creation must contain the exact required keys (`hasAll`) and NO unexpected keys (`hasOnly`). Every document update must pass `isValid[Entity]()` and match a named action branch using `affectedKeys().hasOnly(...)`.
3. **Immutable Identity & Audit Fields:** `uid`, `ownerId`, `email`, `plan`, and `createdAt` can never be changed after creation. `scanHistory` and `logs` documents are append-only (no `update` allowed).
4. **Server Timestamps Only:** Every `createdAt` (on create) and `updatedAt` (on create/update) must equal `request.time`.
5. **Bounded Resources:** Every string has strict min/max `.size()` guards. `allowList` and `blockList` are capped at 50 entries; `signalTitles` is capped at 10 entries. All document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars).
6. **Parent Gate & Existence Check:** Creating any subcollection record (`scanHistory`, `logs`, `heatmapBuckets`) verifies the parent `/users/{userId}` profile document exists via `exists()`.
7. **Zero Unverified Writes:** All read/write operations require `request.auth != null && request.auth.token.email_verified == true`.

## 2. Dirty Dozen Adversarial Payloads (All Must Return `PERMISSION_DENIED`)
1. **Cross-User PII Read:** User A tries `GET /users/{userB}` -> DENIED (`!isOwner(userId)`).
2. **Identity Spoofing on Create:** User A tries `CREATE /users/{userA}/scanHistory/s1` with `{ "ownerId": "userB", ... }` -> DENIED (`ownerId == request.auth.uid`).
3. **Shadow Field Injection (Ghost Admin Flag):** User A tries `CREATE /users/{userA}` with extra key `{ "isAdmin": true }` -> DENIED (`hasOnly`).
4. **Privilege Escalation on Plan:** User A tries `UPDATE /users/{userA}` with `{ "plan": "enterprise" }` -> DENIED (`plan` immutable and enum `['member']`).
5. **Unverified Email Write:** Signed-in user with `email_verified: false` tries `CREATE /users/{userA}` -> DENIED (`isVerified()`).
6. **ID Poisoning Attack:** User A tries `CREATE /users/{userA}/logs/{1500_char_string}` -> DENIED (`isValidId(logId)`).
7. **Resource Exhaustion (AllowList Overflow):** User A tries `UPDATE /users/{userA}` with `allowList` containing 51 domains -> DENIED (`size() <= 50`).
8. **Value Poisoning on Score:** User A tries `CREATE /users/{userA}/scanHistory/s2` with `{ "score": 999 }` -> DENIED (`score >= 0 && score <= 100`).
9. **Client Timestamp Backdating:** User A tries `CREATE /users/{userA}/logs/l1` with `{ "createdAt": "2020-01-01T00:00:00Z" }` -> DENIED (`createdAt == request.time`).
10. **Immutable Log Tampering:** User A tries `UPDATE /users/{userA}/logs/l1` with `{ "severity": "info" }` -> DENIED (`allow update: if false`).
11. **Orphaned Subcollection Write:** User A (without `/users/{userA}` profile) tries `CREATE /users/{userA}/scanHistory/s3` -> DENIED (`exists(/users/{userA})`).
12. **Blanket List Query Scraping:** User A tries `LIST /users/{userB}/scanHistory` -> DENIED (`isOwner(userId) && resource.data.ownerId == request.auth.uid`).

## 3. Red Team Audit Summary
- **Identity Spoofing:** Blocked on every collection via `ownerId == request.auth.uid` (and `uid == userId`).
- **Shadow Updates:** Blocked via strict `hasOnly()` on create and named `affectedKeys().hasOnly()` branches on update.
- **Email Spoofing:** No email-string admin check; every access checks `request.auth.token.email_verified == true` and `request.auth.uid == userId`.
- **PII Blanket Read:** No collection allows blanket `isSignedIn()` reads.
- **Query Trust:** All `allow list` rules explicitly enforce `resource.data.ownerId == request.auth.uid` and parent `isOwner(userId)`.
- **Value Poisoning:** `isValid[Entity](incoming())` wraps every create and update.
- **No Secrets in DB:** Gemini API keys remain server-side in `server.ts`; optional VirusTotal key stays local-only in browser storage.
