/**
 * SpreadsheetService.gs — Reads recipient rows, creates missing automation
 * columns safely without touching original recipient data, and updates
 * color-coded statuses.
 */

var NAME_ALIASES = ["name", "full name", "participant name", "recipient name"];
var EMAIL_ALIASES = ["email", "email id", "email address", "mail"];
var POSITION_ALIASES = ["position", "rank", "prize", "place"];

var PARTICIPATION_AUTO_COLUMNS = [
  "Status",
  "Certificate URL",
  "Sent At",
  "Error Message",
  "Retry Count",
  "Internal Record ID",
];

var APPRECIATION_AUTO_COLUMNS = [
  "Certificate ID",
  "Verification URL",
  "Certificate URL",
  "Status",
  "Sent At",
  "Error Message",
  "Retry Count",
  "Internal Record ID",
];

function findColumnIndex(headers, aliases) {
  for (var i = 0; i < headers.length; i++) {
    var key = normalizeHeaderKey(headers[i]);
    if (aliases.indexOf(key) !== -1) {
      return i;
    }
  }
  return -1;
}

function findExactColumnIndex(headers, name) {
  var target = normalizeHeaderKey(name);
  for (var i = 0; i < headers.length; i++) {
    if (normalizeHeaderKey(headers[i]) === target) {
      return i;
    }
  }
  return -1;
}

/**
 * Ensures all required automation columns exist at the right side of the sheet
 * without modifying or overwriting any admin-provided recipient columns.
 */
function ensureAutomationColumns(sheet, certificateType) {
  var lastCol = Math.max(1, sheet.getLastColumn());
  var headerRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var requiredAuto =
    certificateType === "APPRECIATION"
      ? APPRECIATION_AUTO_COLUMNS
      : PARTICIPATION_AUTO_COLUMNS;

  var added = [];
  for (var i = 0; i < requiredAuto.length; i++) {
    var colName = requiredAuto[i];
    if (findExactColumnIndex(headerRow, colName) === -1) {
      var nextCol = headerRow.length + 1;
      sheet.getRange(1, nextCol).setValue(colName).setFontWeight("bold");
      headerRow.push(colName);
      added.push(colName);
    }
  }

  return buildColumnMap(headerRow);
}

function buildColumnMap(headerRow) {
  return {
    nameCol: findColumnIndex(headerRow, NAME_ALIASES),
    emailCol: findColumnIndex(headerRow, EMAIL_ALIASES),
    positionCol: findColumnIndex(headerRow, POSITION_ALIASES),
    statusCol: findExactColumnIndex(headerRow, "Status"),
    certIdCol: findExactColumnIndex(headerRow, "Certificate ID"),
    verificationUrlCol: findExactColumnIndex(headerRow, "Verification URL"),
    certUrlCol: findExactColumnIndex(headerRow, "Certificate URL"),
    sentAtCol: findExactColumnIndex(headerRow, "Sent At"),
    errorCol: findExactColumnIndex(headerRow, "Error Message"),
    retryCol: findExactColumnIndex(headerRow, "Retry Count"),
    internalIdCol: findExactColumnIndex(headerRow, "Internal Record ID"),
  };
}

/**
 * Non-destructive sheet analysis used by ValidationService.
 */
function readAndAnalyzeSheet(sheet, certificateType) {
  var lastRow = sheet.getLastRow();
  var lastCol = Math.max(1, sheet.getLastColumn());
  if (lastRow < 1) {
    return {
      missingRequiredColumns:
        certificateType === "APPRECIATION"
          ? ["Name", "Email", "Position"]
          : ["Name", "Email"],
      totalNonEmptyRows: 0,
      validCount: 0,
      sentCount: 0,
      duplicateCount: 0,
      invalidCount: 0,
      validEmails: [],
    };
  }

  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = values[0] || [];
  var cols = buildColumnMap(headers);

  var missing = [];
  if (cols.nameCol === -1) missing.push("Name");
  if (cols.emailCol === -1) missing.push("Email");
  if (certificateType === "APPRECIATION" && cols.positionCol === -1) {
    missing.push("Position");
  }

  var seenEmails = {};
  var totalNonEmptyRows = 0;
  var validCount = 0;
  var sentCount = 0;
  var duplicateCount = 0;
  var invalidCount = 0;
  var validEmails = [];

  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var isEmpty = row.every(function (cell) {
      return normalizeText(cell) === "";
    });
    if (isEmpty) continue;

    totalNonEmptyRows++;
    var name = cols.nameCol !== -1 ? normalizeText(row[cols.nameCol]) : "";
    var email =
      cols.emailCol !== -1 ? normalizeEmailAddress(row[cols.emailCol]) : "";
    var positionRaw =
      cols.positionCol !== -1 ? normalizeText(row[cols.positionCol]) : "";
    var sheetStatus =
      cols.statusCol !== -1
        ? normalizeText(row[cols.statusCol]).toUpperCase()
        : "";

    var invalid =
      !name ||
      !isValidEmailAddress(email) ||
      (certificateType === "APPRECIATION" &&
        !normalizePositionValue(positionRaw));

    if (invalid) {
      invalidCount++;
      continue;
    }

    if (seenEmails[email]) {
      duplicateCount++;
      continue;
    }
    seenEmails[email] = true;
    validCount++;
    validEmails.push(email);

    if (sheetStatus === "SENT") {
      sentCount++;
    }
  }

  return {
    missingRequiredColumns: missing,
    totalNonEmptyRows: totalNonEmptyRows,
    validCount: validCount,
    sentCount: sentCount,
    duplicateCount: duplicateCount,
    invalidCount: invalidCount,
    validEmails: validEmails,
  };
}

/**
 * Updates automation status & metadata on a specific spreadsheet row without
 * touching original admin columns (Name, Email, Position).
 */
function updateSheetRowAutomationCells(sheet, cols, rowNumber, update) {
  function setCell(colIndex, val, bgHex) {
    if (colIndex === -1 || val === undefined) return;
    var range = sheet.getRange(rowNumber, colIndex + 1);
    range.setValue(val);
    if (bgHex) {
      range.setBackground(bgHex);
    }
  }

  if (update.status) {
    var color = STATUS_COLORS[update.status] || "#FFFFFF";
    setCell(cols.statusCol, update.status, color);
  }
  if (update.certificateId !== undefined) {
    setCell(cols.certIdCol, update.certificateId);
  }
  if (update.verificationUrl !== undefined) {
    setCell(cols.verificationUrlCol, update.verificationUrl);
  }
  if (update.certificateUrl !== undefined) {
    setCell(cols.certUrlCol, update.certificateUrl);
  }
  if (update.sentAt !== undefined) {
    setCell(cols.sentAtCol, update.sentAt);
  }
  if (update.errorMessage !== undefined) {
    setCell(cols.errorCol, update.errorMessage);
  }
  if (update.retryCount !== undefined) {
    setCell(cols.retryCol, update.retryCount);
  }
  if (update.internalRecordId !== undefined) {
    setCell(cols.internalIdCol, update.internalRecordId);
  }
}
