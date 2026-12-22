import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase";
import { requireCertificateAdmin } from "@/lib/certificates/security";
import {
  CERTIFICATE_COLLECTIONS,
  extractGoogleSheetId,
  extractGoogleSlidesId,
  normalizeEmail,
} from "@/lib/certificates/constants";
import {
  callGlobalAppsScript,
  resolveAppsScriptWebAppUrl,
  writeCertificateAuditLog,
} from "@/lib/certificates/apps-script-client";
import type {
  CertificateValidationResponse,
  GenerationMode,
  SheetValidationSection,
} from "@/lib/types/certificate";

export const dynamic = "force-dynamic";

function validateSectionUrls(
  sheetUrl: string,
  slideUrl: string,
  label: string,
): { sheetId: string | null; slideId: string | null; errors: string[] } {
  const errors: string[] = [];
  const sheetId = extractGoogleSheetId(sheetUrl);
  const slideId = extractGoogleSlidesId(slideUrl);

  if (!sheetUrl.trim()) {
    errors.push(`${label} Google Spreadsheet URL is required.`);
  } else if (!sheetId) {
    errors.push(
      `${label} Spreadsheet URL must be a valid https://docs.google.com/spreadsheets/d/... link.`,
    );
  }

  if (!slideUrl.trim()) {
    errors.push(`${label} Google Slides Template URL is required.`);
  } else if (!slideId) {
    errors.push(
      `${label} Slides URL must be a valid https://docs.google.com/presentation/d/... link.`,
    );
  }

  return { sheetId, slideId, errors };
}

