# GDG VITB Global Google Apps Script Worker

One standalone Google Apps Script project powers certificate generation, Slides merging, PDF export, and email distribution for **every existing and future event** in the GDG VITB Admin Portal.

## Files Included

- `Code.gs` — Web App (`doGet` / `doPost`), `setupGlobalTrigger()`, `validateConfiguration()`
- `Config.gs` — Script Properties & status color constants
- `Worker.gs` — `processCertificateJobs()` with `LockService`, execution-time guarding, and job checkpointing
- `SpreadsheetService.gs` — Header alias matching, missing column creation, and color-coded status updates
- `ParticipationService.gs` — Shared track batch processor + `processParticipationCertificates()`
- `AppreciationService.gs` — Appreciation wrapper (`processAppreciationCertificates()`)
- `SlidesService.gs` — Placeholder validation, temporary copies, long-name fitting, QR insertion, PDF export, and temp cleanup
- `CloudinaryService.gs` — Secure PDF archiving through `/api/certificates/archive`
- `EmailService.gs` — HTML + plain-text emails with PDF attachments and quota checks
- `BackendService.gs` — Authenticated Next.js backend client with retry backoff
- `ValidationService.gs` — Spreadsheet access, permission, tab, and placeholder validation
- `Utilities.gs` — Normalization, URL parsing, and position mapping
- `appsscript.json` — V8 manifest and OAuth scopes

## Setup Summary

1. Open [script.google.com](https://script.google.com) signed into the official GDG Google account.
2. Create a new standalone project named **GDG VITB Global Certificate Worker**.
3. Copy each `.gs` file and `appsscript.json` (enable **Project Settings > Show "appsscript.json" manifest file in editor**).
4. Under **Project Settings > Script Properties**, configure:
   - `BACKEND_URL` = `https://gdg-admin-theta.vercel.app`
   - `WORKER_SECRET` = exact value of `CERTIFICATE_WORKER_SECRET` in Vercel
   - `CERTIFICATE_BASE_URL` = `https://www.gdgvitb.in/certificates`
   - `SENDER_NAME` = `GDG on Campus VITB`
   - `BATCH_SIZE` = `15`
5. Run `validateConfiguration()` once from the editor to authorize Google permissions.
6. Run `setupGlobalTrigger()` once to install the 1-minute global trigger.
7. Click **Deploy > New deployment > Web app** (`Execute as: Me`, `Who has access: Anyone`) and paste the `/exec` URL into `CERTIFICATE_APPS_SCRIPT_URL` in Vercel (or inside the **Worker URL** bar in the Certificates popup).
