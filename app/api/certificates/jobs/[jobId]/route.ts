import { NextRequest, NextResponse } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { db } from "@/lib/firebase";
import { verifyWorkerSecret } from "@/lib/certificates/security";
import { CERTIFICATE_COLLECTIONS } from "@/lib/certificates/constants";
import { writeCertificateAuditLog } from "@/lib/certificates/apps-script-client";
import type { CertificateJobStatus } from "@/lib/types/certificate";

export const dynamic = "force-dynamic";

const ALLOWED_JOB_STATUSES = new Set<CertificateJobStatus>([
  "PENDING",
  "PROCESSING",
  "PAUSED_QUOTA",
  "COMPLETED",
  "COMPLETED_WITH_ERRORS",
  "FAILED",
]);

/**
 * PATCH /api/certificates/jobs/[jobId]
 * Checkpoint progress, extend lease, pause on quota, or mark job completed.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ jobId: string }> },
) {
  if (!verifyWorkerSecret(request)) {
    return NextResponse.json({ error: "Unauthorized worker" }, { status: 401 });
  }

  try {
    const { jobId } = await params;
    const body = await request.json();

    const jobRef = db.collection(CERTIFICATE_COLLECTIONS.jobs).doc(jobId);
    const snap = await jobRef.get();
    if (!snap.exists) {
      return NextResponse.json({ error: "Job not found" }, { status: 404 });
    }

    const existing = snap.data()!;
    const updateData: Record<string, unknown> = {};

    const numericFields = [
      "totalRecipients",
      "processedCount",
      "storedCount",
      "sentCount",
      "failedCount",
      "pendingCount",
      "duplicateCount",
      "invalidCount",
      "reviewCount",
    ] as const;

    for (const field of numericFields) {
      if (typeof body[field] === "number" && !isNaN(body[field])) {
        updateData[field] = Math.max(0, Math.floor(body[field]));
      }
    }

    if (
      typeof body.status === "string" &&
      ALLOWED_JOB_STATUSES.has(body.status as CertificateJobStatus)
    ) {
      updateData.status = body.status;
      if (
        body.status === "COMPLETED" ||
        body.status === "COMPLETED_WITH_ERRORS" ||
        body.status === "FAILED"
      ) {
        updateData.completedAt = FieldValue.serverTimestamp();
        updateData.leaseExpiresAt = null;
      } else if (body.status === "PROCESSING") {
        updateData.leaseExpiresAt = Timestamp.fromDate(
          new Date(Date.now() + 5 * 60 * 1000),
        );
      } else if (body.status === "PAUSED_QUOTA") {
        updateData.leaseExpiresAt = Timestamp.fromDate(new Date());
      }
    } else {
      updateData.leaseExpiresAt = Timestamp.fromDate(
        new Date(Date.now() + 5 * 60 * 1000),
      );
    }

    if ("pauseReason" in body) {
      updateData.pauseReason =
        typeof body.pauseReason === "string" ? body.pauseReason : null;
    }
    if ("lastError" in body) {
      updateData.lastError =
        typeof body.lastError === "string" ? body.lastError : null;
    }

    await jobRef.update(updateData);

    if (updateData.status === "COMPLETED" || updateData.status === "COMPLETED_WITH_ERRORS") {
      await writeCertificateAuditLog({
        eventId: String(existing.eventId || ""),
        action: "JOB_COMPLETED",
        actor: String(existing.workerId || "apps-script-worker"),
        targetId: jobId,
        details: {
          status: updateData.status,
          sentCount: updateData.sentCount ?? existing.sentCount,
          failedCount: updateData.failedCount ?? existing.failedCount,
        },
      });
    } else if (updateData.status === "PAUSED_QUOTA") {
      await writeCertificateAuditLog({
        eventId: String(existing.eventId || ""),
        action: "JOB_PAUSED",
        actor: String(existing.workerId || "apps-script-worker"),
        targetId: jobId,
        details: { pauseReason: updateData.pauseReason || "Email quota exhausted" },
      });
    }

    return NextResponse.json({ success: true, jobId });
  } catch (error) {
    console.error("Update certificate job failed:", error);
    return NextResponse.json(
      { error: "Failed to update certificate job" },
      { status: 500 },
    );
  }
}
