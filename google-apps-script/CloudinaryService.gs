/**
 * CloudinaryService.gs — Delegates PDF archiving and signed retrieval to the
 * protected GDG Admin backend so Cloudinary API secrets never live in Apps Script.
 */

function archiveCertificatePdf(internalRecordId, pdfBlob) {
  var base64 = Utilities.base64Encode(pdfBlob.getBytes());
  return archivePdfInBackend(internalRecordId, base64);
}

/**
 * Fetches an already-archived PDF blob via a backend-signed short-lived URL
 * (used when retrying email delivery without regenerating the PDF).
 */
function fetchArchivedPdfBlob(signedPdfUrl, fileName) {
  var response = UrlFetchApp.fetch(signedPdfUrl, {
    muteHttpExceptions: true,
  });
  var code = response.getResponseCode();
  if (code < 200 || code >= 300) {
    throw new Error("Failed to fetch archived PDF from Cloudinary (HTTP " + code + ")");
  }
  var blob = response.getBlob();
  blob.setName((fileName || "Certificate") + ".pdf");
  return blob;
}
