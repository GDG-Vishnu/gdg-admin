import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase";
import { requireCertificateAdmin } from "@/lib/certificates/security";
import {
  CERTIFICATE_COLLECTIONS,
  tsToISO,
} from "@/lib/certificates/constants";

export const dynamic = "force-dynamic";

/**
 * GET /api/events/[eventId]/certificates/stats
 * Returns event-specific job progress + aggregate certificate analytics.
 */
export async function GET(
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

    const [jobsSnap, certsSnap] = await Promise.all([
      db
        .collection(CERTIFICATE_COLLECTIONS.jobs)
        .where("eventId", "==", eventId)
        .get(),
      db
        .collection(CERTIFICATE_COLLECTIONS.privateCertificates)
        .where("eventId", "==", eventId)
        .get(),
    ]);

    const jobs = jobsSnap.docs
      .map((doc) => {
        const d = doc.data();
        return {
          jobId: doc.id,
          eventId: d.eventId,
          eventName: d.eventName || "",
          certificateType: d.certificateType,
          status: d.status,
          totalRecipients: Number(d.totalRecipients || 0),
          processedCount: Number(d.processedCount || 0),
          storedCount: Number(d.storedCount || 0),
          sentCount: Number(d.sentCount || 0),
          failedCount: Number(d.failedCount || 0),
          pendingCount: Number(d.pendingCount || 0),
          duplicateCount: Number(d.duplicateCount || 0),
          invalidCount: Number(d.invalidCount || 0),
          reviewCount: Number(d.reviewCount || 0),
          pauseReason: d.pauseReason || null,
          lastError: d.lastError || null,
          createdBy: d.createdBy || "",
          createdAt: tsToISO(d.createdAt),
          startedAt: tsToISO(d.startedAt),
          completedAt: tsToISO(d.completedAt),
          leaseExpiresAt: tsToISO(d.leaseExpiresAt),
        };
      })
      .sort((a, b) =>
        String(b.createdAt || "").localeCompare(String(a.createdAt || "")),
      );

    let totalGenerated = 0;
    let totalStored = 0;
    let sent = 0;
    let processing = 0;
    let pending = 0;
    let failed = 0;
    let review = 0;
    let revoked = 0;

    certsSnap.docs.forEach((doc) => {
      const d = doc.data();
      totalGenerated++;
      if (d.storageStatus === "STORED") totalStored++;
      if (d.emailStatus === "SENT") sent++;
      else if (d.emailStatus === "PROCESSING") processing++;
      else if (d.emailStatus === "FAILED") failed++;
      else if (d.emailStatus === "REVIEW") review++;
      else pending++;
      if (d.verificationStatus === "REVOKED") revoked++;
    });

    const latestJob = jobs[0] || null;

    return NextResponse.json({
      analytics: {
        totalRecipients: latestJob
          ? Math.max(latestJob.totalRecipients, totalGenerated)
          : totalGenerated,
        totalGenerated,
        totalStored,
        sent,
        processing,
        pending,
        failed,
        duplicates: latestJob?.duplicateCount || 0,
        invalid: latestJob?.invalidCount || 0,
        review,
        revoked,
      },
      jobs,
      activeJob:
        jobs.find(
          (j) =>
            j.status === "PENDING" ||
            j.status === "PROCESSING" ||
            j.status === "PAUSED_QUOTA",
        ) || null,
    });
  } catch (error) {
    console.error("GET certificate stats failed:", error);
    return NextResponse.json(
      { error: "Failed to load certificate analytics" },
      { status: 500 },
    );
  }
}
