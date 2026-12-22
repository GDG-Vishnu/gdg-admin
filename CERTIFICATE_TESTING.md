# Certificate System Testing & Verification

## Automated Test Suite

Run the unit & integration test suite (uses Node's built-in test runner via `tsx` with isolated mocks — no production emails or Firestore writes):

```bash
npx tsx --test tests/certificates.test.ts
```

### Covered Scenarios
- 16-character uppercase hexadecimal certificate ID generation & collision-free format validation
- QR code generation & strict `https://www.gdgvitb.in/certificates/{certificateId}` URL contract (never `/certificate/` or admin domain)
- Google Sheets & Google Slides URL parsing and rejection of invalid URLs
- Position normalization for GOLD / SILVER / BRONZE (case-insensitive numeric, ordinal, prize aliases)
- Idempotency key & deterministic internal record ID uniqueness across events and certificate types (Participation + Appreciation allowed for same person; same person across multiple events allowed)
- Cloudinary archive folder naming and deterministic public IDs (`gdg-certificates/{eventId}/participation/{internalRecordId}` and `gdg-certificates/{eventId}/appreciation/{certificateId}`)
- CSV formula-injection protection (`=`, `+`, `-`, `@`, `\t`, `\r`)
- Public verification endpoint contract (`ACTIVE`, `REVOKED`, `NOT_FOUND`, `INVALID_FORMAT`) and worker secret timing-safe verification

## Manual Live End-to-End Checklist (After Credentials & Apps Script Deployment)

1. Open an event in `/admin/managed-events/[id]` and click **Certificates** (between **Send Tickets** and **Edit**).
2. Paste a test Participation Sheet & Slides URL and Appreciation Sheet & Slides URL.
3. Click **Save Configuration** -> **Validate Links** -> verify worksheet tabs & counts populate.
4. Click **Preview Certificate** -> confirm QR code points to `https://www.gdgvitb.in/certificates/A7F29C4D81E63B05` and zero unresolved placeholders remain.
5. Enter your own email in **Test Email Address** and click **Send Test Email** -> verify sample PDF arrives without touching the production sheet or Cloudinary archive.
6. Run **Generate and Send** on a small test sheet (3 rows: Gold, Silver, Bronze + 1 duplicate + 1 invalid) -> verify Cloudinary folder structure, Firestore `publicCertificates`, spreadsheet statuses/colors, and `Progress` / `Certificate History` / `Failed / Review` tabs.
