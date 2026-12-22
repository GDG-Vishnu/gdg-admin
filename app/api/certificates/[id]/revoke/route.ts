import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase";
import { requireCertificateAdmin } from "@/lib/certificates/security";
import { CERTIFICATE_COLLECTIONS } from "@/lib/certificates/constants";
import { writeCertificateAuditLog } from "@/lib/certificates/apps-script-client";

export const dynamic = "force-dynamic";

/**
 * POST /api/certificates/[id]/revoke
 * Revokes an appreciation certificate in both `publicCertificates` and
 * `privateCertificates` while preserving the official Cloudinary PDF archive.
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
    const reason = String(body.reason ?? "Revoked by administrator").trim();

    const privateRef = db
      .collection(CERTIFICATE_COLLECTIONS.privateCertificates)
      .doc(id);
    const snap = await privateRef.get();

    if (!snap.exists) {
      return NextResponse.json(
        { error: "Certificate record not found" },
        { status: 404 },
      );
    }

    const record = snap.data()!;
    if (record.certificateType !== "APPRECIATION" || !record.certificateId) {
      return NextResponse.json(
        {
          error:
            "Only appreciation certificates with public verification IDs can be revoked.",
        },
        { status: 400 },
      );
    }

    const certificateId = String(record.certificateId);
    const publicRef = db
      .collection(CERTIFICATE_COLLECTIONS.publicCertificates)
      .doc(certificateId);

    await db.runTransaction(async (tx) => {
      const publicSnap = await tx.get(publicRef);
      tx.update(privateRef, {
        verificationStatus: "REVOKED",
        revokedReason: reason,
        revokedBy: admin.email || admin.uid,
        revokedAt: FieldValue.serverTimestamp(),
      });

      if (publicSnap.exists) {
        tx.update(publicRef, {
          verificationStatus: "REVOKED",
          approvedPreviewReference: null,
          revokedAt: FieldValue.serverTimestamp(),
        });
      }
    });

    await writeCertificateAuditLog({
      eventId: String(record.eventId),
      action: "CERTIFICATE_REVOKED",
      actor: admin.email || admin.uid,
      targetId: certificateId,
      details: { internalRecordId: id, reason },
    });

    return NextResponse.json({
      success: true,
      certificateId,
      verificationStatus: "REVOKED",
    });
  } catch (error) {
    console.error("Revoke certificate failed:", error);
    return NextResponse.json(
      { error: "Failed to revoke certificate" },
      { status: 500 },
    );
  }
}
