import { NextRequest, NextResponse } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { db } from "@/lib/firebase";
import { verifyWorkerSecret } from "@/lib/certificates/security";
import {
  CERTIFICATE_BASE_URL,
  CERTIFICATE_COLLECTIONS,
  CERTIFICATE_SENDER_NAME,
  tsToISO,
} from "@/lib/certificates/constants";

export const dynamic = "force-dynamic";

const LEASE_DURATION_MS = 5 * 60 * 1000; // 5 minutes
const QUOTA_COOLDOWN_MS = 60 * 60 * 1000; // 1 hour

/**
 * POST /api/certificates/jobs/claim
 * Called by the Global Google Apps Script worker to atomically claim one job.
 */
export async function POST(request: NextRequest) {
  if (!verifyWorkerSecret(request)) {
    return NextResponse.json({ error: "Unauthorized worker" }, { status: 401 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const workerId = String(body.workerId || `gas-${Date.now()}`).slice(0, 64);

    // Fetch candidate jobs (PENDING, expired PROCESSING, or cooled-down PAUSED_QUOTA)
    const snap = await db
      .collection(CERTIFICATE_COLLECTIONS.jobs)
      .where("status", "in", ["PENDING", "PROCESSING", "PAUSED_QUOTA"])
      .get();

    if (snap.empty) {
      return NextResponse.json({ claimed: false, job: null });
    }

    const nowMs = Date.now();
    const candidates = snap.docs
      .map((doc) => ({ doc, data: doc.data() }))
      .filter(({ data }) => {
        if (data.status === "PENDING") return true;
        if (data.status === "PROCESSING") {
          const leaseIso = tsToISO(data.leaseExpiresAt);
          if (!leaseIso) return true;
          return new Date(leaseIso).getTime() <= nowMs;
        }
        if (data.status === "PAUSED_QUOTA") {
          const updatedIso = tsToISO(data.leaseExpiresAt || data.createdAt);
          if (!updatedIso) return false;
          return nowMs - new Date(updatedIso).getTime() >= QUOTA_COOLDOWN_MS;
        }
        return false;
      })
      .sort((a, b) => {
        const aTime = new Date(tsToISO(a.data.createdAt) || 0).getTime();
        const bTime = new Date(tsToISO(b.data.createdAt) || 0).getTime();
        return aTime - bTime;
      });

    for (const candidate of candidates) {
      const jobRef = candidate.doc.ref;
      const claimedJob = await db.runTransaction(async (tx) => {
        const fresh = await tx.get(jobRef);
        if (!fresh.exists) return null;
        const d = fresh.data()!;
        const leaseIso = tsToISO(d.leaseExpiresAt);
        const leaseExpired = !leaseIso || new Date(leaseIso).getTime() <= Date.now();

        const claimable =
          d.status === "PENDING" ||
          (d.status === "PROCESSING" && leaseExpired) ||
          d.status === "PAUSED_QUOTA";

        if (!claimable) return null;

        const leaseExpiresAt = Timestamp.fromDate(
          new Date(Date.now() + LEASE_DURATION_MS),
        );

        tx.update(jobRef, {
          status: "PROCESSING",
          workerId,
          startedAt: d.startedAt || FieldValue.serverTimestamp(),
          leaseExpiresAt,
          pauseReason: null,
        });

        return {
          jobId: fresh.id,
          ...d,
          status: "PROCESSING",
          workerId,
          leaseExpiresAt: leaseExpiresAt.toDate().toISOString(),
          createdAt: tsToISO(d.createdAt),
          startedAt: tsToISO(d.startedAt) || new Date().toISOString(),
        };
      });

      if (claimedJob) {
        return NextResponse.json({
          claimed: true,
          job: claimedJob,
          runtimeConfig: {
            certificateBaseUrl: CERTIFICATE_BASE_URL,
            senderName: CERTIFICATE_SENDER_NAME,
          },
        });
      }
    }

    return NextResponse.json({ claimed: false, job: null });
  } catch (error) {
    console.error("Worker claim job failed:", error);
    return NextResponse.json(
      { error: "Failed to claim certificate job" },
      { status: 500 },
    );
  }
}
