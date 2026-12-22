/**
 * BackendService.gs — Authenticated HTTP client for communicating with the
 * protected GDG Admin Next.js backend.
 */

function callBackendApi(path, method, payload) {
  var cfg = assertRuntimeConfig();
  var url = cfg.backendUrl + path;
  var options = {
    method: method || "post",
    contentType: "application/json",
    headers: {
      Authorization: "Bearer " + cfg.workerSecret,
    },
    muteHttpExceptions: true,
  };

  if (payload !== undefined && payload !== null) {
    options.payload = JSON.stringify(payload);
  }

  var maxAttempts = 3;
  var lastError = null;

  for (var attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      var response = UrlFetchApp.fetch(url, options);
      var code = response.getResponseCode();
      var text = response.getContentText();
      var parsed = null;
      try {
        parsed = JSON.parse(text);
      } catch (e) {
        parsed = null;
      }

      if (code >= 200 && code < 300) {
        return parsed || { ok: true };
      }

      if (code >= 400 && code < 500 && code !== 429) {
        throw new Error(
          (parsed && (parsed.error || parsed.message)) ||
            "Backend returned HTTP " + code,
        );
      }

      lastError = new Error(
        (parsed && (parsed.error || parsed.message)) ||
          "Transient backend error HTTP " + code,
      );
    } catch (err) {
      lastError = err;
    }

    if (attempt < maxAttempts) {
      Utilities.sleep(attempt * 1000);
    }
  }

  throw lastError || new Error("Backend request failed");
}

function claimNextJob(workerId) {
  return callBackendApi("/api/certificates/jobs/claim", "post", {
    workerId: workerId,
  });
}

function updateJobProgress(jobId, patch) {
  return callBackendApi("/api/certificates/jobs/" + jobId, "patch", patch);
}

function issueBatchInBackend(payload) {
  return callBackendApi("/api/certificates/issue-batch", "post", payload);
}

function archivePdfInBackend(internalRecordId, pdfBase64) {
  return callBackendApi("/api/certificates/archive", "post", {
    internalRecordId: internalRecordId,
    pdfBase64: pdfBase64,
  });
}

function reportEmailStatusToBackend(payload) {
  return callBackendApi("/api/certificates/email-status", "post", payload);
}
