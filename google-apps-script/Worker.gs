/**
 * Worker.gs — Centralized background worker executed by one global 1-minute
 * installable trigger. Uses ScriptLock + backend job leases + checkpointing.
 */

function processCertificateJobs() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) {
    Logger.log("Another certificate worker execution is active; skipping.");
    return;
  }

  var startMs = Date.now();
  try {
    var cfg = getRuntimeConfig();
    if (!cfg.backendUrl || !cfg.workerSecret) {
      Logger.log("Worker properties BACKEND_URL/WORKER_SECRET not set yet.");
      return;
    }

    var workerId = "gas-" + Utilities.getUuid().slice(0, 8);
    var claimRes = claimNextJob(workerId);
    if (!claimRes || !claimRes.claimed || !claimRes.job) {
      return;
    }

    var job = claimRes.job;
    var mode = job.certificateType || "PARTICIPATION";
    var agg = emptyTrackCounters();
    var allDone = true;
    var quotaPaused = false;
    var pauseReason = "";

    try {
      if (mode === "PARTICIPATION" || mode === "BOTH") {
        var partRes = processParticipationCertificates(job, startMs);
        agg = mergeCounters(agg, partRes.summary);
        if (!partRes.done) allDone = false;
        if (partRes.quotaPaused) {
          quotaPaused = true;
          pauseReason = partRes.pauseReason || "Email quota exhausted";
        }
      }

      if (
        !quotaPaused &&
        (mode === "APPRECIATION" || mode === "BOTH") &&
        remainingExecutionMs(startMs, cfg.maxExecutionMs) > 35000
      ) {
        var apprRes = processAppreciationCertificates(job, startMs);
        agg = mergeCounters(agg, apprRes.summary);
        if (!apprRes.done) allDone = false;
        if (apprRes.quotaPaused) {
          quotaPaused = true;
          pauseReason = apprRes.pauseReason || "Email quota exhausted";
        }
      } else if (mode === "BOTH" && !quotaPaused) {
        allDone = false;
      }

      var finalStatus = "PROCESSING";
      if (quotaPaused) {
        finalStatus = "PAUSED_QUOTA";
      } else if (allDone) {
        finalStatus =
          agg.failed > 0 || agg.review > 0
            ? "COMPLETED_WITH_ERRORS"
            : "COMPLETED";
      }

      var totalComputed = Math.max(
        job.totalRecipients || 0,
        agg.processed + agg.pending,
      );

      updateJobProgress(job.jobId, {
        status: finalStatus,
        totalRecipients: totalComputed,
        processedCount: agg.processed,
        storedCount: agg.stored,
        sentCount: agg.sent,
        failedCount: agg.failed,
        pendingCount: agg.pending,
        duplicateCount: agg.duplicate,
        invalidCount: agg.invalid,
        reviewCount: agg.review,
        pauseReason: quotaPaused ? pauseReason : null,
      });
    } catch (jobErr) {
      var errMsg =
        jobErr && jobErr.message ? jobErr.message : String(jobErr);
      updateJobProgress(job.jobId, {
        status: "FAILED",
        lastError: errMsg,
      });
      throw jobErr;
    }
  } finally {
    lock.releaseLock();
  }
}

function mergeCounters(a, b) {
  return {
    processed: a.processed + b.processed,
    stored: a.stored + b.stored,
    sent: a.sent + b.sent,
    failed: a.failed + b.failed,
    pending: a.pending + b.pending,
    duplicate: a.duplicate + b.duplicate,
    invalid: a.invalid + b.invalid,
    review: a.review + b.review,
  };
}
