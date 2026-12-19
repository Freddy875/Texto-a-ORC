# TextoOCR — Security Specification & Invariants

## 1. Data Invariants
- Every user document (`users/{userId}`) belongs strictly to `request.auth.uid == userId`. Only the verified bootstrapped admin (`Fer875NandoSM@gmail.com` with `email_verified == true`) or an entry in `/admins/{uid}` can elevate `plan`, `dailyLimit`, `periodCreditsLimit`, or `premiumExpiresAt`.
- Non-admin users can only consume credits (`dailyUsed` increases, or resets to `>= 1` only after `duration.value(24, 'h')` has elapsed since `lastUploadAt`) and cannot exceed `dailyLimit` or `periodCreditsLimit`.
- Every OCR extraction (`users/{userId}/extractions/{extractionId}`) requires its parent `users/{userId}` document to exist and binds `userId == request.auth.uid`.
- Every transfer request (`transferRequests/{requestId}`) is created strictly with `status: 'pending'`, `userId == request.auth.uid`, and references an existing user doc. Only admins can transition `status` to `approved` or `rejected`.
- Every transfer receipt (`transferReceipts/{requestId}`) is immutable after create, strictly validated to JPEG/PNG/WEBP data URLs <= 400KB, and bound atomically via `existsAfter` + `getAfter` to a matching `transferRequests/{requestId}` owned by the same user.
- Admin notification email (`appConfig/adminContact`) is isolated from public/member pricing settings (`appConfig/settings`) and readable/writable solely by admins.

## 2. Dirty Dozen Payloads Rejected by Rules
1. **Self-upgrade plan on create**: `{ plan: 'premium', dailyLimit: 50 }` -> `PERMISSION_DENIED`.
2. **Self-upgrade plan on update**: `{ plan: 'admin' }` -> `PERMISSION_DENIED`.
3. **Spoofed admin email**: `email: 'Fer875NandoSM@gmail.com', email_verified: false` -> `PERMISSION_DENIED`.
4. **Resetting dailyUsed before 24h**: `{ dailyUsed: 0, lastUploadAt: request.time }` -> `PERMISSION_DENIED`.
5. **Exceeding dailyLimit**: `{ dailyUsed: 11 }` on free plan -> `PERMISSION_DENIED`.
6. **Shadow field injection**: `{ extraField: 'hack' }` on `users` or `transferRequests` -> `PERMISSION_DENIED`.
7. **Cross-user extraction read**: reading `/users/{otherUid}/extractions/{id}` -> `PERMISSION_DENIED`.
8. **Auto-approved transfer request**: creating `transferRequests` with `status: 'approved'` -> `PERMISSION_DENIED`.
9. **Non-admin modifying transfer status**: updating `transferRequests/{id}` as regular user -> `PERMISSION_DENIED`.
10. **Orphan receipt upload**: creating `transferReceipts/{id}` without matching `transferRequests/{id}` -> `PERMISSION_DENIED`.
11. **Reading admin notification email as member**: reading `appConfig/adminContact` as non-admin -> `PERMISSION_DENIED`.
12. **Oversized/malicious ID or payload**: document ID with invalid characters or `imageDataUrl` exceeding 400KB or `javascript:` URI -> `PERMISSION_DENIED`.
