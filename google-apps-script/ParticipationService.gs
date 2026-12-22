/**
 * ParticipationService.gs — Processes Participation certificate batches:
 * Sheet validation -> Backend reservation -> Slides PDF -> Cloudinary archive ->
 * Email delivery -> Spreadsheet + Firebase status updates.
 */

function processCertificateTrack(job, certificateType, startMs) {
  var cfg = getRuntimeConfig();
  var snapshot = job.configurationSnapshot || {};
  var sheetUrl =
    certificateType === "APPRECIATION"
      ? snapshot.appreciationSheetUrl
      : snapshot.participationSheetUrl;
  var slideUrl =
    certificateType === "APPRECIATION"
      ? snapshot.appreciationSlideUrl
      : snapshot.participationSlideUrl;
  var tabName =
    certificateType === "APPRECIATION"
      ? (snapshot.worksheetConfiguration &&
          snapshot.worksheetConfiguration.appreciationTab) ||
        ""
      : (snapshot.worksheetConfiguration &&
          snapshot.worksheetConfiguration.participationTab) ||
        "";
  var emailTpl =
    certificateType === "APPRECIATION"
      ? snapshot.emailConfiguration && snapshot.emailConfiguration.appreciation
      : snapshot.emailConfiguration && snapshot.emailConfiguration.participation;

  var sheetId = extractSheetIdFromUrl(sheetUrl);
  var slideId = extractSlideIdFromUrl(slideUrl);
  if (!sheetId || !slideId) {
    return { done: true, quotaPaused: false, summary: emptyTrackCounters() };
  }

  var ss = SpreadsheetApp.openById(sheetId);
  var sheet = tabName ? ss.getSheetByName(tabName) : ss.getSheets()[0];
  if (!sheet) {
    throw new Error("Worksheet tab not found for " + certificateType);
  }

  var cols = ensureAutomationColumns(sheet, certificateType);
  if (cols.nameCol === -1 || cols.emailCol === -1) {
    throw new Error("Missing required Name or Email column in " + certificateType + " sheet.");
  }
  if (certificateType === "APPRECIATION" && cols.positionCol === -1) {
    throw new Error("Missing required Position column in APPRECIATION sheet.");
  }

  var lastRow = sheet.getLastRow();
  var lastCol = Math.max(1, sheet.getLastColumn());
  if (lastRow < 2) {
    return { done: true, quotaPaused: false, summary: emptyTrackCounters() };
  }

  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var counters = emptyTrackCounters();
  var seenEmails = {};
  var candidates = [];

  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var rowNumber = r + 1;
    var isEmpty = row.every(function (c) {
      return normalizeText(c) === "";
    });
    if (isEmpty) continue;

    var name = normalizeText(row[cols.nameCol]);
    var email = normalizeEmailAddress(row[cols.emailCol]);
    var posRaw = cols.positionCol !== -1 ? normalizeText(row[cols.positionCol]) : "";
    var currentStatus =
      cols.statusCol !== -1
        ? normalizeText(row[cols.statusCol]).toUpperCase()
        : "";

    // Never reset already SENT records or auto-resend uncertain REVIEW records
    if (currentStatus === "SENT") {
      counters.sent++;
      counters.processed++;
      continue;
    }
    if (currentStatus === "REVIEW") {
      counters.review++;
      counters.processed++;
      continue;
    }

    var invalidMsg = "";
    if (!name) invalidMsg = "Missing recipient name";
    else if (!isValidEmailAddress(email)) invalidMsg = "Invalid email address";
    else if (
      certificateType === "APPRECIATION" &&
      !normalizePositionValue(posRaw)
    ) {
      invalidMsg = "Invalid appreciation position: " + posRaw;
    }

    if (invalidMsg) {
      updateSheetRowAutomationCells(sheet, cols, rowNumber, {
        status: "INVALID",
        errorMessage: invalidMsg,
      });
      counters.invalid++;
      counters.processed++;
      continue;
    }

    if (seenEmails[email]) {
      updateSheetRowAutomationCells(sheet, cols, rowNumber, {
        status: "DUPLICATE",
        errorMessage: "Duplicate email in worksheet",
      });
      counters.duplicate++;
      counters.processed++;
      continue;
    }
    seenEmails[email] = true;

    candidates.push({
      rowNumber: rowNumber,
      name: name,
      email: email,
      position: posRaw,
      certificateType: certificateType,
    });
  }

  var quotaPaused = false;
  var pauseReason = "";
  var pendingLeft = 0;

  // Process candidates in configured batches while respecting execution time & quota
  for (var i = 0; i < candidates.length; i += cfg.batchSize) {
    if (remainingExecutionMs(startMs, cfg.maxExecutionMs) < 35000) {
      pendingLeft = candidates.length - i;
      break;
    }

    if (!hasEmailQuotaAvailable(cfg.minQuotaReserve)) {
      quotaPaused = true;
      pauseReason = "Google Mail daily sending quota reached.";
      pendingLeft = candidates.length - i;
      break;
    }

    var slice = candidates.slice(i, i + cfg.batchSize);
    var batchRes = issueBatchInBackend({
      eventId: job.eventId,
      eventName: job.eventName,
      eventDate: job.eventDate,
      jobId: job.jobId,
      recipients: slice,
    });

    var decisions = (batchRes && batchRes.results) || [];
    for (var d = 0; d < decisions.length; d++) {
      if (remainingExecutionMs(startMs, cfg.maxExecutionMs) < 20000) {
        pendingLeft = candidates.length - (i + d);
        break;
      }

      var item = decisions[d];
      var rowNum = item.rowNumber;

      if (item.action === "SKIP") {
        updateSheetRowAutomationCells(sheet, cols, rowNum, {
          status: item.sheetStatus || "SENT",
          certificateId: item.certificateId || undefined,
          verificationUrl: item.verificationUrl || undefined,
          certificateUrl: item.cloudinarySecureUrl || undefined,
          internalRecordId: item.internalRecordId,
        });
        counters.sent++;
        counters.processed++;
        continue;
      }

      if (item.action === "INVALID") {
        updateSheetRowAutomationCells(sheet, cols, rowNum, {
          status: "INVALID",
          errorMessage: item.errorMessage || "Invalid recipient data",
        });
        counters.invalid++;
        counters.processed++;
        continue;
      }

      if (item.action === "REVIEW") {
        updateSheetRowAutomationCells(sheet, cols, rowNum, {
          status: "REVIEW",
          certificateId: item.certificateId || undefined,
          verificationUrl: item.verificationUrl || undefined,
          internalRecordId: item.internalRecordId,
          errorMessage: item.errorMessage || "Manual review required",
        });
        counters.review++;
        counters.processed++;
        continue;
      }

      // Mark row as PROCESSING before PDF generation
      updateSheetRowAutomationCells(sheet, cols, rowNum, {
        status: "PROCESSING",
        certificateId: item.certificateId || undefined,
        verificationUrl: item.verificationUrl || undefined,
        internalRecordId: item.internalRecordId,
        errorMessage: "",
      });

      var pdfBlob = null;
      var archivedRef = item.cloudinarySecureUrl || "";

      try {
        if (item.action === "RETRY_EMAIL_ONLY") {
          var dlRes = callBackendApi(
            "/api/certificates/" + item.internalRecordId + "/download?mode=json",
            "get",
            null,
          );
          pdfBlob = fetchArchivedPdfBlob(
            dlRes.url,
            item.name + "-" + job.eventName,
          );
          counters.stored++;
        } else {
          // 1. Render personalized slide to single-page PDF
          var rendered = renderSlideToPdfBlob({
            slideId: slideId,
            slideIndex: item.slideIndex || 0,
            internalRecordId: item.internalRecordId,
            certificateId: item.certificateId || "",
            pdfFileName: item.name + " - " + job.eventName,
            placeholders: {
              NAME: item.name,
              EVENT_NAME: job.eventName,
              EVENT_DATE: job.eventDate,
              POSITION: item.position || "",
              CATEGORY: item.category || "",
              CERTIFICATE_ID: item.certificateId || "",
            },
            qrBase64Png: item.qrBase64Png || "",
          });
          pdfBlob = rendered.pdfBlob;

          // 2. Archive PDF in Cloudinary & activate publicCertificates BEFORE emailing
          var archived = archiveCertificatePdf(item.internalRecordId, pdfBlob);
          archivedRef = archived.cloudinarySecureUrl || "";
          counters.stored++;

          updateSheetRowAutomationCells(sheet, cols, rowNum, {
            status: "STORED",
            certificateUrl: archivedRef,
          });
        }
      } catch (genErr) {
        var genMsg = genErr && genErr.message ? genErr.message : String(genErr);
        reportEmailStatusToBackend({
          internalRecordId: item.internalRecordId,
          emailStatus: "FAILED",
          storageStatus: "FAILED",
          errorMessage: genMsg,
        });
        updateSheetRowAutomationCells(sheet, cols, rowNum, {
          status: "FAILED",
          errorMessage: genMsg,
        });
        counters.failed++;
        counters.processed++;
        continue;
      }

      // 3. Verify mail quota & send email
      if (!hasEmailQuotaAvailable(cfg.minQuotaReserve)) {
        quotaPaused = true;
        pauseReason = "Google Mail daily sending quota exhausted during batch.";
        pendingLeft = candidates.length - (i + d);
        break;
      }

      try {
        var sentInfo = sendPersonalizedCertificateEmail({
          recipientEmail: item.email,
          recipientName: item.name,
          eventName: job.eventName,
          eventDate: job.eventDate,
          position: item.position || "",
          category: item.category || "",
          certificateId: item.certificateId || "",
          verificationUrl: item.verificationUrl || "",
          subjectTemplate: emailTpl && emailTpl.subject,
          bodyTemplate: emailTpl && emailTpl.body,
          senderName: cfg.senderName,
          pdfBlob: pdfBlob,
        });

        reportEmailStatusToBackend({
          internalRecordId: item.internalRecordId,
          emailStatus: "SENT",
          storageStatus: "STORED",
          subject: sentInfo.subject,
        });

        updateSheetRowAutomationCells(sheet, cols, rowNum, {
          status: "SENT",
          sentAt: formatIsoNow(),
          errorMessage: "",
        });
        counters.sent++;
        counters.processed++;
      } catch (mailErr) {
        var mailMsg =
          mailErr && mailErr.message ? mailErr.message : String(mailErr);
        if (isQuotaExhaustedError(mailErr)) {
          quotaPaused = true;
          pauseReason = mailMsg;
          pendingLeft = candidates.length - (i + d);
          break;
        }
        var outcomeStatus = isAmbiguousDeliveryError(mailErr)
          ? "REVIEW"
          : "FAILED";
        var statusRes = reportEmailStatusToBackend({
          internalRecordId: item.internalRecordId,
          emailStatus: outcomeStatus,
          storageStatus: "STORED",
          errorMessage: mailMsg,
        });
        updateSheetRowAutomationCells(sheet, cols, rowNum, {
          status: outcomeStatus,
          errorMessage: mailMsg,
          retryCount: statusRes.retryCount || 1,
        });
        if (outcomeStatus === "REVIEW") counters.review++;
        else counters.failed++;
        counters.processed++;
      }
    }

    if (quotaPaused || pendingLeft > 0) break;
  }

  counters.pending = pendingLeft;
  return {
    done: !quotaPaused && pendingLeft === 0,
    quotaPaused: quotaPaused,
    pauseReason: pauseReason,
    summary: counters,
  };
}

function emptyTrackCounters() {
  return {
    processed: 0,
    stored: 0,
    sent: 0,
    failed: 0,
    pending: 0,
    duplicate: 0,
    invalid: 0,
    review: 0,
  };
}

function processParticipationCertificates(job, startMs) {
  return processCertificateTrack(job, "PARTICIPATION", startMs);
}
