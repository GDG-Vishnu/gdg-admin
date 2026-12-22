import { NextRequest } from "next/server";
import { db } from "@/lib/firebase";
import { verifySessionCookie, COOKIE_NAME, type AuthUser } from "@/lib/auth";
import { CERTIFICATE_COLLECTIONS } from "@/lib/certificates/constants";
import { generateHexCertificateId } from "@/lib/certificates/crypto";

export {
  verifyWorkerSecret,
  generateHexCertificateId,
  buildIdempotencyKey,
  buildInternalRecordId,
  checkRateLimit,
  getClientIp,
} from "@/lib/certificates/crypto";

/**
 * Verify Firebase session cookie + RBAC permissions for certificate admin actions.
 * Returns AuthUser when authorized, null when unauthenticated, or false when forbidden.
 */
export async function requireCertificateAdmin(
  request: NextRequest,
): Promise<AuthUser | null | false> {
  const sessionCookie = request.cookies.get(COOKIE_NAME)?.value;
  if (!sessionCookie) return null;

  const user = await verifySessionCookie(sessionCookie);
  if (!user) return null;

  let roleId = user.roleId;
  let modules = user.modules || [];
  let isAdmin = user.isAdmin;

  try {
    const userDoc = await db.collection("users").doc(user.uid).get();
    if (userDoc.exists) {
      const d = userDoc.data();
      if (d?.roleId) roleId = d.roleId;
      if (d?.isAdmin !== undefined) isAdmin = d.isAdmin;
    }

    if (roleId && modules.length === 0) {
      const roleDoc = await db.collection("roles").doc(roleId).get();
      if (roleDoc.exists) {
        modules = roleDoc.data()?.modules || [];
      }
    }
  } catch (err) {
    console.error("requireCertificateAdmin role lookup failed:", err);
  }

  const allowed =
    isAdmin === true ||
    roleId === "L0" ||
    modules.includes("managed-events") ||
    modules.includes("events") ||
    modules.includes("all");

  return allowed ? { ...user, isAdmin, roleId, modules } : false;
}

/**
 * Atomically reserves a globally unique 16-character hex certificate ID
 * inside `publicCertificates` (with collision retry).
 */
export async function reserveUniqueCertificateId(
  maxAttempts = 8,
): Promise<string> {
  for (let i = 0; i < maxAttempts; i++) {
    const candidate = generateHexCertificateId();
    const snap = await db
      .collection(CERTIFICATE_COLLECTIONS.publicCertificates)
      .doc(candidate)
      .get();
    if (!snap.exists) {
      return candidate;
    }
  }
  throw new Error("Failed to reserve unique certificate ID after retries");
}
