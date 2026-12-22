import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import {
  CERTIFICATE_BASE_URL,
  extractGoogleSheetId,
  extractGoogleSlidesId,
  isValidCertificateId,
  isValidEmail,
  isValidGoogleSheetUrl,
  isValidGoogleSlidesUrl,
  normalizeAppreciationPosition,
  normalizeEmail,
  normalizeName,
  sanitizeCsvCell,
} from "../lib/certificates/constants";
import {
  buildIdempotencyKey,
  buildInternalRecordId,
  checkRateLimit,
  generateHexCertificateId,
  verifyWorkerSecret,
} from "../lib/certificates/crypto";
import {
  buildVerificationUrl,
  generateCertificateQrCode,
} from "../lib/certificates/qr";
import {
  buildArchiveFolderName,
  buildCloudinaryAssetFolder,
  buildCloudinaryPublicId,
} from "../lib/certificates/cloudinary";

test("16-char uppercase hexadecimal certificate IDs are unique and valid", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 500; i++) {
    const id = generateHexCertificateId();
    assert.match(id, /^[A-F0-9]{16}$/);
    assert.equal(isValidCertificateId(id), true);
    assert.equal(seen.has(id), false);
    seen.add(id);
  }
  assert.equal(isValidCertificateId("short"), false);
  assert.equal(isValidCertificateId("GGGGGGGGGGGGGGGG"), false);
  assert.equal(isValidCertificateId("A7F29C4D81E63B05"), true);
});

