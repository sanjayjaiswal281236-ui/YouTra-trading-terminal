# Firestore Security Specification — Server-Only Encrypted Vault & Sessions

## 1. Data Invariants
1. No browser, mobile, or unauthenticated Firebase client SDK may ever read, list, create, update, or delete any document in `terminal_vault`, `terminal_sessions`, or `terminal_auth_attempts`.
2. All access to these collections occurs strictly from the Node.js Express backend via `firebase-admin` authenticated with server-side IAM (`roles/datastore.user` or a backend service account).
3. The AES-256-GCM encryption key (`TERMINAL_ENCRYPTION_KEY`) is never written to any Firestore document.

## 2. Adversarial Test Matrix ("Dirty Dozen" Payloads)
Every direct client SDK call against Firestore must return `PERMISSION_DENIED`:
1. Unauthenticated `get` on `/terminal_vault/primary` -> `PERMISSION_DENIED`
2. Signed-in Firebase user `get` on `/terminal_vault/primary` -> `PERMISSION_DENIED`
3. Signed-in Firebase user `list` on `/terminal_vault` -> `PERMISSION_DENIED`
4. Signed-in Firebase user `create` on `/terminal_vault/primary` with `passcodeHash` overwrite -> `PERMISSION_DENIED`
5. Signed-in Firebase user `update` on `/terminal_vault/primary` with shadow field `isAdmin: true` -> `PERMISSION_DENIED`
6. Signed-in Firebase user `delete` on `/terminal_vault/primary` -> `PERMISSION_DENIED`
7. Signed-in Firebase user `get` on `/terminal_sessions/{tokenHash}` -> `PERMISSION_DENIED`
8. Signed-in Firebase user `list` on `/terminal_sessions` -> `PERMISSION_DENIED`
9. Signed-in Firebase user `create` forged session on `/terminal_sessions/forged` -> `PERMISSION_DENIED`
10. Signed-in Firebase user `update` revoked session `status: "active"` -> `PERMISSION_DENIED`
11. Signed-in Firebase user `delete` on `/terminal_auth_attempts/{clientKey}` to bypass lockout -> `PERMISSION_DENIED`
12. Signed-in Firebase user `write` on arbitrary collection `/other/doc` -> `PERMISSION_DENIED`
