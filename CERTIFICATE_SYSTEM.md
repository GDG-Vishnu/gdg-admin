# GDG VITB Certificate Generation, Distribution, Storage & Verification System

## Overview

The Certificate System inside `gdg-admin` provides an end-to-end, event-agnostic workflow for issuing **Participation** and **Appreciation (GOLD / SILVER / BRONZE)** certificates across all current and future events.

```
GDG Admin Portal (/admin/managed-events/[eventId])
  └─ Certificates Modal
       ├─ Save & Validate Google Sheets + Google Slides URLs
       ├─ Preview & Test Email
       └─ Queue Background Job (Firestore: certificateJobs)
            └─ Global Google Apps Script Worker (1-min trigger)
                 ├─ Idempotent Reservation (/api/certificates/issue-batch)
                 ├─ 16-char Hex ID + QR Code (Appreciation only)
                 ├─ Google Slides Merge & Single-Page PDF Export
                 ├─ Cloudinary Archive (/api/certificates/archive)
                 ├─ Gmail/MailApp Email Delivery
                 └─ Spreadsheet & Firebase Progress Updates
```

## Key Features

- **In-Page Responsive Modal**: Opened via the **Certificates** button between **Send Tickets** and **Edit** on `/admin/managed-events/[id]` with 4 tabs (`Generate Certificates`, `Progress`, `Certificate History`, `Failed / Review`).
- **Dual Independent Tracks**: Supports Participation Only, Appreciation Only, or Both.
- **Cryptographic IDs & QR**: 16-character uppercase hex IDs (`crypto.randomBytes(8).toString("hex").toUpperCase()`) pointing strictly to `https://www.gdgvitb.in/certificates/{certificateId}`.
- **Strict Idempotency**: Deterministic key `EventID::NormalizedEmail::CertificateType` ensures zero duplicate PDFs, Cloudinary uploads, Firebase records, or emails.
- **Access-Controlled Cloudinary Archive**: Official PDFs stored as `authenticated` assets under `GDG-VITB-Certificates/{Event-ID}-{Event-Name}/...`.
- **Quota & Interruption Resilience**: Tracks execution time, pauses cleanly on Gmail quota exhaustion, marks ambiguous failures as `REVIEW` for manual reconciliation, and retries confirmed `FAILED` emails using archived PDFs without regenerating.

## Key Files Created

- `lib/types/certificate.ts`
- `lib/certificates/constants.ts`
- `lib/certificates/security.ts`
- `lib/certificates/qr.ts`
- `lib/certificates/cloudinary.ts`
- `lib/certificates/apps-script-client.ts`
- `components/admin/CertificatesDialog.tsx`
- `app/api/events/[id]/certificates/{config,validate,preview,test,generate,history,stats}/route.ts`
- `app/api/certificates/jobs/claim/route.ts`, `app/api/certificates/jobs/[jobId]/route.ts`
- `app/api/certificates/{issue-batch,archive,email-status}/route.ts`
- `app/api/certificates/[id]/{retry,revoke,download}/route.ts`
- `app/api/certificates/verify/[certificateId]/route.ts`
- `google-apps-script/*`

## Google Sheets Formats

### Participation Sheet
Required columns: `Name` (or `Full Name`, `Participant Name`), `Email` (or `Email ID`, `Email Address`).
Auto-created columns: `Status`, `Certificate URL`, `Sent At`, `Error Message`, `Retry Count`, `Internal Record ID`.

### Appreciation Sheet
Required columns: `Name`, `Email`, `Position` (or `Rank`, `Prize`).
Supported `Position` values (case-insensitive):
- **GOLD**: `1`, `FIRST`, `WINNER`, `GOLD`, `FIRST PRIZE`
- **SILVER**: `2`, `SECOND`, `SILVER`, `FIRST RUNNER-UP`, `SECOND PRIZE`
- **BRONZE**: `3`, `THIRD`, `BRONZE`, `SECOND RUNNER-UP`, `THIRD PRIZE`

Auto-created columns: `Certificate ID`, `Verification URL`, `Certificate URL`, `Status`, `Sent At`, `Error Message`, `Retry Count`, `Internal Record ID`.

## Google Slides Placeholders

- **Participation (1 slide)**: `{{NAME}}`, `{{EVENT_NAME}}`, `{{EVENT_DATE}}`
- **Appreciation (3 slides — 1: GOLD, 2: SILVER, 3: BRONZE)**: `{{NAME}}`, `{{EVENT_NAME}}`, `{{EVENT_DATE}}`, `{{POSITION}}`, `{{CATEGORY}}`, `{{CERTIFICATE_ID}}`, `{{QR_CODE}}`