test("verification URL uses plural /certificates/ and official domain, and QR renders PNG", async () => {
  const id = "A7F29C4D81E63B05";
  const url = buildVerificationUrl(id);
  assert.equal(url, `${CERTIFICATE_BASE_URL}/${id}`);
  assert.ok(url.startsWith("https://www.gdgvitb.in/certificates/"));
  assert.equal(url.includes("/certificate/"), false);

  const qr = await generateCertificateQrCode(id);
  assert.equal(qr.certificateId, id);
  assert.equal(qr.verificationUrl, url);
  assert.ok(qr.dataUrl.startsWith("data:image/png;base64,"));
  // PNG magic header bytes: 89 50 4E 47
  assert.deepEqual([...qr.pngBuffer.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
});

test("Google Sheets and Google Slides URL validation", () => {
  const goodSheet =
    "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=0";
  const goodSlide =
    "https://docs.google.com/presentation/d/9ZyXwVuTsRqPoNmLkJiHgFeDcBa9876543210/edit#slide=id.p";

  assert.equal(isValidGoogleSheetUrl(goodSheet), true);
  assert.equal(
    extractGoogleSheetId(goodSheet),
    "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789",
  );
  assert.equal(isValidGoogleSlidesUrl(goodSlide), true);
  assert.equal(
    extractGoogleSlidesId(goodSlide),
    "9ZyXwVuTsRqPoNmLkJiHgFeDcBa9876543210",
  );

  assert.equal(isValidGoogleSheetUrl("https://evil.example.com/sheet"), false);
  assert.equal(isValidGoogleSlidesUrl("https://docs.google.com/spreadsheets/d/123456789012"), false);
  assert.equal(isValidGoogleSheetUrl(""), false);
});

test("appreciation position normalization supports Gold, Silver, Bronze aliases", () => {
  for (const val of ["1", "first", "WINNER", "gold", "First Prize"]) {
    const res = normalizeAppreciationPosition(val);
    assert.equal(res?.category, "GOLD");
    assert.equal(res?.slideIndex, 0);
  }
  for (const val of ["2", "SECOND", "Silver", "First Runner-Up", "second prize"]) {
    const res = normalizeAppreciationPosition(val);
    assert.equal(res?.category, "SILVER");
    assert.equal(res?.slideIndex, 1);
  }
  for (const val of ["3", "third", "BRONZE", "Second Runner-Up", "third prize"]) {
    const res = normalizeAppreciationPosition(val);
    assert.equal(res?.category, "BRONZE");
    assert.equal(res?.slideIndex, 2);
  }
  assert.equal(normalizeAppreciationPosition("Participant"), null);
  assert.equal(normalizeAppreciationPosition(""), null);
});

test("email and name normalization", () => {
  assert.equal(normalizeEmail("  User.Name@Vishnu.EDU.IN  "), "user.name@vishnu.edu.in");
  assert.equal(normalizeName("  Adiseshu   Hanumanthu  "), "Adiseshu Hanumanthu");
  assert.equal(isValidEmail("student@vishnu.edu.in"), true);
  assert.equal(isValidEmail("not-an-email"), false);
});

test("idempotency keys allow same person across events and certificate types while deduping repeats", () => {
  const k1 = buildIdempotencyKey("EVT1", "  Alice@Vishnu.edu.in ", "PARTICIPATION");
  const k2 = buildIdempotencyKey("EVT1", "alice@vishnu.edu.in", "PARTICIPATION");
  const k3 = buildIdempotencyKey("EVT1", "alice@vishnu.edu.in", "APPRECIATION");
  const k4 = buildIdempotencyKey("EVT2", "alice@vishnu.edu.in", "PARTICIPATION");

  assert.equal(k1, k2);
  assert.notEqual(k1, k3);
  assert.notEqual(k1, k4);

  assert.equal(
    buildInternalRecordId("EVT1", "Alice@Vishnu.edu.in", "PARTICIPATION"),
    buildInternalRecordId("EVT1", "alice@vishnu.edu.in", "PARTICIPATION"),
  );
  assert.notEqual(
    buildInternalRecordId("EVT1", "alice@vishnu.edu.in", "PARTICIPATION"),
    buildInternalRecordId("EVT1", "alice@vishnu.edu.in", "APPRECIATION"),
  );
});

test("Cloudinary archive folders and deterministic public IDs", () => {
  const archiveFolder = buildArchiveFolderName("EVT001", "Prompt Engineering 2.0");
  assert.equal(archiveFolder, "EVT001-Prompt-Engineering-2.0");

  assert.equal(
    buildCloudinaryAssetFolder(archiveFolder, "PARTICIPATION"),
    "GDG-VITB-Certificates/EVT001-Prompt-Engineering-2.0/Participation",
  );
  assert.equal(
    buildCloudinaryAssetFolder(archiveFolder, "APPRECIATION", "GOLD"),
    "GDG-VITB-Certificates/EVT001-Prompt-Engineering-2.0/Appreciation/Gold",
  );
  assert.equal(
    buildCloudinaryAssetFolder(archiveFolder, "APPRECIATION", "SILVER"),
    "GDG-VITB-Certificates/EVT001-Prompt-Engineering-2.0/Appreciation/Silver",
  );
  assert.equal(
    buildCloudinaryAssetFolder(archiveFolder, "APPRECIATION", "BRONZE"),
    "GDG-VITB-Certificates/EVT001-Prompt-Engineering-2.0/Appreciation/Bronze",
  );

  assert.equal(
    buildCloudinaryPublicId("EVT001", "PARTICIPATION", "rec123"),
    "gdg-certificates/EVT001/participation/rec123",
  );
  assert.equal(
    buildCloudinaryPublicId("EVT001", "APPRECIATION", "rec123", "A7F29C4D81E63B05"),
    "gdg-certificates/EVT001/appreciation/A7F29C4D81E63B05",
  );
});

test("CSV formula injection protection neutralizes dangerous prefixes", () => {
  assert.equal(sanitizeCsvCell("=CMD('calc')"), `"'=CMD('calc')"`);
  assert.equal(sanitizeCsvCell("+1+2"), `"'+1+2"`);
  assert.equal(sanitizeCsvCell("-1+2"), `"'-1+2"`);
  assert.equal(sanitizeCsvCell("@SUM(A1)"), `"'@SUM(A1)"`);
  assert.equal(sanitizeCsvCell('Normal "Name"'), `'"Normal ""Name"""'`.slice(1, -1));
});

test("worker authentication and rate limiting", () => {
  const prevSecret = process.env.CERTIFICATE_WORKER_SECRET;
  process.env.CERTIFICATE_WORKER_SECRET = "super-secret-worker-token-123";

  try {
    const validReq = new NextRequest("https://example.com/api/certificates/jobs/claim", {
      headers: { Authorization: "Bearer super-secret-worker-token-123" },
    });
    const invalidReq = new NextRequest("https://example.com/api/certificates/jobs/claim", {
      headers: { Authorization: "Bearer wrong-token-000000000000000" },
    });
    const emptyReq = new NextRequest("https://example.com/api/certificates/jobs/claim");

    assert.equal(verifyWorkerSecret(validReq), true);
    assert.equal(verifyWorkerSecret(invalidReq), false);
    assert.equal(verifyWorkerSecret(emptyReq), false);
  } finally {
    if (prevSecret === undefined) delete process.env.CERTIFICATE_WORKER_SECRET;
    else process.env.CERTIFICATE_WORKER_SECRET = prevSecret;
  }

  const key = `test-rate-${Date.now()}`;
  assert.equal(checkRateLimit(key, 2, 60_000).allowed, true);
  assert.equal(checkRateLimit(key, 2, 60_000).allowed, true);
  assert.equal(checkRateLimit(key, 2, 60_000).allowed, false);
});
