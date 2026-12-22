import crypto from "crypto";
import { NextRequest } from "next/server";
import { normalizeEmail } from "@/lib/certificates/constants";
import type { CertificateType } from "@/lib/types/certificate";

/**
 * Constant-time verification of the global Apps Script worker secret.
 */
export function verifyWorkerSecret(request: NextRequest): boolean {
  const expected = process.env.CERTIFICATE_WORKER_SECRET || "";
  if (!expected) return false;

  const authHeader = request.headers.get("authorization") || "";
  const bearer = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const headerSecret = request.headers.get("x-worker-secret")?.trim() || "";
  const candidate = bearer || headerSecret;

  if (!candidate || candidate.length !== expected.length) {
    return false;
  }

  return crypto.timingSafeEqual(
    Buffer.from(candidate, "utf8"),
    Buffer.from(expected, "utf8"),
  );
}

/**
 * Generates a cryptographically secure 16-character uppercase hexadecimal ID.
 */
export function generateHexCertificateId(): string {
  return crypto.randomBytes(8).toString("hex").toUpperCase();
}

/**
 * Builds the canonical idempotency key:
 * Event ID + Normalized Recipient Email + Certificate Type
 */
export function buildIdempotencyKey(
  eventId: string,
  recipientEmail: string,
  certificateType: CertificateType,
): string {
  return `${eventId.trim()}::${normalizeEmail(recipientEmail)}::${certificateType}`;
}

/**
 * Deterministic Firestore-safe document ID derived from the idempotency key.
 */
export function buildInternalRecordId(
  eventId: string,
  recipientEmail: string,
  certificateType: CertificateType,
): string {
  const key = buildIdempotencyKey(eventId, recipientEmail, certificateType);
  return crypto.createHash("sha256").update(key).digest("hex").slice(0, 32);
}

/**
 * Simple in-memory sliding-window rate limiter per serverless instance.
 */
const rateBuckets = new Map<string, number[]>();

export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const existing = (rateBuckets.get(key) || []).filter((ts) => ts > cutoff);

  if (existing.length >= maxRequests) {
    const oldest = existing[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + windowMs - now) / 1000),
    );
    rateBuckets.set(key, existing);
    return { allowed: false, retryAfterSeconds };
  }

  existing.push(now);
  rateBuckets.set(key, existing);
  return { allowed: true, retryAfterSeconds: 0 };
}

export function getClientIp(request: NextRequest): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown"
  );
}
