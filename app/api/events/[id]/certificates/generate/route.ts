import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase";
import {
  checkRateLimit,
  requireCertificateAdmin,
} from "@/lib/certificates/security";
import {
  CERTIFICATE_COLLECTIONS,
  formatEventDateString,
  getDefaultEmailConfiguration,
  isValidGoogleSheetUrl,
  isValidGoogleSlidesUrl,
} from "@/lib/certificates/constants";
import { buildArchiveFolderName } from "@/lib/certificates/cloudinary";
import {
  callGlobalAppsScript,
  resolveAppsScriptWebAppUrl,
  writeCertificateAuditLog,
} from "@/lib/certificates/apps-script-client";
import type { GenerationMode } from "@/lib/types/certificate";

export const dynamic = "force-dynamic";

/**
 * POST /api/events/[eventId]/certificates/generate
 * Creates an atomic background certificate job in `certificateJobs`
 * and prevents duplicate concurrent submissions for the same event.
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

  const rate = checkRateLimit(`gen-cert:${admin.uid}`, 6, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Please wait ${rate.retryAfterSeconds}s before starting another job.`,
      },
      { status: 429 },
    );
  }

  try {
    const { id: eventId } = await params;
    const body = await request.json();
    const mode = (body.mode || "PARTICIPATION") as GenerationMode;

    if (!["PARTICIPATION", "APPRECIATION", "BOTH"].includes(mode)) {
      return NextResponse.json(
        { error: "Invalid generation mode" },
        { status: 400 },
      );
    }

    const needPart = mode === "PARTICIPATION" || mode === "BOTH";
    const needAppr = mode === "APPRECIATION" || mode === "BOTH";

    const partSheetUrl = String(body.participationSheetUrl ?? "").trim();
    const partSlideUrl = String(body.participationSlideUrl ?? "").trim();
    const apprSheetUrl = String(body.appreciationSheetUrl ?? "").trim();
    const apprSlideUrl = String(body.appreciationSlideUrl ?? "").trim();

    if (needPart && (!isValidGoogleSheetUrl(partSheetUrl) || !isValidGoogleSlidesUrl(partSlideUrl))) {
      return NextResponse.json(
        {
          error:
            "Valid Participation Spreadsheet and Slides URLs are required.",
        },
        { status: 400 },
      );
    }

    if (needAppr && (!isValidGoogleSheetUrl(apprSheetUrl) || !isValidGoogleSlidesUrl(apprSlideUrl))) {
      return NextResponse.json(
        {
          error:
            "Valid Appreciation Spreadsheet and Slides URLs are required.",
        },
        { status: 400 },
      );
    }

    const eventRef = db.collection("managed_events").doc(eventId);
    const configRef = db.collection(CERTIFICATE_COLLECTIONS.configs).doc(eventId);
    const [eventDoc, configDoc] = await Promise.all([
      eventRef.get(),
      configRef.get(),
    ]);

    if (!eventDoc.exists) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    const eventData = eventDoc.data()!;
    const eventName = String(eventData.title || "GDG Event");
    const eventDate = formatEventDateString(eventData.startDate);
    const archiveFolder =
      (configDoc.exists && configDoc.data()?.archiveFolder) ||
      buildArchiveFolderName(eventId, eventName);

    const defaultEmails = getDefaultEmailConfiguration();
    const configurationSnapshot = {
      participationSheetUrl: needPart ? partSheetUrl : "",
      participationSlideUrl: needPart ? partSlideUrl : "",
      appreciationSheetUrl: needAppr ? apprSheetUrl : "",
      appreciationSlideUrl: needAppr ? apprSlideUrl : "",
      worksheetConfiguration: {
        participationTab: String(
          body.worksheetConfiguration?.participationTab ?? "",
        ).trim(),
        appreciationTab: String(
          body.worksheetConfiguration?.appreciationTab ?? "",
        ).trim(),
      },
      emailConfiguration: {
        participation: {
          subject: String(
            body.emailConfiguration?.participation?.subject ||
              defaultEmails.participation.subject,
          ),
          body: String(
            body.emailConfiguration?.participation?.body ||
              defaultEmails.participation.body,
          ),
          testEmail: String(
            body.emailConfiguration?.participation?.testEmail ?? "",
          ).trim(),
        },
        appreciation: {
          subject: String(
            body.emailConfiguration?.appreciation?.subject ||
              defaultEmails.appreciation.subject,
          ),
          body: String(
            body.emailConfiguration?.appreciation?.body ||
              defaultEmails.appreciation.body,
          ),
          testEmail: String(
            body.emailConfiguration?.appreciation?.testEmail ?? "",
          ).trim(),
        },
      },
      archiveFolder,
    };

    const totalRecipients = Math.max(0, Number(body.totalRecipients ?? 0));
    const jobRef = db.collection(CERTIFICATE_COLLECTIONS.jobs).doc();

    // Prevent concurrent duplicate jobs for this event via active-job check + lock doc
    const lockRef = db
      .collection(CERTIFICATE_COLLECTIONS.configs)
      .doc(eventId)
      .collection("locks")
      .doc("active_job");

    await db.runTransaction(async (tx) => {
      const existingJobsSnap = await tx.get(
        db
          .collection(CERTIFICATE_COLLECTIONS.jobs)
          .where("eventId", "==", eventId)
          .where("status", "in", ["PENDING", "PROCESSING"]),
      );

      if (!existingJobsSnap.empty) {
        const active = existingJobsSnap.docs[0].data();
        const activeMode = active.certificateType as GenerationMode;
        const overlaps =
          activeMode === "BOTH" || mode === "BOTH" || activeMode === mode;
        if (overlaps) {
          throw new Error("CONCURRENT_JOB_EXISTS");
        }
      }

      tx.set(lockRef, {
        jobId: jobRef.id,
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.set(jobRef, {
        jobId: jobRef.id,
        eventId,
        eventName,
        eventDate,
        certificateType: mode,
        configurationSnapshot,
        status: "PENDING",
        totalRecipients,
        processedCount: 0,
        storedCount: 0,
        sentCount: 0,
        failedCount: 0,
        pendingCount: totalRecipients,
        duplicateCount: 0,
        invalidCount: 0,
        reviewCount: 0,
        pauseReason: null,
        lastError: null,
        createdBy: admin.email || admin.uid,
        createdAt: FieldValue.serverTimestamp(),
        startedAt: null,
        completedAt: null,
        leaseExpiresAt: null,
        workerId: null,
      });
    });

    await writeCertificateAuditLog({
      eventId,
      action: "JOB_CREATED",
      actor: admin.email || admin.uid,
      targetId: jobRef.id,
      details: { mode, totalRecipients },
    });

    // Optional non-blocking nudge so the global Apps Script worker starts quickly
    const appsScriptUrl =
      String(body.appsScriptWebAppUrl ?? "").trim() ||
      (await resolveAppsScriptWebAppUrl(
        configDoc.exists ? configDoc.data() : null,
      ));
    if (appsScriptUrl) {
      void callGlobalAppsScript(
        "nudgeWorker",
        { jobId: jobRef.id, eventId },
        appsScriptUrl,
      ).catch(() => {});
    }

    return NextResponse.json(
      {
        success: true,
        jobId: jobRef.id,
        status: "PENDING",
      },
      { status: 201 },
    );
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "CONCURRENT_JOB_EXISTS") {
      return NextResponse.json(
        {
          error:
            "A certificate job for this event and certificate type is already queued or running.",
        },
        { status: 409 },
      );
    }
    console.error("Generate certificate job failed:", error);
    return NextResponse.json(
      { error: "Failed to queue certificate generation job" },
      { status: 500 },
    );
  }
}
