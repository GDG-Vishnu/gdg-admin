import { v2 as cloudinary } from "cloudinary";
import { CLOUDINARY_CERTIFICATE_FOLDER } from "@/lib/certificates/constants";
import type {
  AppreciationCategory,
  CertificateType,
} from "@/lib/types/certificate";

function configureCloudinary() {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

export function isCloudinaryConfigured(): boolean {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET,
  );
}

/**
 * Builds the stable archive folder segment for an event:
 *   {Event-ID}-{Event-Name}
 * Persisted on `certificateConfigs/{eventId}.archiveFolder` so renaming the
 * event later never creates duplicate Cloudinary folders.
 */
export function buildArchiveFolderName(
  eventId: string,
  eventTitle: string,
): string {
  const slug = (eventTitle || "Event")
    .trim()
    .replace(/[^a-zA-Z0-9\s._-]+/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return `${eventId}-${slug || "Event"}`;
}

/**
 * Builds the human-auditable Cloudinary asset folder path:
 *   GDG-VITB-Certificates/{Event-ID}-{Event-Name}/Participation
 *   GDG-VITB-Certificates/{Event-ID}-{Event-Name}/Appreciation/Gold|Silver|Bronze
 */
export function buildCloudinaryAssetFolder(
  archiveFolder: string,
  certificateType: CertificateType,
  category?: AppreciationCategory | null,
): string {
  if (certificateType === "PARTICIPATION") {
    return `${CLOUDINARY_CERTIFICATE_FOLDER}/${archiveFolder}/Participation`;
  }
  const tier =
    category === "GOLD"
      ? "Gold"
      : category === "SILVER"
        ? "Silver"
        : "Bronze";
  return `${CLOUDINARY_CERTIFICATE_FOLDER}/${archiveFolder}/Appreciation/${tier}`;
}

/**
 * Builds the deterministic Cloudinary public_id:
 *   Participation: gdg-certificates/{eventId}/participation/{internalRecordId}
 *   Appreciation:  gdg-certificates/{eventId}/appreciation/{certificateId}
 */
export function buildCloudinaryPublicId(
  eventId: string,
  certificateType: CertificateType,
  internalRecordId: string,
  certificateId?: string | null,
): string {
  if (certificateType === "PARTICIPATION") {
    return `gdg-certificates/${eventId}/participation/${internalRecordId}`;
  }
  if (!certificateId) {
    throw new Error("certificateId is required for appreciation public_id");
  }
  return `gdg-certificates/${eventId}/appreciation/${certificateId}`;
}

export interface ArchivePdfInput {
  pdfBuffer: Buffer;
  eventId: string;
  archiveFolder: string;
  certificateType: CertificateType;
  category?: AppreciationCategory | null;
  internalRecordId: string;
  certificateId?: string | null;
}

export interface ArchivePdfResult {
  reused: boolean;
  cloudinaryAssetId: string;
  cloudinaryPublicId: string;
  cloudinaryResourceType: string;
  cloudinaryDeliveryType: string;
  cloudinaryFormat: string;
  cloudinaryBytes: number;
  cloudinaryVersion: number;
  cloudinaryUploadedAt: string;
  cloudinarySecureUrl: string;
  approvedPreviewReference: string | null;
}

async function findExistingPdfAsset(
  publicId: string,
): Promise<Record<string, unknown> | null> {
  for (const resourceType of ["image", "raw"] as const) {
    for (const deliveryType of ["authenticated", "upload"] as const) {
      try {
        const res = await cloudinary.api.resource(publicId, {
          resource_type: resourceType,
          type: deliveryType,
        });
        if (res?.public_id) {
          return res as Record<string, unknown>;
        }
      } catch {
        // Not found under this (resource_type, type) tuple
      }
    }
  }
  return null;
}

/**
 * Archives a generated certificate PDF in Cloudinary using `overwrite: false`
 * and deterministic public IDs. If the asset already exists, verifies and
 * reuses it without re-uploading.
 *
 * Official archived PDFs use `type: "authenticated"` so permanent raw URLs are
 * never exposed publicly. Active appreciation certificates also receive a
 * derived public page-1 PNG preview reference for https://www.gdgvitb.in/certificates.
 */
export async function archiveCertificatePdf(
  input: ArchivePdfInput,
): Promise<ArchivePdfResult> {
  if (!isCloudinaryConfigured()) {
    throw new Error("Cloudinary environment variables are not configured");
  }
  configureCloudinary();

  const publicId = buildCloudinaryPublicId(
    input.eventId,
    input.certificateType,
    input.internalRecordId,
    input.certificateId,
  );
  const assetFolder = buildCloudinaryAssetFolder(
    input.archiveFolder,
    input.certificateType,
    input.category,
  );

  // 1. Check if asset already exists to prevent duplicate uploads
  const existing = await findExistingPdfAsset(publicId);
  if (existing) {
    const resourceType = String(existing.resource_type || "image");
    const deliveryType = String(existing.type || "authenticated");
    const previewRef =
      input.certificateType === "APPRECIATION" && input.certificateId
        ? await ensurePublicAppreciationPreview(
            publicId,
            resourceType,
            deliveryType,
            input.eventId,
            input.certificateId,
          )
        : null;

    return {
      reused: true,
      cloudinaryAssetId: String(existing.asset_id || ""),
      cloudinaryPublicId: String(existing.public_id || publicId),
      cloudinaryResourceType: resourceType,
      cloudinaryDeliveryType: deliveryType,
      cloudinaryFormat: String(existing.format || "pdf"),
      cloudinaryBytes: Number(existing.bytes || input.pdfBuffer.length),
      cloudinaryVersion: Number(existing.version || 1),
      cloudinaryUploadedAt: String(
        existing.created_at || new Date().toISOString(),
      ),
      cloudinarySecureUrl: String(existing.secure_url || ""),
      approvedPreviewReference: previewRef,
    };
  }

  // 2. Upload PDF with overwrite: false and authenticated access control
  const dataUri = `data:application/pdf;base64,${input.pdfBuffer.toString("base64")}`;
  let uploaded: Record<string, unknown>;
  try {
    uploaded = (await cloudinary.uploader.upload(dataUri, {
      public_id: publicId,
      asset_folder: assetFolder,
      resource_type: "image",
      type: "authenticated",
      format: "pdf",
      overwrite: false,
      unique_filename: false,
      use_filename: false,
    })) as Record<string, unknown>;
  } catch (imageErr) {
    // Fallback to raw resource_type if Cloudinary rejects PDF under image resource_type
    try {
      uploaded = (await cloudinary.uploader.upload(dataUri, {
        public_id: publicId,
        asset_folder: assetFolder,
        resource_type: "raw",
        type: "authenticated",
        overwrite: false,
        unique_filename: false,
        use_filename: false,
      })) as Record<string, unknown>;
    } catch {
      throw imageErr;
    }
  }

  const resourceType = String(uploaded.resource_type || "image");
  const deliveryType = String(uploaded.type || "authenticated");
  const approvedPreviewReference =
    input.certificateType === "APPRECIATION" && input.certificateId
      ? await ensurePublicAppreciationPreview(
          String(uploaded.public_id || publicId),
          resourceType,
          deliveryType,
          input.eventId,
          input.certificateId,
        )
      : null;

  return {
    reused: false,
    cloudinaryAssetId: String(uploaded.asset_id || ""),
    cloudinaryPublicId: String(uploaded.public_id || publicId),
    cloudinaryResourceType: resourceType,
    cloudinaryDeliveryType: deliveryType,
    cloudinaryFormat: String(uploaded.format || "pdf"),
    cloudinaryBytes: Number(uploaded.bytes || input.pdfBuffer.length),
    cloudinaryVersion: Number(uploaded.version || 1),
    cloudinaryUploadedAt: String(
      uploaded.created_at || new Date().toISOString(),
    ),
    cloudinarySecureUrl: String(uploaded.secure_url || ""),
    approvedPreviewReference,
  };
}

/**
 * Generates/returns an approved public PNG preview reference for an active
 * appreciation certificate without exposing the private authenticated PDF URL.
 */
async function ensurePublicAppreciationPreview(
  pdfPublicId: string,
  resourceType: string,
  deliveryType: string,
  eventId: string,
  certificateId: string,
): Promise<string | null> {
  if (resourceType !== "image") {
    return null;
  }

  try {
    const previewPublicId = `gdg-certificates/${eventId}/previews/${certificateId}`;
    try {
      const existingPreview = await cloudinary.api.resource(previewPublicId, {
        resource_type: "image",
        type: "upload",
      });
      if (existingPreview?.secure_url) {
        return String(existingPreview.secure_url);
      }
    } catch {
      // Preview not created yet
    }

    // Generate a signed page-1 PNG URL from the authenticated PDF and store a public preview copy
    const signedPageOneUrl = cloudinary.url(pdfPublicId, {
      resource_type: "image",
      type: deliveryType,
      format: "png",
      page: 1,
      width: 1400,
      crop: "scale",
      sign_url: true,
      secure: true,
    });

    const previewRes = await cloudinary.uploader.upload(signedPageOneUrl, {
      public_id: previewPublicId,
      asset_folder: `${CLOUDINARY_CERTIFICATE_FOLDER}/Public-Previews/${eventId}`,
      resource_type: "image",
      type: "upload",
      format: "png",
      overwrite: false,
      unique_filename: false,
    });

    return String(previewRes.secure_url || "");
  } catch (err) {
    console.warn("Could not generate public preview PNG:", err);
    return null;
  }
}

/**
 * Creates a short-lived signed download URL for an authorized administrator
 * to view/download an archived certificate PDF.
 */
export function createAdminDownloadUrl(
  publicId: string,
  resourceType = "image",
  deliveryType = "authenticated",
  format = "pdf",
): string {
  configureCloudinary();
  const expiresAt = Math.floor(Date.now() / 1000) + 300; // 5-minute TTL
  return cloudinary.utils.private_download_url(publicId, format, {
    resource_type: resourceType as "image" | "raw",
    type: deliveryType as "authenticated" | "private" | "upload",
    attachment: false,
    expires_at: expiresAt,
  });
}
