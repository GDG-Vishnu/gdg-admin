/**
 * AppreciationService.gs — Processes Appreciation (Winner) certificates using
 * the shared track engine with GOLD/SILVER/BRONZE slide selection, 16-char
 * hex certificate IDs, QR codes, and Firebase verification activation.
 */

function processAppreciationCertificates(job, startMs) {
  return processCertificateTrack(job, "APPRECIATION", startMs);
}
