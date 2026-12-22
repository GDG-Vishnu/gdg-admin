import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase";
import { publicCorsHeaders } from "@/lib/cors";
import {
  checkRateLimit,
  getClientIp,
} from "@/lib/certificates/security";
import {
  CERTIFICATE_BASE_URL,
  CERTIFICATE_COLLECTIONS,
  isValidCertificateId,
  tsToISO,
} from "@/lib/certificates/constants";

export const dynamic = "force-dynamic";

export async function OPTIONS(request: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: publicCorsHeaders(request.headers.get("origin")),
  });
}

/**
 * GET /api/certificates/verify/[certificateId]
 * Public, login-free verification endpoint consumed by https://www.gdgvitb.in/certificates/{certificateId}.
 * Strictly reads ONLY `publicCertificates` and never exposes private metadata.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ certificateId: string }> },
) {
  const origin = request.headers.get("origin");
  const corsHeaders = publicCorsHeaders(origin);

  const ip = getClientIp(request);
  const rate = checkRateLimit(`verify-cert:${ip}`, 60, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        valid: false,
        status: "RATE_LIMITED",
        error: "Too many verification requests. Please try again shortly.",
      },
      {
        status: 429,
        headers: {
          ...corsHeaders,
          "Retry-After": String(rate.retryAfterSeconds),
        },
      },
    );
  }

  try {
    const { certificateId } = await params;
    const normalizedId = (certificateId || "").trim().toUpperCase();

    if (!isValidCertificateId(normalizedId)) {
      return NextResponse.json(
        {
          valid: false,
          status: "INVALID_FORMAT",
          error:
            "Certificate ID must be a 16-character hexadecimal identifier.",
        },
        { status: 400, headers: corsHeaders },
      );
    }

    const doc = await db
      .collection(CERTIFICATE_COLLECTIONS.publicCertificates)
      .doc(normalizedId)
      .get();

    if (!doc.exists) {
      return NextResponse.json(
        {
          valid: false,
          status: "NOT_FOUND",
          certificateId: normalizedId,
          error: "No certificate found for this ID.",
        },
        { status: 404, headers: corsHeaders },
      );
    }

    const d = doc.data()!;
    const verificationStatus =
      d.verificationStatus === "REVOKED" ? "REVOKED" : "ACTIVE";
    const isRevoked = verificationStatus === "REVOKED";

    return NextResponse.json(
      {
        valid: !isRevoked,
        status: verificationStatus,
        verificationUrl: `${CERTIFICATE_BASE_URL}/${normalizedId}`,
        certificate: {
          certificateId: normalizedId,
          recipientName: d.recipientName || "",
          eventName: d.eventName || "",
          eventId: d.eventId || "",
          eventDate: d.eventDate || "",
          position: d.position || "",
          category: d.category || "GOLD",
          certificateType: "APPRECIATION",
          issuedBy: d.issuedBy || "GDG on Campus VITB",
          verificationStatus,
          issuedAt: tsToISO(d.issuedAt),
          revokedAt: isRevoked ? tsToISO(d.revokedAt) : null,
          approvedPreviewReference: isRevoked
            ? null
            : d.approvedPreviewReference || null,
        },
      },
      { status: 200, headers: corsHeaders },
    );
  } catch (error) {
    console.error("Verify certificate failed:", error);
    return NextResponse.json(
      {
        valid: false,
        status: "ERROR",
        error: "Unable to verify certificate at this time.",
      },
      { status: 500, headers: corsHeaders },
    );
  }
}
