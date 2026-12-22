/**
 * EmailService.gs — Personalized HTML + plain-text certificate email delivery
 * with PDF attachment, quota checks, and ambiguous failure detection.
 */

function renderEmailTemplate(template, vars) {
  var output = String(template || "");
  Object.keys(vars).forEach(function (key) {
    var re = new RegExp("\\{\\{" + key + "\\}\\}", "g");
    output = output.replace(re, String(vars[key] || ""));
  });
  return output;
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildHtmlEmailFromBody(plainBody, metadata) {
  var paragraphs = String(plainBody || "")
    .split(/\n{2,}/)
    .map(function (p) {
      return (
        '<p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#3c4043;">' +
        escapeHtml(p).replace(/\n/g, "<br/>") +
        "</p>"
      );
    })
    .join("");

  var verificationBlock = "";
  if (metadata && metadata.certificateId && metadata.verificationUrl) {
    verificationBlock =
      '<div style="margin:20px 0;padding:16px;border-radius:12px;background:#f8f9fa;border:1px solid #e0e0e0;">' +
      '<p style="margin:0 0 6px 0;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;color:#5f6368;">Official Verification</p>' +
      '<p style="margin:0 0 6px 0;font-size:13px;color:#202124;"><strong>Certificate ID:</strong> <code style="background:#eef2ff;padding:2px 6px;border-radius:4px;">' +
      escapeHtml(metadata.certificateId) +
      "</code></p>" +
      '<p style="margin:0;font-size:13px;"><a href="' +
      escapeHtml(metadata.verificationUrl) +
      '" target="_blank" style="color:#1a73e8;text-decoration:none;font-weight:600;">' +
      escapeHtml(metadata.verificationUrl) +
      "</a></p></div>";
  }

  return (
    '<!DOCTYPE html><html><body style="margin:0;padding:24px 12px;background:#f8f9fa;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Arial,sans-serif;">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;margin:0 auto;background:#ffffff;border-radius:16px;border:1px solid #e0e0e0;overflow:hidden;">' +
    '<tr><td style="height:6px;background:linear-gradient(90deg,#4285F4 0%,#EA4335 33%,#FBBC05 66%,#34A853 100%);"></td></tr>' +
    '<tr><td style="padding:28px 28px 16px 28px;">' +
    '<p style="margin:0 0 12px 0;font-size:12px;font-weight:700;letter-spacing:0.5px;text-transform:uppercase;color:#1a73e8;">GDG on Campus &bull; Vishnu Institute of Technology</p>' +
    paragraphs +
    verificationBlock +
    "</td></tr>" +
    '<tr><td style="padding:16px 28px;background:#f8f9fa;border-top:1px solid #f1f3f4;text-align:center;font-size:12px;color:#5f6368;">' +
    "Google Developer Groups on Campus VITB &bull; Official Certificate Distribution" +
    "</td></tr></table></body></html>"
  );
}

function hasEmailQuotaAvailable(minReserve) {
  try {
    var remaining = MailApp.getRemainingDailyQuota();
    return remaining > (minReserve || 2);
  } catch (e) {
    return true;
  }
}

function isQuotaExhaustedError(err) {
  var msg = String(err || "").toLowerCase();
  return (
    msg.indexOf("limit exceeded") !== -1 ||
    msg.indexOf("service invoked too many times") !== -1 ||
    msg.indexOf("daily quota") !== -1
  );
}

function isAmbiguousDeliveryError(err) {
  var msg = String(err || "").toLowerCase();
  return (
    msg.indexOf("timeout") !== -1 ||
    msg.indexOf("timed out") !== -1 ||
    msg.indexOf("internal error") !== -1 ||
    msg.indexOf("unavailable") !== -1
  );
}

/**
 * Sends a single certificate email with PDF attachment via GmailApp.
 * Never exposes other recipients' email addresses.
 */
function sendPersonalizedCertificateEmail(params) {
  var cfg = getRuntimeConfig();
  var vars = {
    NAME: params.recipientName,
    EVENT_NAME: params.eventName,
    EVENT_DATE: params.eventDate,
    POSITION: params.position || "",
    CATEGORY: params.category || "",
    CERTIFICATE_ID: params.certificateId || "",
    VERIFICATION_URL: params.verificationUrl || "",
  };

  var subject = renderEmailTemplate(params.subjectTemplate, vars);
  var plainBody = renderEmailTemplate(params.bodyTemplate, vars);
  var htmlBody = buildHtmlEmailFromBody(plainBody, {
    certificateId: params.certificateId,
    verificationUrl: params.verificationUrl,
  });

  GmailApp.sendEmail(params.recipientEmail, subject, plainBody, {
    name: params.senderName || cfg.senderName,
    htmlBody: htmlBody,
    attachments: [params.pdfBlob],
  });

  return { subject: subject };
}
