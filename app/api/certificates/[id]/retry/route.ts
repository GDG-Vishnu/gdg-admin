import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase";
import { requireCertificateAdmin } from "@/lib/certificates/security";
import {
  CERTIFICATE_COLLECTIONS,
  CERTIFICATE_SENDER_NAME,
} from "@/lib/certificates/constants";
import { createAdminDownloadUrl } from "@/lib/certificates/cloudinary";
import {
  callGlobalAppsScript,
  resolveAppsScriptWebAppUrl,
  writeCertificateAuditLog,
} from "@/lib/certificates/apps-script-client";

export const dynamic = "force-dynamic";

/**
 * POST /api/certificates/[id]/retry
 * Retries a confirmed FAILED certificate email (reusing stored Cloudinary PDF
 * and existing certificateId without regenerating), OR reconciles an uncertain
 * REVIEW record via explicit admin decision (`MARK_SENT` | `ALLOW_RETRY`).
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
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const reconcileAction =
      typeof body.reconcileAction === "string" ? body.reconcileAction : "";

    const recordRef = db
      .collection(CERTIFICATE_COLLECTIONS.privateCertificates)
      .doc(id);
    const snap = await recordRef.get();

    if (!snap.exists) {
      return NextResponse.json(
        { error: "Certificate record not found" },
        { status: 404 },
      );
    }

    const record = snap.data()!;
    const eventId = String(record.eventId);

    if (record.emailStatus === "SENT") {
      return NextResponse.json(
        { error: "Certificate email was already sent successfully." },
        { status: 409 },
      );
    }

    // Handle REVIEW records safely — never auto-resend without explicit admin reconciliation
    if (record.emailStatus === "REVIEW") {
      if (reconcileAction === "MARK_SENT") {
        await recordRef.update({
          emailStatus: "SENT",
          sentAt: FieldValue.serverTimestamp(),
          errorMessage: null,
        });
        await writeCertificateAuditLog({
          eventId,
          action: "CERTIFICATE_RECONCILED",
          actor: admin.email || admin.uid,
          targetId: id,
          details: { resolution: "MARK_SENT" },
        });
        return NextResponse.json({
          success: true,
          status: "SENT",
          message: "Record reconciled and marked as SENT.",
        });
      }

      if (reconcileAction !== "ALLOW_RETRY") {
        return NextResponse.json(
          {
            error:
              "REVIEW records require manual reconciliation (MARK_SENT or ALLOW_RETRY) before resending.",
          },
          { status: 409 },
        );
      }
    }

    const configSnap = await db
      .collection(CERTIFICATE_COLLECTIONS.configs)
      .doc(eventId)
      .get();
    const configData = configSnap.exists ? configSnap.data()! : null;
    const appsScriptUrl = await resolveAppsScriptWebAppUrl(configData);

    if (!appsScriptUrl) {
      return NextResponse.json(
        {
          error:
            "Global Certificate Apps Script Web App URL is required to retry sending.",
        },
        { status: 400 },
      );
    }

    // If stored in Cloudinary, pass a short-lived signed PDF URL so Apps Script
    // retries email delivery WITHOUT regenerating the PDF or changing certificateId.
    if (record.storageStatus === "STORED" && record.cloudinaryPublicId) {
      const signedPdfUrl = createAdminDownloadUrl(
        String(record.cloudinaryPublicId),
        String(record.cloudinaryResourceType || "image"),
        String(record.cloudinaryDeliveryType || "authenticated"),
        String(record.cloudinaryFormat || "pdf"),
      );

      const templateConfig =
        record.certificateType === "APPRECIATION"
          ? configData?.emailConfiguration?.appreciation
          : configData?.emailConfiguration?.participation;

      const scriptRes = await callGlobalAppsScript(
        "retryEmailOnly",
        {
          internalRecordId: id,
          eventId,
          eventName: record.eventName,
          eventDate: record.eventDate,
          recipientName: record.recipientName,
          recipientEmail: record.recipientEmail,
          certificateType: record.certificateType,
          position: record.position || "",
          category: record.category || "",
          certificateId: record.certificateId || "",
          verificationUrl: record.verificationUrl || "",
          signedPdfUrl,
          senderName: CERTIFICATE_SENDER_NAME,
          subject: templateConfig?.subject || "",
          body: templateConfig?.body || "",
        },
        appsScriptUrl,
      );

      if (!scriptRes.ok) {
        const nextRetry = Number(record.retryCount || 0) + 1;
        await recordRef.update({
          emailStatus: "FAILED",
          retryCount: nextRetry,
          errorMessage: scriptRes.error || "Retry email failed",
        });
        return NextResponse.json(
          { error: scriptRes.error || "Retry email failed" },
          { status: 502 },
        );
      }

      await recordRef.update({
        emailStatus: "SENT",
        sentAt: FieldValue.serverTimestamp(),
        errorMessage: null,
      });

      await db.collection(CERTIFICATE_COLLECTIONS.emailLogs).add({
        internalRecordId: id,
        certificateId: record.certificateId || null,
        eventId,
        recipientEmail: record.recipientEmail,
        certificateType: record.certificateType,
        status: "SENT",
        subject: templateConfig?.subject || "(Retry Email)",
        errorMessage: null,
        attempt: Number(record.retryCount || 0) + 1,
        createdAt: FieldValue.serverTimestamp(),
      });

      await writeCertificateAuditLog({
        eventId,
        action: "CERTIFICATE_RETRIED",
        actor: admin.email || admin.uid,
        targetId: id,
        details: { reusedStoredPdf: true, outcome: "SENT" },
      });

      return NextResponse.json({
        success: true,
        status: "SENT",
        message: `Certificate email resent to ${record.recipientEmail} using archived PDF.`,
      });
    }

    // If storage hadn't completed yet, mark as PENDING so the next worker pass regenerates with existing ID
    await recordRef.update({
      emailStatus: "PENDING",
      errorMessage: null,
    });

    await writeCertificateAuditLog({
      eventId,
      action: "CERTIFICATE_RETRIED",
      actor: admin.email || admin.uid,
      targetId: id,
      details: { reusedStoredPdf: false, requeued: true },
    });

    return NextResponse.json({
      success: true,
      status: "PENDING",
      message: "Record reset to PENDING for generation and delivery.",
    });
  } catch (error) {
    console.error("Retry certificate failed:", error);
    return NextResponse.json(
      { error: "Failed to retry certificate" },
      { status: 500 },
    );
  }
}
