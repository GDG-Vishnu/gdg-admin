import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase";
import { verifyWorkerSecret } from "@/lib/certificates/security";
import { CERTIFICATE_COLLECTIONS } from "@/lib/certificates/constants";
import type { CertificateEmailStatus } from "@/lib/types/certificate";

export const dynamic = "force-dynamic";

const ALLOWED_EMAIL_STATUSES = new Set<CertificateEmailStatus>([
  "PENDING",
  "PROCESSING",
  "SENT",
  "FAILED",
  "REVIEW",
]);

/**
 * POST /api/certificates/email-status
 * Records email delivery outcome from Apps Script and logs to `certificateEmailLogs`.
 */
export async function POST(request: NextRequest) {
  if (!verifyWorkerSecret(request)) {
    return NextResponse.json({ error: "Unauthorized worker" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const internalRecordId = String(body.internalRecordId ?? "").trim();
    const emailStatus = String(body.emailStatus ?? "") as CertificateEmailStatus;
    const errorMessage =
      typeof body.errorMessage === "string" && body.errorMessage.trim()
        ? body.errorMessage.trim()
        : null;
    const subject = String(body.subject ?? "").trim();

    if (!internalRecordId || !ALLOWED_EMAIL_STATUSES.has(emailStatus)) {
      return NextResponse.json(
        { error: "Valid internalRecordId and emailStatus are required" },
        { status: 400 },
      );
    }

    const recordRef = db
      .collection(CERTIFICATE_COLLECTIONS.privateCertificates)
      .doc(internalRecordId);
    const snap = await recordRef.get();

    if (!snap.exists) {
      return NextResponse.json(
        { error: "Certificate record not found" },
        { status: 404 },
      );
    }

    const existing = snap.data()!;
    const currentRetry = Number(existing.retryCount || 0);
    const nextRetry =
      emailStatus === "FAILED" || emailStatus === "REVIEW"
        ? currentRetry + 1
        : currentRetry;

    const updateData: Record<string, unknown> = {
      emailStatus,
      errorMessage,
      retryCount: nextRetry,
    };

    if (typeof body.storageStatus === "string" && ["PENDING", "STORED", "FAILED"].includes(body.storageStatus)) {
      updateData.storageStatus = body.storageStatus;
    }

    if (emailStatus === "SENT") {
      updateData.sentAt = FieldValue.serverTimestamp();
      updateData.errorMessage = null;
    }

    await recordRef.update(updateData);

    if (emailStatus === "SENT" || emailStatus === "FAILED" || emailStatus === "REVIEW") {
      await db.collection(CERTIFICATE_COLLECTIONS.emailLogs).add({
        internalRecordId,
        certificateId: existing.certificateId || null,
        eventId: existing.eventId,
        recipientEmail: existing.recipientEmail,
        certificateType: existing.certificateType,
        status: emailStatus,
        subject: subject || "(Certificate Email)",
        errorMessage,
        attempt: nextRetry || 1,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    return NextResponse.json({
      ok: true,
      internalRecordId,
      emailStatus,
      retryCount: nextRetry,
    });
  } catch (error) {
    console.error("Update email status failed:", error);
    return NextResponse.json(
      { error: "Failed to update certificate email status" },
      { status: 500 },
    );
  }
}
