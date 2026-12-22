# Firebase Setup for Certificate System

All GDG VITB apps (`gdg-admin` and `gdgvitb.in`) share one Firebase project.

## Collections

1. `certificateConfigs/{eventId}` — Per-event Sheet/Slides URLs, email templates, worksheet tabs, and persisted `archiveFolder`.
2. `certificateJobs/{jobId}` — Background job queue, live counts, status (`PENDING`, `PROCESSING`, `PAUSED_QUOTA`, `COMPLETED`, `COMPLETED_WITH_ERRORS`, `FAILED`), and `leaseExpiresAt`.
3. `privateCertificates/{internalRecordId}` — Authoritative issuance state, idempotency key (`EventID::Email::Type`), Cloudinary asset metadata, `storageStatus`, `emailStatus`, `retryCount`, and `errorMessage`.
4. `publicCertificates/{certificateId}` — Public verification record keyed by the 16-character uppercase hex ID (`A7F29C4D81E63B05`). Stores **only** public verification fields (`certificateId`, `recipientName`, `eventName`, `eventId`, `eventDate`, `position`, `category`, `certificateType`, `issuedBy`, `verificationStatus`, `issuedAt`, `approvedPreviewReference`). Never stores emails, sheet URLs, or private Cloudinary URLs.
5. `certificateEmailLogs/{logId}` — Delivery & test email audit logs.
6. `certificateAuditLogs/{auditId}` — Immutable trail of config changes, job runs, retries, reconciliations, and revocations.

## Deploy Security Rules & Indexes

Deploy the updated `firestore.rules` and `firestore.indexes.json` using the Firebase CLI:

```bash
firebase deploy --only firestore:rules,firestore:indexes
```

### Security Guarantees
- `publicCertificates` allows `get` only when the document ID matches `^[A-F0-9]{16}$` and explicitly sets `allow list: if false` and `allow write: if false`.
- All other certificate collections restrict client access to `isAdmin()`, while backend mutations run exclusively through Firebase Admin SDK.