/**
 * POST /api/events/[eventId]/certificates/validate
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const admin = await requireCertificateAdmin(request);
  if (admin === null) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (admin === false) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const { id: eventId } = await params;
    const body = await request.json();
    const mode = (body.mode || "PARTICIPATION") as GenerationMode;

    if (!["PARTICIPATION", "APPRECIATION", "BOTH"].includes(mode)) {
      return NextResponse.json({ error: "Invalid generation mode" }, { status: 400 });
    }

    const needPart = mode === "PARTICIPATION" || mode === "BOTH";
    const needAppr = mode === "APPRECIATION" || mode === "BOTH";

    const partSheetUrl = String(body.participationSheetUrl ?? "").trim();
    const partSlideUrl = String(body.participationSlideUrl ?? "").trim();
    const apprSheetUrl = String(body.appreciationSheetUrl ?? "").trim();
    const apprSlideUrl = String(body.appreciationSlideUrl ?? "").trim();
    const partTab = String(body.worksheetConfiguration?.participationTab ?? "").trim();
    const apprTab = String(body.worksheetConfiguration?.appreciationTab ?? "").trim();
    const explicitScriptUrl = String(body.appsScriptWebAppUrl ?? "").trim();

    const topErrors: string[] = [];
    const partCheck = needPart
      ? validateSectionUrls(partSheetUrl, partSlideUrl, "Participation")
      : null;
    const apprCheck = needAppr
      ? validateSectionUrls(apprSheetUrl, apprSlideUrl, "Appreciation")
      : null;

    if (partCheck) topErrors.push(...partCheck.errors);
    if (apprCheck) topErrors.push(...apprCheck.errors);

    if (topErrors.length > 0) {
      return NextResponse.json<CertificateValidationResponse>(
        {
          valid: false,
          appsScriptConnected: false,
          errors: topErrors,
        },
        { status: 400 },
      );
    }

    const configDoc = await db
      .collection(CERTIFICATE_COLLECTIONS.configs)
      .doc(eventId)
      .get();
    const appsScriptUrl =
      explicitScriptUrl ||
      (await resolveAppsScriptWebAppUrl(
        configDoc.exists ? configDoc.data() : null,
      ));

    // Fetch existing Firebase privateCertificates for this event so we know
    // which emails were already SENT for accurate pre-send counts.
    const existingSnap = await db
      .collection(CERTIFICATE_COLLECTIONS.privateCertificates)
      .where("eventId", "==", eventId)
      .get();

    const sentParticipationEmails = new Set<string>();
    const sentAppreciationEmails = new Set<string>();
    existingSnap.docs.forEach((d) => {
      const cert = d.data();
      const email = normalizeEmail(cert.recipientEmail);
      if (cert.emailStatus === "SENT") {
        if (cert.certificateType === "PARTICIPATION") {
          sentParticipationEmails.add(email);
        } else if (cert.certificateType === "APPRECIATION") {
          sentAppreciationEmails.add(email);
        }
      }
    });

    if (!appsScriptUrl) {
      return NextResponse.json<CertificateValidationResponse>({
        valid: false,
        appsScriptConnected: false,
        errors: [
          "URL formats are valid, but the Global Certificate Apps Script Web App URL is not configured. Configure it in the modal or environment variables to inspect Google Sheets tabs, permissions, and Slides placeholders.",
        ],
      });
    }

    const scriptResult = await callGlobalAppsScript<{
      participation?: SheetValidationSection & { emails?: string[] };
      appreciation?: SheetValidationSection & { emails?: string[] };
    }>(
      "validateConfig",
      {
        eventId,
        mode,
        participation: needPart
          ? {
              spreadsheetId: partCheck!.sheetId,
              slideId: partCheck!.slideId,
              tabName: partTab,
            }
          : null,
        appreciation: needAppr
          ? {
              spreadsheetId: apprCheck!.sheetId,
              slideId: apprCheck!.slideId,
              tabName: apprTab,
            }
          : null,
      },
      appsScriptUrl,
    );

    if (!scriptResult.ok || !scriptResult.data) {
      return NextResponse.json<CertificateValidationResponse>(
        {
          valid: false,
          appsScriptConnected: true,
          errors: [
            scriptResult.error ||
              "Failed to validate spreadsheets and templates via Apps Script.",
          ],
        },
        { status: 502 },
      );
    }

    const mergeWithFirebase = (
      section: (SheetValidationSection & { emails?: string[] }) | undefined,
      sentSet: Set<string>,
    ): SheetValidationSection | undefined => {
      if (!section) return undefined;
      const recipientEmails = Array.isArray(section.emails) ? section.emails : [];
      let fbAlreadySent = 0;
      const seen = new Set<string>();
      for (const raw of recipientEmails) {
        const norm = normalizeEmail(raw);
        if (!norm || seen.has(norm)) continue;
        seen.add(norm);
        if (sentSet.has(norm)) fbAlreadySent++;
      }
      const prevSent = Math.max(section.previouslySentRecipients || 0, fbAlreadySent);
      const emailsToSend = Math.max(0, (section.validRecipients || 0) - prevSent);
      const { emails: _omit, ...rest } = section;
      void _omit;
      return {
        ...rest,
        previouslySentRecipients: prevSent,
        emailsToSend,
      };
    };

    const participation = mergeWithFirebase(
      scriptResult.data.participation,
      sentParticipationEmails,
    );
    const appreciation = mergeWithFirebase(
      scriptResult.data.appreciation,
      sentAppreciationEmails,
    );

    const combinedErrors = [
      ...(participation?.errors || []),
      ...(appreciation?.errors || []),
    ];
    const valid =
      (!needPart || Boolean(participation?.valid)) &&
      (!needAppr || Boolean(appreciation?.valid)) &&
      combinedErrors.length === 0;

    await writeCertificateAuditLog({
      eventId,
      action: "LINKS_VALIDATED",
      actor: admin.email || admin.uid,
      targetId: eventId,
      details: { mode, valid, errors: combinedErrors },
    });

    return NextResponse.json<CertificateValidationResponse>({
      valid,
      appsScriptConnected: true,
      participation,
      appreciation,
      errors: combinedErrors,
    });
  } catch (error) {
    console.error("Validate certificate links failed:", error);
    return NextResponse.json(
      { error: "Failed to validate certificate links" },
      { status: 500 },
    );
  }
}
