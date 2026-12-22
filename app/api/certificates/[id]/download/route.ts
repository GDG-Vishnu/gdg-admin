import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase";
import { requireCertificateAdmin } from "@/lib/certificates/security";
import { CERTIFICATE_COLLECTIONS } from "@/lib/certificates/constants";
import { createAdminDownloadUrl } from "@/lib/certificates/cloudinary";

export const dynamic = "force-dynamic";

/**
 * GET /api/certificates/[id]/download
 * Generates a short-lived signed Cloudinary URL for authorized admins to
 * inspect or download an archived certificate PDF.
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
    const { id } = await params;
    const snap = await db
      .collection(CERTIFICATE_COLLECTIONS.privateCertificates)
      .doc(id)
      .get();

    if (!snap.exists) {
      return NextResponse.json(
        { error: "Certificate not found" },
        { status: 404 },
      );
    }

    const record = snap.data()!;
    if (!record.cloudinaryPublicId || record.storageStatus !== "STORED") {
      return NextResponse.json(
        { error: "Certificate PDF has not been archived in Cloudinary yet." },
        { status: 404 },
      );
    }

    const signedUrl = createAdminDownloadUrl(
      String(record.cloudinaryPublicId),
      String(record.cloudinaryResourceType || "image"),
      String(record.cloudinaryDeliveryType || "authenticated"),
      String(record.cloudinaryFormat || "pdf"),
    );

    const mode = new URL(request.url).searchParams.get("mode");
    if (mode === "json") {
      return NextResponse.json({ url: signedUrl });
    }

    return NextResponse.redirect(signedUrl);
  } catch (error) {
    console.error("Admin certificate download failed:", error);
    return NextResponse.json(
      { error: "Failed to generate download link" },
      { status: 500 },
    );
  }
}
