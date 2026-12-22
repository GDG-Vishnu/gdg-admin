import { db } from "@/lib/firebase";
import { CERTIFICATE_COLLECTIONS } from "@/lib/certificates/constants";
import type {
  CertificateAuditLogDocument,
  CertificateConfigDocument,
} from "@/lib/types/certificate";
import { FieldValue } from "firebase-admin/firestore";

/**
 * Resolves the global Google Apps Script Web App URL from either the event config,
 * `system_settings/certificates`, or `process.env.CERTIFICATE_APPS_SCRIPT_URL`.
 */
export async function resolveAppsScriptWebAppUrl(
  eventConfig?: Partial<CertificateConfigDocument> | null,
): Promise<string> {
  if (eventConfig?.appsScriptWebAppUrl?.trim()) {
    return eventConfig.appsScriptWebAppUrl.trim();
  }

  try {
    const snap = await db
      .collection(CERTIFICATE_COLLECTIONS.systemSettings)
      .doc(CERTIFICATE_COLLECTIONS.settingsDocId)
      .get();
    const dbUrl = snap.data()?.appsScriptWebAppUrl;
    if (typeof dbUrl === "string" && dbUrl.trim()) {
      return dbUrl.trim();
    }
  } catch {
    // ignore settings lookup failure
  }

  return (process.env.CERTIFICATE_APPS_SCRIPT_URL || "").trim();
}

export interface AppsScriptCallResult<T = Record<string, unknown>> {
  ok: boolean;
  configured: boolean;
  data?: T;
  error?: string;
}

/**
 * Sends an authenticated command to the global Google Apps Script Web App.
 */
export async function callGlobalAppsScript<T = Record<string, unknown>>(
  action: string,
  payload: Record<string, unknown>,
  explicitUrl?: string,
): Promise<AppsScriptCallResult<T>> {
  const url = explicitUrl?.trim() || (await resolveAppsScriptWebAppUrl());
  if (!url) {
    return {
      ok: false,
      configured: false,
      error:
        "Global Certificate Apps Script Web App URL is not configured yet.",
    };
  }

  const workerSecret = process.env.CERTIFICATE_WORKER_SECRET || "";
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        workerSecret,
        ...payload,
      }),
      signal: AbortSignal.timeout(45_000),
    });

    const text = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = null;
    }

    if (!res.ok || !parsed || parsed.ok === false || parsed.error) {
      return {
        ok: false,
        configured: true,
        error:
          (typeof parsed?.error === "string" && parsed.error) ||
          (typeof parsed?.message === "string" && parsed.message) ||
          `Apps Script returned HTTP ${res.status}`,
      };
    }

    return { ok: true, configured: true, data: parsed as T };
  } catch (err: unknown) {
    return {
      ok: false,
      configured: true,
      error:
        err instanceof Error
          ? err.message
          : "Failed to reach Global Certificate Apps Script",
    };
  }
}

/**
 * Appends an immutable entry to `certificateAuditLogs`.
 */
export async function writeCertificateAuditLog(
  entry: Omit<CertificateAuditLogDocument, "auditId" | "createdAt">,
): Promise<void> {
  try {
    await db.collection(CERTIFICATE_COLLECTIONS.auditLogs).add({
      ...entry,
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (err) {
    console.error("Failed to write certificate audit log:", err);
  }
}
