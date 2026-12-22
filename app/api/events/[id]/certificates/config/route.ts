import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase";
import { requireCertificateAdmin } from "@/lib/certificates/security";
import {
  CERTIFICATE_COLLECTIONS,
  formatEventDateString,
  getDefaultCertificateConfigDoc,
  getDefaultEmailConfiguration,
  isValidGoogleSheetUrl,
  isValidGoogleSlidesUrl,
  tsToISO,
} from "@/lib/certificates/constants";
import { buildArchiveFolderName } from "@/lib/certificates/cloudinary";
import {
  resolveAppsScriptWebAppUrl,
  writeCertificateAuditLog,
} from "@/lib/certificates/apps-script-client";
import type { CertificateConfigDocument } from "@/lib/types/certificate";

export const dynamic = "force-dynamic";

/**
 * GET /api/events/[eventId]/certificates/config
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
    const [eventDoc, configDoc, globalAppsScriptUrl] = await Promise.all([
      db.collection("managed_events").doc(eventId).get(),
      db.collection(CERTIFICATE_COLLECTIONS.configs).doc(eventId).get(),
      resolveAppsScriptWebAppUrl(),
    ]);

    if (!eventDoc.exists) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    const eventData = eventDoc.data()!;
    const defaultArchiveFolder = buildArchiveFolderName(
      eventId,
      String(eventData.title || "Event"),
    );

    const defaults = getDefaultCertificateConfigDoc(eventId, defaultArchiveFolder);
    const stored = configDoc.exists ? configDoc.data()! : null;

    const config: CertificateConfigDocument = stored
      ? {
          eventId,
          participationSheetUrl: stored.participationSheetUrl || "",
          participationSlideUrl: stored.participationSlideUrl || "",
          appreciationSheetUrl: stored.appreciationSheetUrl || "",
          appreciationSlideUrl: stored.appreciationSlideUrl || "",
          worksheetConfiguration: {
            participationTab:
              stored.worksheetConfiguration?.participationTab || "",
            appreciationTab:
              stored.worksheetConfiguration?.appreciationTab || "",
          },
          emailConfiguration: {
            participation: {
              subject:
                stored.emailConfiguration?.participation?.subject ||
                defaults.emailConfiguration.participation.subject,
              body:
                stored.emailConfiguration?.participation?.body ||
                defaults.emailConfiguration.participation.body,
              testEmail:
                stored.emailConfiguration?.participation?.testEmail || "",
            },
            appreciation: {
              subject:
                stored.emailConfiguration?.appreciation?.subject ||
                defaults.emailConfiguration.appreciation.subject,
              body:
                stored.emailConfiguration?.appreciation?.body ||
                defaults.emailConfiguration.appreciation.body,
              testEmail:
                stored.emailConfiguration?.appreciation?.testEmail || "",
            },
          },
          archiveFolder: stored.archiveFolder || defaultArchiveFolder,
          appsScriptWebAppUrl:
            stored.appsScriptWebAppUrl || globalAppsScriptUrl || "",
          updatedBy: stored.updatedBy || "",
          createdAt: tsToISO(stored.createdAt),
          updatedAt: tsToISO(stored.updatedAt),
        }
      : {
          ...defaults,
          appsScriptWebAppUrl: globalAppsScriptUrl || "",
        };

    return NextResponse.json({
      event: {
        eventId,
        title: eventData.title || "",
        startDate: tsToISO(eventData.startDate),
        formattedDate: formatEventDateString(eventData.startDate),
        eventType: eventData.eventType || "WORKSHOP",
        venue: eventData.venue || "TBD",
        status: eventData.status || "UPCOMING",
      },
      admin: {
        uid: admin.uid,
        email: admin.email,
        name: admin.name,
      },
      config,
      appsScriptConfigured: Boolean(
        config.appsScriptWebAppUrl || globalAppsScriptUrl,
      ),
    });
  } catch (error) {
    console.error("GET certificate config failed:", error);
    return NextResponse.json(
      { error: "Failed to load certificate configuration" },
      { status: 500 },
    );
  }
}

/**
 * POST /api/events/[eventId]/certificates/config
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

    const eventDoc = await db.collection("managed_events").doc(eventId).get();
    if (!eventDoc.exists) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }
    const eventData = eventDoc.data()!;

    const participationSheetUrl = String(body.participationSheetUrl ?? "").trim();
    const participationSlideUrl = String(body.participationSlideUrl ?? "").trim();
    const appreciationSheetUrl = String(body.appreciationSheetUrl ?? "").trim();
    const appreciationSlideUrl = String(body.appreciationSlideUrl ?? "").trim();
    const appsScriptWebAppUrl = String(body.appsScriptWebAppUrl ?? "").trim();

    if (participationSheetUrl && !isValidGoogleSheetUrl(participationSheetUrl)) {
      return NextResponse.json(
        { error: "Invalid Participation Google Spreadsheet URL" },
        { status: 400 },
      );
    }
    if (participationSlideUrl && !isValidGoogleSlidesUrl(participationSlideUrl)) {
      return NextResponse.json(
        { error: "Invalid Participation Google Slides URL" },
        { status: 400 },
      );
    }
    if (appreciationSheetUrl && !isValidGoogleSheetUrl(appreciationSheetUrl)) {
      return NextResponse.json(
        { error: "Invalid Appreciation Google Spreadsheet URL" },
        { status: 400 },
      );
    }
    if (appreciationSlideUrl && !isValidGoogleSlidesUrl(appreciationSlideUrl)) {
      return NextResponse.json(
        { error: "Invalid Appreciation Google Slides URL" },
        { status: 400 },
      );
    }
    if (
      appsScriptWebAppUrl &&
      !/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/i.test(
        appsScriptWebAppUrl,
      )
    ) {
      return NextResponse.json(
        {
          error:
            "Apps Script Web App URL must be a valid https://script.google.com/macros/s/.../exec URL",
        },
        { status: 400 },
      );
    }

    const configRef = db.collection(CERTIFICATE_COLLECTIONS.configs).doc(eventId);
    const existingSnap = await configRef.get();
    const existingData = existingSnap.exists ? existingSnap.data() : null;

    // Preserve the original archiveFolder so event renames never create duplicate Cloudinary folders
    const archiveFolder =
      existingData?.archiveFolder ||
      buildArchiveFolderName(eventId, String(eventData.title || "Event"));

    const defaultEmails = getDefaultEmailConfiguration();
    const payload = {
      eventId,
      participationSheetUrl,
      participationSlideUrl,
      appreciationSheetUrl,
      appreciationSlideUrl,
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
      appsScriptWebAppUrl,
      updatedBy: admin.email || admin.uid,
      updatedAt: FieldValue.serverTimestamp(),
      ...(existingSnap.exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
    };

    await configRef.set(payload, { merge: true });

    if (appsScriptWebAppUrl) {
      await db
        .collection(CERTIFICATE_COLLECTIONS.systemSettings)
        .doc(CERTIFICATE_COLLECTIONS.settingsDocId)
        .set(
          {
            appsScriptWebAppUrl,
            updatedBy: admin.email || admin.uid,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
    }

    await writeCertificateAuditLog({
      eventId,
      action: "CONFIG_SAVED",
      actor: admin.email || admin.uid,
      targetId: eventId,
      details: {
        hasParticipation: Boolean(participationSheetUrl && participationSlideUrl),
        hasAppreciation: Boolean(appreciationSheetUrl && appreciationSlideUrl),
        archiveFolder,
      },
    });

    const saved = await configRef.get();
    const savedData = saved.data()!;

    return NextResponse.json({
      success: true,
      config: {
        ...savedData,
        createdAt: tsToISO(savedData.createdAt),
        updatedAt: tsToISO(savedData.updatedAt),
      },
    });
  } catch (error) {
    console.error("POST certificate config failed:", error);
    return NextResponse.json(
      { error: "Failed to save certificate configuration" },
      { status: 500 },
    );
  }
}
