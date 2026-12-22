import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase";
import { requireCertificateAdmin } from "@/lib/certificates/security";
import {
  CERTIFICATE_COLLECTIONS,
  tsToISO,
} from "@/lib/certificates/constants";
import type { PrivateCertificateDocument } from "@/lib/types/certificate";

export const dynamic = "force-dynamic";

/**
 * GET /api/events/[eventId]/certificates/history
 * Paginated, searchable, filterable history of certificates for an event.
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
    const { searchParams } = new URL(request.url);

    const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, parseInt(searchParams.get("limit") ?? "15", 10) || 15),
    );
    const search = (searchParams.get("search") ?? "").trim().toLowerCase();
    const typeFilter = searchParams.get("type") ?? "ALL";
    const emailStatusFilter = searchParams.get("emailStatus") ?? "ALL";
    const isAll = searchParams.get("all") === "true";
    const includeAudit = searchParams.get("includeAudit") === "true";

    const snap = await db
      .collection(CERTIFICATE_COLLECTIONS.privateCertificates)
      .where("eventId", "==", eventId)
      .get();

    let records: PrivateCertificateDocument[] = snap.docs.map((doc) => {
      const d = doc.data();
      return {
        internalRecordId: doc.id,
        certificateId: d.certificateId || null,
        eventId: d.eventId || eventId,
        eventName: d.eventName || "",
        eventDate: d.eventDate || "",
        recipientName: d.recipientName || "",
        recipientEmail: d.recipientEmail || "",
        certificateType: d.certificateType || "PARTICIPATION",
        position: d.position || null,
        category: d.category || null,
        idempotencyKey: d.idempotencyKey || "",
        verificationUrl: d.verificationUrl || null,
        cloudinaryAssetId: d.cloudinaryAssetId || null,
        cloudinaryPublicId: d.cloudinaryPublicId || null,
        cloudinaryResourceType: d.cloudinaryResourceType || null,
        cloudinaryDeliveryType: d.cloudinaryDeliveryType || null,
        cloudinaryFormat: d.cloudinaryFormat || null,
        cloudinaryBytes: d.cloudinaryBytes ?? null,
        cloudinaryVersion: d.cloudinaryVersion ?? null,
        cloudinaryUploadedAt: tsToISO(d.cloudinaryUploadedAt),
        cloudinarySecureUrl: d.cloudinarySecureUrl || null,
        approvedPreviewReference: d.approvedPreviewReference || null,
        storageStatus: d.storageStatus || "PENDING",
        emailStatus: d.emailStatus || "PENDING",
        verificationStatus: d.verificationStatus || undefined,
        revokedReason: d.revokedReason || null,
        revokedBy: d.revokedBy || null,
        revokedAt: tsToISO(d.revokedAt),
        generatedAt: tsToISO(d.generatedAt),
        sentAt: tsToISO(d.sentAt),
        errorMessage: d.errorMessage || null,
        retryCount: Number(d.retryCount || 0),
        jobId: d.jobId || null,
      };
    });

    records.sort((a, b) =>
      (b.generatedAt || "").localeCompare(a.generatedAt || ""),
    );

    if (search) {
      records = records.filter(
        (r) =>
          r.recipientName.toLowerCase().includes(search) ||
          r.recipientEmail.toLowerCase().includes(search) ||
          (r.certificateId || "").toLowerCase().includes(search) ||
          (r.position || "").toLowerCase().includes(search) ||
          r.internalRecordId.toLowerCase().includes(search),
      );
    }

    if (typeFilter === "PARTICIPATION" || typeFilter === "APPRECIATION") {
      records = records.filter((r) => r.certificateType === typeFilter);
    }

    if (
      ["PENDING", "PROCESSING", "SENT", "FAILED", "REVIEW"].includes(
        emailStatusFilter,
      )
    ) {
      records = records.filter((r) => r.emailStatus === emailStatusFilter);
    }

    const totalItems = records.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / limit));
    const safePage = Math.min(page, totalPages);
    const data = isAll
      ? records
      : records.slice((safePage - 1) * limit, safePage * limit);

    let auditLogs: Record<string, unknown>[] = [];
    if (includeAudit) {
      const auditSnap = await db
        .collection(CERTIFICATE_COLLECTIONS.auditLogs)
        .where("eventId", "==", eventId)
        .get();
      auditLogs = auditSnap.docs
        .map((doc) => {
          const d = doc.data();
          return {
            auditId: doc.id,
            eventId: d.eventId,
            action: d.action,
            actor: d.actor,
            targetId: d.targetId || null,
            details: d.details || {},
            createdAt: tsToISO(d.createdAt),
          };
        })
        .sort((a, b) =>
          String(b.createdAt || "").localeCompare(String(a.createdAt || "")),
        )
        .slice(0, 100);
    }

    return NextResponse.json({
      data,
      pagination: {
        page: safePage,
        limit,
        totalItems,
        totalPages,
      },
      auditLogs,
    });
  } catch (error) {
    console.error("GET certificate history failed:", error);
    return NextResponse.json(
      { error: "Failed to fetch certificate history" },
      { status: 500 },
    );
  }
}
