# Google Apps Script Setup Guide

This guide walks through deploying the single global Google Apps Script project (`google-apps-script/`) that automates certificates for all GDG VITB events.

## 1. Create the Standalone Project

1. Sign in to [Google Apps Script](https://script.google.com) using the official GDG Google account (the account that will send certificate emails and has Editor access to event spreadsheets and Slides templates).
2. Click **New project** and rename it to **GDG VITB Global Certificate Worker**.
3. Open **Project Settings** (gear icon) and check **Show "appsscript.json" manifest file in editor**.

## 2. Copy Source Files

Copy every file from `google-apps-script/` in this repository into the Apps Script editor with the exact file names:

- `appsscript.json`
- `Code.gs`
- `Config.gs`
- `Worker.gs`
- `SpreadsheetService.gs`
- `ParticipationService.gs`
- `AppreciationService.gs`
- `SlidesService.gs`
- `CloudinaryService.gs`
- `EmailService.gs`
- `BackendService.gs`
- `ValidationService.gs`
- `Utilities.gs`

## 3. Configure Script Properties

In **Project Settings > Script Properties**, add:

| Property | Value |
| --- | --- |
| `BACKEND_URL` | `https://gdg-admin-theta.vercel.app` |
| `WORKER_SECRET` | Exact random secret configured in Vercel `CERTIFICATE_WORKER_SECRET` |
| `CERTIFICATE_BASE_URL` | `https://www.gdgvitb.in/certificates` |
| `SENDER_NAME` | `GDG on Campus VITB` |
| `BATCH_SIZE` | `15` |

## 4. Authorize & Initialize Trigger

1. Select `validateConfiguration` in the top toolbar and click **Run**.
2. Grant the requested Google Sheets, Google Slides, Google Drive, Gmail, and External Request permissions.
3. Select `setupGlobalTrigger` and click **Run** once. Verify under **Triggers** (alarm clock icon) that `processCertificateJobs` runs every 1 minute.

## 5. Deploy as Web App

1. Click **Deploy > New deployment > Select type: Web app**.
2. Set **Execute as**: `Me`.
3. Set **Who has access**: `Anyone`.
4. Copy the generated `/exec` URL and configure it as `CERTIFICATE_APPS_SCRIPT_URL` in Vercel (or save it via **Worker URL** inside any event's Certificates modal).

## 6. Share Event Files with the Automation Account

For each event, ensure the official GDG Google account has **Editor** permission on the recipient Google Spreadsheet and **Viewer** (or Editor) permission on the Google Slides templates. No Apps Script code changes are ever required for new events.

## Troubleshooting

- **HTTP 401 Unauthorized worker**: `WORKER_SECRET` in Script Properties does not match `CERTIFICATE_WORKER_SECRET` in Vercel.
- **Cannot open spreadsheet / slides**: Share the Google Sheet (as Editor) and Slides template with the GDG automation Google account.
- **Job stuck in `PAUSED_QUOTA`**: Google Mail daily quota was reached; completed records are preserved in Firebase and the job resumes automatically after cooldown.
- **Updating code**: After editing `.gs` files, deploy a **New version** under **Deploy > Manage deployments** so the `/exec` URL uses the updated code.
