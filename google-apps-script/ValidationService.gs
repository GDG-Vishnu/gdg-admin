/**
 * ValidationService.gs — Validates Google Sheets access, editing permissions,
 * headers, rows, duplicate recipients, and Google Slides template placeholders.
 */

var PARTICIPATION_REQUIRED_PLACEHOLDERS = [
  "{{NAME}}",
  "{{EVENT_NAME}}",
  "{{EVENT_DATE}}",
];

var APPRECIATION_REQUIRED_PLACEHOLDERS = [
  "{{NAME}}",
  "{{EVENT_NAME}}",
  "{{EVENT_DATE}}",
  "{{POSITION}}",
  "{{CATEGORY}}",
  "{{CERTIFICATE_ID}}",
  "{{QR_CODE}}",
];

function validateSpreadsheetAndSlidesSection(type, spreadsheetId, slideId, tabName) {
  var result = {
    valid: false,
    spreadsheetId: spreadsheetId,
    slideId: slideId,
    tabs: [],
    selectedTab: tabName || "",
    missingColumns: [],
    missingPlaceholders: [],
    totalRows: 0,
    validRecipients: 0,
    previouslySentRecipients: 0,
    duplicateRecipients: 0,
    invalidRecipients: 0,
    emailsToSend: 0,
    emails: [],
    errors: [],
    warnings: [],
  };

  // 1. Open and check Spreadsheet access & edit permissions
  var ss;
  try {
    ss = SpreadsheetApp.openById(spreadsheetId);
  } catch (e) {
    result.errors.push(
      "Cannot open " + type + " spreadsheet. Ensure the automation account has Editor access.",
    );
    return result;
  }

  var sheets = ss.getSheets();
  result.tabs = sheets.map(function (s) {
    return s.getName();
  });

  var sheet = tabName ? ss.getSheetByName(tabName) : sheets[0];
  if (!sheet) {
    result.errors.push(
      "Worksheet tab '" + tabName + "' was not found in the " + type + " spreadsheet.",
    );
    return result;
  }
  result.selectedTab = sheet.getName();

  // Verify edit permission cleanly via non-destructive write check on spreadsheet protection/access
  try {
    var file = DriveApp.getFileById(spreadsheetId);
    var access = file.getAccess(Session.getActiveUser());
    if (
      access !== DriveApp.Permission.OWNER &&
      access !== DriveApp.Permission.EDIT &&
      access !== DriveApp.Permission.ORGANIZER
    ) {
      result.warnings.push(
        "Could not confirm explicit Editor role via DriveApp; verify automation account can edit.",
      );
    }
  } catch (e) {
    result.warnings.push("DriveApp access inspection skipped: " + e.message);
  }

  // 2. Inspect headers & recipient rows
  var parsed = readAndAnalyzeSheet(sheet, type);
  result.missingColumns = parsed.missingRequiredColumns;
  if (parsed.missingRequiredColumns.length > 0) {
    result.errors.push(
      type +
        " spreadsheet is missing required column(s): " +
        parsed.missingRequiredColumns.join(", "),
    );
  }

  result.totalRows = parsed.totalNonEmptyRows;
  result.validRecipients = parsed.validCount;
  result.previouslySentRecipients = parsed.sentCount;
  result.duplicateRecipients = parsed.duplicateCount;
  result.invalidRecipients = parsed.invalidCount;
  result.emailsToSend = Math.max(0, parsed.validCount - parsed.sentCount);
  result.emails = parsed.validEmails;

  if (parsed.totalNonEmptyRows === 0) {
    result.errors.push(type + " worksheet contains no recipient rows.");
  }

  // 3. Validate Google Slides Template & Placeholders
  try {
    var slideCheck = validateSlidesTemplate(slideId, type);
    result.missingPlaceholders = slideCheck.missingPlaceholders;
    if (slideCheck.errors.length > 0) {
      Array.prototype.push.apply(result.errors, slideCheck.errors);
    }
  } catch (e) {
    result.errors.push(
      "Cannot open " + type + " Google Slides presentation: " + e.message,
    );
  }

  result.valid = result.errors.length === 0;
  return result;
}

function handleValidateConfigRequest(data) {
  var mode = data.mode || "PARTICIPATION";
  var response = { ok: true };

  if (
    (mode === "PARTICIPATION" || mode === "BOTH") &&
    data.participation &&
    data.participation.spreadsheetId &&
    data.participation.slideId
  ) {
    response.participation = validateSpreadsheetAndSlidesSection(
      "PARTICIPATION",
      data.participation.spreadsheetId,
      data.participation.slideId,
      data.participation.tabName,
    );
  }

  if (
    (mode === "APPRECIATION" || mode === "BOTH") &&
    data.appreciation &&
    data.appreciation.spreadsheetId &&
    data.appreciation.slideId
  ) {
    response.appreciation = validateSpreadsheetAndSlidesSection(
      "APPRECIATION",
      data.appreciation.spreadsheetId,
      data.appreciation.slideId,
      data.appreciation.tabName,
    );
  }

  return response;
}
