/**
 * Code.gs — Global entry points for Apps Script triggers, setup helpers,
 * and synchronous Web App endpoints called by the GDG Admin backend.
 */

function setupGlobalTrigger() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === "processCertificateJobs") {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }

  ScriptApp.newTrigger("processCertificateJobs")
    .timeBased()
    .everyMinutes(1)
    .create();

  Logger.log("Global 1-minute certificate trigger initialized.");
  return { ok: true, message: "Global 1-minute trigger installed." };
}

function validateConfiguration() {
  var cfg = assertRuntimeConfig();
  var ping = callBackendApi("/api/certificates/jobs/claim", "post", {
    workerId: "config-check",
  });
  return {
    ok: true,
    backendUrl: cfg.backendUrl,
    certificateBaseUrl: cfg.certificateBaseUrl,
    senderName: cfg.senderName,
    batchSize: cfg.batchSize,
    remainingEmailQuota: MailApp.getRemainingDailyQuota(),
    claimEndpointReachable: Boolean(ping),
  };
}

function doGet() {
  return jsonResponse({
    ok: true,
    service: "GDG VITB Global Certificate Automation Worker",
    remainingDailyEmailQuota: MailApp.getRemainingDailyQuota(),
  });
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({ ok: false, error: "Missing POST body" });
    }

    var data = JSON.parse(e.postData.contents);
    var cfg = getRuntimeConfig();

    if (
      cfg.workerSecret &&
      data.workerSecret !== cfg.workerSecret
    ) {
      return jsonResponse({ ok: false, error: "Invalid workerSecret" });
    }

    switch (data.action) {
      case "ping":
        return jsonResponse({
          ok: true,
          remainingDailyEmailQuota: MailApp.getRemainingDailyQuota(),
        });

      case "validateConfig":
        return jsonResponse(handleValidateConfigRequest(data));

      case "previewCertificate":
        return jsonResponse(handlePreviewRequest(data));

      case "sendTestEmail":
        return jsonResponse(handleSendTestEmailRequest(data));

      case "retryEmailOnly":
        return jsonResponse(handleRetryEmailOnlyRequest(data));

      case "nudgeWorker":
        processCertificateJobs();
        return jsonResponse({ ok: true });

      default:
        return jsonResponse({
          ok: false,
          error: "Unknown action: " + data.action,
        });
    }
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}

function handlePreviewRequest(data) {
  var rendered = renderSlideToPdfBlob({
    slideId: data.slideId,
    slideIndex: data.slideIndex || 0,
    internalRecordId: "PREVIEW_" + Date.now(),
    certificateId: (data.placeholders && data.placeholders.CERTIFICATE_ID) || "",
    pdfFileName: "Preview",
    placeholders: data.placeholders || {},
    qrBase64Png: data.qrBase64Png || "",
    allowUnresolvedInPreview: true,
  });

  return {
    ok: true,
    pdfBase64: Utilities.base64Encode(rendered.pdfBlob.getBytes()),
    unresolvedPlaceholders: rendered.unresolvedPlaceholders,
  };
}

function handleSendTestEmailRequest(data) {
  var rendered = renderSlideToPdfBlob({
    slideId: data.slideId,
    slideIndex: data.slideIndex || 0,
    internalRecordId: "TEST_" + Date.now(),
    certificateId: data.certificateId || "",
    pdfFileName: "SAMPLE-" + (data.eventName || "Certificate"),
    placeholders: {
      NAME: data.sampleRecipientName || "Sample Participant",
      EVENT_NAME: data.eventName || "GDG Event",
      EVENT_DATE: data.eventDate || "TBD",
      POSITION: data.position || "",
      CATEGORY: data.category || "",
      CERTIFICATE_ID: data.certificateId || "",
    },
    qrBase64Png: data.qrBase64Png || "",
  });

  sendPersonalizedCertificateEmail({
    recipientEmail: data.testEmail,
    recipientName: data.sampleRecipientName || "Sample Participant",
    eventName: data.eventName || "GDG Event",
    eventDate: data.eventDate || "TBD",
    position: data.position || "",
    category: data.category || "",
    certificateId: data.certificateId || "",
    verificationUrl: data.verificationUrl || "",
    subjectTemplate: data.subject,
    bodyTemplate: data.body,
    senderName: data.senderName,
    pdfBlob: rendered.pdfBlob,
  });

  return {
    ok: true,
    message: "Sample certificate sent to " + data.testEmail,
  };
}

function handleRetryEmailOnlyRequest(data) {
  var pdfBlob = fetchArchivedPdfBlob(
    data.signedPdfUrl,
    (data.recipientName || "Certificate") + " - " + (data.eventName || "Event"),
  );

  sendPersonalizedCertificateEmail({
    recipientEmail: data.recipientEmail,
    recipientName: data.recipientName,
    eventName: data.eventName,
    eventDate: data.eventDate,
    position: data.position || "",
    category: data.category || "",
    certificateId: data.certificateId || "",
    verificationUrl: data.verificationUrl || "",
    subjectTemplate: data.subject,
    bodyTemplate: data.body,
    senderName: data.senderName,
    pdfBlob: pdfBlob,
  });

  return {
    ok: true,
    message: "Retry email sent to " + data.recipientEmail,
  };
}
