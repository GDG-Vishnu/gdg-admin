import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "@/lib/firebase";
import {
  buildIdempotencyKey,
  buildInternalRecordId,
  reserveUniqueCertificateId,
  verifyWorkerSecret,
} from "@/lib/certificates/security";
import {
  CERTIFICATE_COLLECTIONS,
  isValidEmail,
  normalizeAppreciationPosition,
  normalizeEmail,
  normalizeName,
} from "@/lib/certificates/constants";
import {
  buildVerificationUrl,
  generateCertificateQrCode,
} from "@/lib/certificates/qr";
import type { CertificateType } from "@/lib/types/certificate";

export const dynamic = "force-dynamic";

interface BatchRecipientInput {
  rowNumber?: number;
  name: string;
  email: string;
  certificateType: CertificateType;
  position?: string;
}

/**
 * POST /api/certificates/issue-batch
 * Idempotently reserves certificate records in Firebase before PDF generation.
 * Enforces all 10 duplicate-prevention & retry rules.
 */
export async function POST(request: NextRequest) {
  if (!verifyWorkerSecret(request)) {
    return NextResponse.json({ error: "Unauthorized worker" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const eventId = String(body.eventId ?? "").trim();
    const eventName = String(body.eventName ?? "").trim();
    const eventDate = String(body.eventDate ?? "").trim();
    const jobId = String(body.jobId ?? "").trim();
    const recipients: BatchRecipientInput[] = Array.isArray(body.recipients)
      ? body.recipients
      : [];

    if (!eventId || recipients.length === 0) {
      return NextResponse.json(
        { error: "eventId and non-empty recipients array are required" },
        { status: 400 },
      );
    }

    if (recipients.length > 50) {
      return NextResponse.json(
        { error: "Batch size cannot exceed 50 recipients per request" },
        { status: 400 },
      );
    }

    const results: Record<string, unknown>[] = [];

    for (const item of recipients) {
      const name = normalizeName(item.name);
      const email = normalizeEmail(item.email);
      const certificateType: CertificateType =
        item.certificateType === "APPRECIATION"
          ? "APPRECIATION"
          : "PARTICIPATION";

      if (!name || !isValidEmail(email)) {
        results.push({
          rowNumber: item.rowNumber ?? null,
          email,
          name,
          certificateType,
          action: "INVALID",
          sheetStatus: "INVALID",
          errorMessage: !name
            ? "Recipient name is missing"
            : "Recipient email is invalid",
        });
        continue;
      }

      const normalizedPos =
        certificateType === "APPRECIATION"
          ? normalizeAppreciationPosition(item.position)
          : null;

      if (certificateType === "APPRECIATION" && !normalizedPos) {
        results.push({
          rowNumber: item.rowNumber ?? null,
          email,
          name,
          certificateType,
          action: "INVALID",
          sheetStatus: "INVALID",
          errorMessage: `Invalid appreciation position: "${item.position ?? ""}"`,
        });
        continue;
      }

      const idempotencyKey = buildIdempotencyKey(eventId, email, certificateType);
      const internalRecordId = buildInternalRecordId(
        eventId,
        email,
        certificateType,
      );
      const recordRef = db
        .collection(CERTIFICATE_COLLECTIONS.privateCertificates)
        .doc(internalRecordId);

      // Reserve potential unique 16-char hex ID in advance if appreciation record might be new
      const candidateHexId =
        certificateType === "APPRECIATION"
          ? await reserveUniqueCertificateId()
          : null;

      const decision = await db.runTransaction(async (tx) => {
        const snap = await tx.get(recordRef);

        if (snap.exists) {
          const existing = snap.data()!;

          // Case 10: Uncertain interruption — requires manual admin reconciliation
          if (existing.emailStatus === "REVIEW") {
            return {
              action: "REVIEW",
              sheetStatus: "REVIEW",
              internalRecordId,
              certificateId: existing.certificateId || null,
              verificationUrl: existing.verificationUrl || null,
              errorMessage:
                existing.errorMessage ||
                "Uncertain prior email delivery — manual review required",
            };
          }

          // Case 7: Same person listed with a different appreciation position
          if (
            certificateType === "APPRECIATION" &&
            normalizedPos &&
            existing.category &&
            existing.category !== normalizedPos.category
          ) {
            const msg = `Multiple appreciation positions detected (${existing.position} vs ${normalizedPos.displayPosition})`;
            tx.update(recordRef, {
              emailStatus: "REVIEW",
              errorMessage: msg,
            });
            return {
              action: "REVIEW",
              sheetStatus: "REVIEW",
              internalRecordId,
              certificateId: existing.certificateId || null,
              verificationUrl: existing.verificationUrl || null,
              errorMessage: msg,
            };
          }

          // Case 1 & 4: Already generated and sent
          if (existing.emailStatus === "SENT") {
            return {
              action: "SKIP",
              sheetStatus: "SENT",
              internalRecordId,
              certificateId: existing.certificateId || null,
              verificationUrl: existing.verificationUrl || null,
              cloudinarySecureUrl: existing.cloudinarySecureUrl || null,
              sentAt: existing.sentAt || null,
            };
          }

          // Case 2: Stored in Cloudinary, email not sent yet — reuse existing PDF
          if (
            existing.storageStatus === "STORED" &&
            existing.cloudinaryPublicId
          ) {
            tx.update(recordRef, {
              emailStatus: "PROCESSING",
              jobId: jobId || existing.jobId || null,
            });
            return {
              action: "RETRY_EMAIL_ONLY",
              sheetStatus: "STORED",
              internalRecordId,
              certificateId: existing.certificateId || null,
              verificationUrl: existing.verificationUrl || null,
              position: existing.position || normalizedPos?.displayPosition || null,
              category: existing.category || normalizedPos?.category || null,
              cloudinaryPublicId: existing.cloudinaryPublicId,
              cloudinaryResourceType: existing.cloudinaryResourceType || "image",
              cloudinaryDeliveryType:
                existing.cloudinaryDeliveryType || "authenticated",
              cloudinarySecureUrl: existing.cloudinarySecureUrl || null,
            };
          }

          // Case 3: Record/ID exists, generation or storage failed — reuse ID
          const existingCertId =
            existing.certificateId || candidateHexId || null;
          const existingVerificationUrl =
            existingCertId && certificateType === "APPRECIATION"
              ? buildVerificationUrl(existingCertId)
              : null;

          tx.update(recordRef, {
            recipientName: name,
            certificateId: existingCertId,
            verificationUrl: existingVerificationUrl,
            emailStatus: "PROCESSING",
            jobId: jobId || existing.jobId || null,
          });

          return {
            action: "GENERATE_AND_STORE",
            sheetStatus: "PROCESSING",
            internalRecordId,
            certificateId: existingCertId,
            verificationUrl: existingVerificationUrl,
            position: normalizedPos?.displayPosition || null,
            category: normalizedPos?.category || null,
            slideIndex: normalizedPos?.slideIndex ?? 0,
          };
        }

        // New record reservation
        const verificationUrl =
          certificateType === "APPRECIATION" && candidateHexId
            ? buildVerificationUrl(candidateHexId)
            : null;

        tx.set(recordRef, {
          internalRecordId,
          certificateId: candidateHexId,
          eventId,
          eventName,
          eventDate,
          recipientName: name,
          recipientEmail: email,
          certificateType,
          position: normalizedPos?.displayPosition || null,
          category: normalizedPos?.category || null,
          idempotencyKey,
          verificationUrl,
          cloudinaryAssetId: null,
          cloudinaryPublicId: null,
          cloudinaryResourceType: null,
          cloudinaryDeliveryType: null,
          cloudinaryFormat: null,
          cloudinaryBytes: null,
          cloudinaryVersion: null,
          cloudinaryUploadedAt: null,
          cloudinarySecureUrl: null,
          approvedPreviewReference: null,
          storageStatus: "PENDING",
          emailStatus: "PROCESSING",
          verificationStatus:
            certificateType === "APPRECIATION" ? "ACTIVE" : null,
          generatedAt: FieldValue.serverTimestamp(),
          sentAt: null,
          errorMessage: null,
          retryCount: 0,
          jobId: jobId || null,
        });

        return {
          action: "GENERATE_AND_STORE",
          sheetStatus: "PROCESSING",
          internalRecordId,
          certificateId: candidateHexId,
          verificationUrl,
          position: normalizedPos?.displayPosition || null,
          category: normalizedPos?.category || null,
          slideIndex: normalizedPos?.slideIndex ?? 0,
        };
      });

      // Attach QR PNG base64 when appreciation generation is needed
      let qrBase64Png = "";
      if (
        decision.action === "GENERATE_AND_STORE" &&
        certificateType === "APPRECIATION" &&
        decision.certificateId
      ) {
        const qr = await generateCertificateQrCode(String(decision.certificateId));
        qrBase64Png = qr.base64Png;
      }

      results.push({
        rowNumber: item.rowNumber ?? null,
        name,
        email,
        certificateType,
        ...decision,
        qrBase64Png,
      });
    }

    return NextResponse.json({ ok: true, results });
  } catch (error) {
    console.error("Issue batch failed:", error);
    return NextResponse.json(
      { error: "Failed to process certificate batch" },
      { status: 500 },
    );
  }
}
