/**
 * Utilities.gs — Normalization, validation helpers, and HTTP JSON responses.
 */

function jsonResponse(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

function normalizeText(value) {
  return String(value === null || value === undefined ? "" : value)
    .trim()
    .replace(/\s+/g, " ");
}

function normalizeEmailAddress(value) {
  return String(value === null || value === undefined ? "" : value)
    .trim()
    .toLowerCase();
}

function isValidEmailAddress(email) {
  var norm = normalizeEmailAddress(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(norm);
}

function normalizeHeaderKey(header) {
  return normalizeText(header).toLowerCase().replace(/[_-]+/g, " ");
}

function normalizePositionValue(raw) {
  var cleaned = normalizeText(raw).toUpperCase();
  if (!cleaned) return null;

  var gold = ["1", "FIRST", "WINNER", "GOLD", "FIRST PRIZE"];
  var silver = [
    "2",
    "SECOND",
    "SILVER",
    "FIRST RUNNER-UP",
    "FIRST RUNNER UP",
    "1ST RUNNER-UP",
    "1ST RUNNER UP",
    "SECOND PRIZE",
  ];
  var bronze = [
    "3",
    "THIRD",
    "BRONZE",
    "SECOND RUNNER-UP",
    "SECOND RUNNER UP",
    "2ND RUNNER-UP",
    "2ND RUNNER UP",
    "THIRD PRIZE",
  ];

  if (gold.indexOf(cleaned) !== -1) {
    return { category: "GOLD", displayPosition: "Winner", slideIndex: 0 };
  }
  if (silver.indexOf(cleaned) !== -1) {
    return {
      category: "SILVER",
      displayPosition: "First Runner-up",
      slideIndex: 1,
    };
  }
  if (bronze.indexOf(cleaned) !== -1) {
    return {
      category: "BRONZE",
      displayPosition: "Second Runner-up",
      slideIndex: 2,
    };
  }
  return null;
}

function extractSheetIdFromUrl(url) {
  var match = String(url || "")
    .trim()
    .match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{10,})/i);
  return match ? match[1] : null;
}

function extractSlideIdFromUrl(url) {
  var match = String(url || "")
    .trim()
    .match(/\/presentation\/d\/([a-zA-Z0-9_-]{10,})/i);
  return match ? match[1] : null;
}

function formatIsoNow() {
  return Utilities.formatDate(
    new Date(),
    Session.getScriptTimeZone() || "Asia/Kolkata",
    "yyyy-MM-dd HH:mm:ss",
  );
}

function remainingExecutionMs(startMs, maxMs) {
  return maxMs - (Date.now() - startMs);
}
