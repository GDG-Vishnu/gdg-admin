import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase";
import { verifyWorkerSecret } from "@/lib/certificates/security";
import { CERTIFICATE_COLLECTIONS } from "@/lib/certificates/constants";
import {
  archiveCertificatePdf,
  buildArchiveFolderName,
} from "@/lib/certificates/cloudinary";
import { writeCertificateAuditLog } from "@/lib/certificates/apps-script-client";
import type { AppreciationCategory, CertificateType } from "@/lib/types/certificate";

export const dynamic = "force-dynamic";

/**
 * POST /api/certificates/archive
 * Uploads the personalized certificate PDF to Cloudinary (overwrite: false,
 * reusing existing assets), stores Cloudinary metadata in `privateCertificates`,
 * and activates `publicCertificates/{certificateId}` for appreciation certificates.
 */
export async function POST(request: NextRequest) {
  if (!verifyWorkerSecret(request)) {
    return NextResponse.json({ error: "Unauthorized worker" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const internalRecordId = String(body.internalRecordId ?? "").trim();
    const pdfBase64 = String(body.pdfBase64 ?? "").trim();

    if (!internalRecordId || !pdfBase64) {
      return NextResponse.json(
        { error: "internalRecordId and pdfBase64 are required" },
        { status: 400 },
      );
    }

    if (pdfBase64.length > 15 * 1024 * 1024) {
      return NextResponse.json(
        { error: "PDF payload exceeds 15MB limit" },
        { status: 413 },
      );
    }

    const recordRef = db
      .collection(CERTIFICATE_COLLECTIONS.privateCertificates)
      .doc(internalRecordId);
    const recordSnap = await recordRef.get();
    if (!recordSnap.exists) {
      return NextResponse.json(
        { error: "Private certificate record not found" },
        { status: 404 },
      );
    }

    const record = recordSnap.data()!;
    const eventId = String(record.eventId);
    const certificateType = (record.certificateType ||
      "PARTICIPATION") as CertificateType;
    const category = (record.category || null) as AppreciationCategory | null;
    const certificateId = record.certificateId
      ? String(record.certificateId)
      : null;

    const configSnap = await db
      .collection(CERTIFICATE_COLLECTIONS.configs)
      .doc(eventId)
      .get();
    const archiveFolder =
      (configSnap.exists && configSnap.data()?.archiveFolder) ||
      buildArchiveFolderName(eventId, String(record.eventName || "Event"));

    const pdfBuffer = Buffer.from(pdfBase64, "base64");
    const archived = await archiveCertificatePdf({
      pdfBuffer,
      eventId,
      archiveFolder,
      certificateType,
      category,
      internalRecordId,
      certificateId,
    });

    await db.runTransaction(async (tx) => {
      tx.update(recordRef, {
        cloudinaryAssetId: archived.cloudinaryAssetId,
        cloudinaryPublicId: archived.cloudinaryPublicId,
        cloudinaryResourceType: archived.cloudinaryResourceType,
        cloudinaryDeliveryType: archived.cloudinaryDeliveryType,
        cloudinaryFormat: archived.cloudinaryFormat,
        cloudinaryBytes: archived.cloudinaryBytes,
        cloudinaryVersion: archived.cloudinaryVersion,
        cloudinaryUploadedAt: archived.cloudinaryUploadedAt,
        cloudinarySecureUrl: archived.cloudinarySecureUrl,
        approvedPreviewReference: archived.approvedPreviewReference,
        storageStatus: "STORED",
        errorMessage: null,
      });

      if (certificateType === "APPRECIATION" && certificateId) {
        const publicRef = db
          .collection(CERTIFICATE_COLLECTIONS.publicCertificates)
          .doc(certificateId);
        const publicSnap = await tx.get(publicRef);

        if (!publicSnap.exists) {
          tx.set(publicRef, {
            certificateId,
            recipientName: record.recipientName,
            eventName: record.eventName,
            eventId,
            eventDate: record.eventDate,
            position: record.position || "Winner",
            category: category || "GOLD",
            certificateType: "APPRECIATION",
            issuedBy: "GDG on Campus VITB",
            verificationStatus:
              record.verificationStatus === "REVOKED" ? "REVOKED" : "ACTIVE",
            issuedAt: FieldValue.serverTimestamp(),
            approvedPreviewReference:
              record.verificationStatus === "REVOKED"
                ? null
                : archived.approvedPreviewReference,
          });
        } else if (
          archived.approvedPreviewReference &&
          publicSnap.data()?.verificationStatus !== "REVOKED"
        ) {
          tx.update(publicRef, {
            approvedPreviewReference: archived.approvedPreviewReference,
          });
        }
      }
    });

    await writeCertificateAuditLog({
      eventId,
      action: "CERTIFICATE_ARCHIVED",
      actor: "apps-script-worker",
      targetId: certificateId || internalRecordId,
      details: {
        internalRecordId,
        reused: archived.reused,
        cloudinaryPublicId: archived.cloudinaryPublicId,
      },
    });

    return NextResponse.json({
      ok: true,
      reused: archived.reused,
      internalRecordId,
      certificateId,
      cloudinaryPublicId: archived.cloudinaryPublicId,
      cloudinaryAssetId: archived.cloudinaryAssetId,
      cloudinarySecureUrl: archived.cloudinarySecureUrl,
      approvedPreviewReference: archived.approvedPreviewReference,
    });
  } catch (error) {
    console.error("Archive certificate PDF failed:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to archive certificate PDF",
      },
      { status: 500 },
    );
  }
}
