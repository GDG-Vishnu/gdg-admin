import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase";
import { requireCertificateAdmin } from "@/lib/certificates/security";
import {
  CERTIFICATE_COLLECTIONS,
  extractGoogleSlidesId,
  formatEventDateString,
  normalizeAppreciationPosition,
} from "@/lib/certificates/constants";
import { generateCertificateQrCode } from "@/lib/certificates/qr";
import {
  callGlobalAppsScript,
  resolveAppsScriptWebAppUrl,
} from "@/lib/certificates/apps-script-client";
import type { CertificateType } from "@/lib/types/certificate";

export const dynamic = "force-dynamic";

/**
 * POST /api/events/[eventId]/certificates/preview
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

    const certificateType: CertificateType =
      body.certificateType === "APPRECIATION"
        ? "APPRECIATION"
        : "PARTICIPATION";
    const slideUrl = String(body.slideUrl ?? "").trim();
    const slideId = extractGoogleSlidesId(slideUrl);

    if (!slideId) {
      return NextResponse.json(
        { error: "Valid Google Slides Template URL is required for preview." },
        { status: 400 },
      );
    }

    const [eventDoc, configDoc] = await Promise.all([
      db.collection("managed_events").doc(eventId).get(),
      db.collection(CERTIFICATE_COLLECTIONS.configs).doc(eventId).get(),
    ]);

    if (!eventDoc.exists) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }
    const eventData = eventDoc.data()!;
    const eventName = String(eventData.title || "GDG Event");
    const eventDate = formatEventDateString(eventData.startDate);
    const sampleName = String(body.sampleName || "Adiseshu Hanumanthu").trim();
    const samplePos = normalizeAppreciationPosition(
      body.samplePosition || "Winner",
    ) || {
      category: "GOLD" as const,
      displayPosition: "Winner",
      slideIndex: 0 as const,
    };

    const sampleCertificateId = "A7F29C4D81E63B05";
    const qr =
      certificateType === "APPRECIATION"
        ? await generateCertificateQrCode(sampleCertificateId)
        : null;

    const appsScriptUrl =
      String(body.appsScriptWebAppUrl ?? "").trim() ||
      (await resolveAppsScriptWebAppUrl(
        configDoc.exists ? configDoc.data() : null,
      ));

    let slidePreview: Record<string, unknown> | null = null;
    let scriptWarning: string | null = null;

    if (appsScriptUrl) {
      const res = await callGlobalAppsScript(
        "previewCertificate",
        {
          eventId,
          certificateType,
          slideId,
          slideIndex: certificateType === "APPRECIATION" ? samplePos.slideIndex : 0,
          placeholders: {
            NAME: sampleName,
            EVENT_NAME: eventName,
            EVENT_DATE: eventDate,
            POSITION: samplePos.displayPosition,
            CATEGORY: samplePos.category,
            CERTIFICATE_ID:
              certificateType === "APPRECIATION" ? sampleCertificateId : "",
          },
          qrBase64Png: qr ? qr.base64Png : "",
        },
        appsScriptUrl,
      );

      if (res.ok && res.data) {
        slidePreview = res.data;
      } else {
        scriptWarning = res.error || "Apps Script preview unavailable.";
      }
    } else {
      scriptWarning =
        "Connect the Global Certificate Apps Script URL to render live Google Slides PDF previews.";
    }

    return NextResponse.json({
      ok: true,
      certificateType,
      eventName,
      eventDate,
      sampleName,
      position: samplePos.displayPosition,
      category: samplePos.category,
      certificateId: certificateType === "APPRECIATION" ? sampleCertificateId : null,
      verificationUrl: qr?.verificationUrl || null,
      qrDataUrl: qr?.dataUrl || null,
      pdfBase64:
        typeof slidePreview?.pdfBase64 === "string"
          ? slidePreview.pdfBase64
          : null,
      thumbnailDataUrl:
        typeof slidePreview?.thumbnailDataUrl === "string"
          ? slidePreview.thumbnailDataUrl
          : null,
      unresolvedPlaceholders: Array.isArray(slidePreview?.unresolvedPlaceholders)
        ? slidePreview.unresolvedPlaceholders
        : [],
      warning: scriptWarning,
    });
  } catch (error) {
    console.error("Certificate preview failed:", error);
    return NextResponse.json(
      { error: "Failed to generate certificate preview" },
      { status: 500 },
    );
  }
}
