import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase";
import {
  checkRateLimit,
  requireCertificateAdmin,
} from "@/lib/certificates/security";
import {
  CERTIFICATE_COLLECTIONS,
  CERTIFICATE_SENDER_NAME,
  extractGoogleSlidesId,
  formatEventDateString,
  isValidEmail,
  normalizeAppreciationPosition,
  normalizeEmail,
} from "@/lib/certificates/constants";
import { generateCertificateQrCode } from "@/lib/certificates/qr";
import {
  callGlobalAppsScript,
  resolveAppsScriptWebAppUrl,
  writeCertificateAuditLog,
} from "@/lib/certificates/apps-script-client";
import type { CertificateType } from "@/lib/types/certificate";

export const dynamic = "force-dynamic";

/**
 * POST /api/events/[eventId]/certificates/test
 * Sends a clearly marked SAMPLE certificate only to the test email address.
 * Never modifies production spreadsheets, official Cloudinary archive, or publicCertificates.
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

  const rate = checkRateLimit(`test-cert:${admin.uid}`, 5, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Too many test email requests. Retry in ${rate.retryAfterSeconds}s.`,
      },
      { status: 429 },
    );
  }

  try {
    const { id: eventId } = await params;
    const body = await request.json();

    const certificateType: CertificateType =
      body.certificateType === "APPRECIATION"
        ? "APPRECIATION"
        : "PARTICIPATION";
    const testEmail = normalizeEmail(body.testEmail);
    const slideUrl = String(body.slideUrl ?? "").trim();
    const slideId = extractGoogleSlidesId(slideUrl);
    const subject = String(body.subject ?? "").trim();
    const emailBody = String(body.body ?? "").trim();

    if (!isValidEmail(testEmail)) {
      return NextResponse.json(
        { error: "A valid test recipient email address is required." },
        { status: 400 },
      );
    }
    if (!slideId) {
      return NextResponse.json(
        { error: "A valid Google Slides Template URL is required." },
        { status: 400 },
      );
    }
    if (!subject || !emailBody) {
      return NextResponse.json(
        { error: "Email subject and body are required." },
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

    const appsScriptUrl =
      String(body.appsScriptWebAppUrl ?? "").trim() ||
      (await resolveAppsScriptWebAppUrl(
        configDoc.exists ? configDoc.data() : null,
      ));

    if (!appsScriptUrl) {
      return NextResponse.json(
        {
          error:
            "Global Certificate Apps Script Web App URL is required to send test emails.",
        },
        { status: 400 },
      );
    }

    const samplePos = normalizeAppreciationPosition(
      body.samplePosition || "Winner",
    ) || {
      category: "GOLD" as const,
      displayPosition: "Winner",
      slideIndex: 0 as const,
    };
    const sampleCertId = "0000000000000000";
    const qr =
      certificateType === "APPRECIATION"
        ? await generateCertificateQrCode(sampleCertId)
        : null;

    const scriptRes = await callGlobalAppsScript(
      "sendTestEmail",
      {
        eventId,
        certificateType,
        testEmail,
        senderName: CERTIFICATE_SENDER_NAME,
        slideId,
        slideIndex: certificateType === "APPRECIATION" ? samplePos.slideIndex : 0,
        subject: `[TEST SAMPLE] ${subject}`,
        body: emailBody,
        sampleRecipientName: String(
          body.sampleName || admin.name || "Test Participant",
        ),
        eventName,
        eventDate,
        position: samplePos.displayPosition,
        category: samplePos.category,
        certificateId:
          certificateType === "APPRECIATION" ? sampleCertId : "",
        verificationUrl: qr?.verificationUrl || "",
        qrBase64Png: qr?.base64Png || "",
      },
      appsScriptUrl,
    );

    if (!scriptRes.ok) {
      return NextResponse.json(
        { error: scriptRes.error || "Apps Script failed to send test email" },
        { status: 502 },
      );
    }

    await db.collection(CERTIFICATE_COLLECTIONS.emailLogs).add({
      internalRecordId: `TEST_${eventId}_${Date.now()}`,
      certificateId: certificateType === "APPRECIATION" ? sampleCertId : null,
      eventId,
      recipientEmail: testEmail,
      certificateType,
      status: "TEST_SENT",
      subject: `[TEST SAMPLE] ${subject}`,
      errorMessage: null,
      attempt: 1,
      createdAt: FieldValue.serverTimestamp(),
    });

    await writeCertificateAuditLog({
      eventId,
      action: "TEST_EMAIL_SENT",
      actor: admin.email || admin.uid,
      targetId: testEmail,
      details: { certificateType, testEmail },
    });

    return NextResponse.json({
      success: true,
      message: `Sample ${certificateType.toLowerCase()} certificate sent to ${testEmail}.`,
    });
  } catch (error) {
    console.error("Test certificate email failed:", error);
    return NextResponse.json(
      { error: "Failed to send test certificate email" },
      { status: 500 },
    );
  }
}
