/**
 * Config.gs — Global configuration and Script Properties accessors.
 */

var DEFAULT_CONFIG = {
  BATCH_SIZE: 15,
  MAX_EXECUTION_MS: 240000, // 4 minutes safety ceiling inside 6-min Apps Script limit
  MIN_QUOTA_RESERVE: 3,
  DEFAULT_CERTIFICATE_BASE_URL: "https://www.gdgvitb.in/certificates",
  DEFAULT_SENDER_NAME: "GDG on Campus VITB",
};

var STATUS_COLORS = {
  PENDING: "#E5E7EB",    // Gray
  PROCESSING: "#FEF08A", // Yellow
  STORED: "#BFDBFE",     // Blue
  SENT: "#BBF7D0",       // Green
  FAILED: "#FECACA",     // Red
  REVIEW: "#FED7AA",     // Orange
  DUPLICATE: "#E9D5FF",  // Purple
  INVALID: "#FFE4E6",    // Light Red
};

function getRuntimeConfig() {
  var props = PropertiesService.getScriptProperties();
  var backendUrl = (props.getProperty("BACKEND_URL") || "").replace(/\/+$/, "");
  var workerSecret = props.getProperty("WORKER_SECRET") || "";
  var certificateBaseUrl = (
    props.getProperty("CERTIFICATE_BASE_URL") ||
    DEFAULT_CONFIG.DEFAULT_CERTIFICATE_BASE_URL
  ).replace(/\/+$/, "");
  var senderName =
    props.getProperty("SENDER_NAME") || DEFAULT_CONFIG.DEFAULT_SENDER_NAME;
  var batchSize = parseInt(
    props.getProperty("BATCH_SIZE") || String(DEFAULT_CONFIG.BATCH_SIZE),
    10,
  );
  if (isNaN(batchSize) || batchSize < 1) {
    batchSize = DEFAULT_CONFIG.BATCH_SIZE;
  }

  return {
    backendUrl: backendUrl,
    workerSecret: workerSecret,
    certificateBaseUrl: certificateBaseUrl,
    senderName: senderName,
    batchSize: Math.min(batchSize, 25),
    maxExecutionMs: DEFAULT_CONFIG.MAX_EXECUTION_MS,
    minQuotaReserve: DEFAULT_CONFIG.MIN_QUOTA_RESERVE,
  };
}

function assertRuntimeConfig() {
  var cfg = getRuntimeConfig();
  if (!cfg.backendUrl) {
    throw new Error("Script Property BACKEND_URL is not configured.");
  }
  if (!cfg.workerSecret) {
    throw new Error("Script Property WORKER_SECRET is not configured.");
  }
  return cfg;
}
