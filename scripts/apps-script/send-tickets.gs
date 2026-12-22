const SHEET_ID = "1siqeuqExK9yKgxU6UbtHGkipIw0rSEcHDfYEDWfE-5A";
const SHEET_NAME = "Logs";
const TEST_SHEET_NAME = "TEST";

function doGet() {
  return jsonOut({
    status: "ok",
    service: "GDG VITB Ticket Mailer",
    remainingDailyQuota: MailApp.getRemainingDailyQuota(),
  });
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new Error("Missing request body");
    }

    const data = JSON.parse(e.postData.contents);
    const action = data.action;

    if (action === "ping") {
      return jsonOut({ status: "ok", message: "Ticket script reachable" });
    }

    if (action === "sendSingleTicket") {
      const mail = String(data.mail || "").trim();
      const name = String(data.name || "").trim();
      const date = String(data.date || "TBD").trim();
      const eventName = String(data.eventName || "").trim();
      const venue = String(data.venue || "TBD").trim();
      const userId = String(data.userId || mail).trim();

      if (!mail || !name || !eventName) {
        throw new Error("Missing required fields: mail, name, or eventName");
      }

      sendTickets(mail, name, date, eventName, userId, venue);
      logToSheet(name, mail, eventName, date, userId, "SUCCESS");

      return jsonOut({
        status: "success",
        message: "Ticket sent successfully",
      });
    }

    if (action === "sendTicketsFromSheet") {
      const summary = sendTicketsFromSheet(
        data.sheetName,
        data.eventName,
        data.eventDate,
        data.venue || "TBD",
      );

      return jsonOut({
        status: "success",
        message: "Bulk tickets processed",
        summary: summary,
      });
    }

    if (action === "testSendTicketsFromSheet") {
      const summary = testSendTicketsFromSheet(
        data.eventName,
        data.eventDate,
        data.venue || "TBD",
      );

      return jsonOut({
        status: "success",
        message: "Test bulk tickets processed",
        summary: summary,
      });
    }

    if (action === "testSingleTicket") {
      testSendTicket();

      return jsonOut({
        status: "success",
        message: "Test ticket sent",
      });
    }

    throw new Error("Invalid action: " + action);
  } catch (err) {
    logToSheet("", "", "", "", "", "ERROR: " + err.toString());

    return jsonOut({
      status: "error",
      message: err && err.message ? err.message : err.toString(),
    });
  }
}

function jsonOut(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

function escapeHtml(val) {
  return String(val === null || val === undefined ? "" : val)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fetchQrBlobSafe(qrData) {
  const urls = [
    "https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=" +
      encodeURIComponent(qrData),
    "https://quickchart.io/qr?size=200&text=" + encodeURIComponent(qrData),
  ];

  for (let i = 0; i < urls.length; i++) {
    try {
      const res = UrlFetchApp.fetch(urls[i], { muteHttpExceptions: true });
      if (res.getResponseCode() === 200) {
        const blob = res.getBlob();
        blob.setName("qrcode.png");
        return blob;
      }
    } catch (err) {
      Logger.log("QR fetch attempt failed: " + err.toString());
    }
  }
  return null;
}

function sendTickets(mail, name, date, eventName, userId, venue) {
  const qrData = String(userId || mail);
  const qrBlob = fetchQrBlobSafe(qrData);

  const safeName = escapeHtml(name);
  const safeEvent = escapeHtml(eventName);
  const safeDate = escapeHtml(date || "TBD");
  const safeVenue = escapeHtml(venue || "TBD");
  const safeUserId = escapeHtml(qrData);

  const qrSectionHtml = qrBlob
    ? `<img src="cid:qrcode" width="150" height="150" style="display:block; border-radius:10px; margin:0 auto;" alt="Event QR Code" />`
    : `<div style="width:150px; height:150px; display:flex; align-items:center; justify-content:center; font-size:11px; color:#5F6368; font-weight:700;">PASS ID:<br/>${safeUserId}</div>`;

  const htmlBody = `
<head>
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <style>
        @font-face {
            font-family: 'Product Sans';
            src: local('Product Sans Regular'), url(https://fonts.gstatic.com/s/productsans/v5/HYpS5nz_9clp4uN9B0C39KVA.woff2) format('woff2');
        }
        @media only screen and (max-width: 520px) {
            .ticket-left { display: block !important; width: 100% !important; padding: 28px 20px !important; }
            .ticket-divider-td { display: none !important; }
            .ticket-right { display: block !important; width: 100% !important; padding: 20px !important; border-top: 2px dashed #D9D9D9; }
            .ticket-table { border-radius: 20px !important; }
            .info-row { padding: 14px 16px !important; }
            .footer-area { padding: 20px 12px !important; }
        }
    </style>
</head>

<div style="background-color:#F0F0F0; padding:30px 10px; font-family: 'Product Sans', 'Google Sans', Roboto, Arial, sans-serif; -webkit-font-smoothing: antialiased; text-align:center;">
    <table class="ticket-table" cellpadding="0" cellspacing="0" border="0" style="width:100%; max-width:680px; margin:0 auto; background-color:#ffffff; border-radius:24px; overflow:hidden; box-shadow: 0 8px 32px rgba(0,0,0,0.08); text-align:left;">
        <tr>
            <td class="ticket-left" style="width:62%; padding:36px 32px; vertical-align:top;">
                <div style="margin-bottom:24px;">
                    <span style="font-size:18px; font-weight:700; color:#4285F4; letter-spacing:-0.3px;">Google</span>
                    <span style="font-size:18px; font-weight:400; color:#5F6368; letter-spacing:-0.3px;"> Developer </span>
                    <span style="font-size:18px; font-weight:700; color:#4285F4; letter-spacing:-0.3px;">Groups</span>
                    <div style="font-size:10px; font-weight:700; color:#202124; text-transform:uppercase; letter-spacing:1.2px; margin-top:3px;">
                        On Campus &bull; VIT, Bhimavaram
                    </div>
                    <div style="width:32px; height:3px; background-color:#4285F4; margin-top:10px; border-radius:10px;"></div>
                </div>

                <div style="display:inline-block; background-color:#E8F0FE; border-radius:6px; padding:4px 12px; margin-bottom:22px;">
                    <span style="font-size:10px; font-weight:800; color:#1A73E8; text-transform:uppercase; letter-spacing:2px;">Official Entry Pass</span>
                </div>

                <div style="margin-bottom:18px;">
                    <div style="font-size:9px; font-weight:800; color:#9AA0A6; text-transform:uppercase; letter-spacing:1.8px; margin-bottom:4px;">Name</div>
                    <div style="font-size:20px; font-weight:700; color:#202124; line-height:1.2;">${safeName}</div>
                </div>

                <div style="margin-bottom:18px;">
                    <div style="font-size:9px; font-weight:800; color:#9AA0A6; text-transform:uppercase; letter-spacing:1.8px; margin-bottom:4px;">Event</div>
                    <div style="font-size:17px; font-weight:700; color:#1A73E8; line-height:1.3;">${safeEvent}</div>
                </div>

                <table cellpadding="0" cellspacing="0" border="0" style="width:100%; margin-bottom:18px;">
                    <tr>
                        <td style="vertical-align:top; width:50%;">
                            <div style="font-size:9px; font-weight:800; color:#9AA0A6; text-transform:uppercase; letter-spacing:1.8px; margin-bottom:4px;">Date &amp; Time</div>
                            <div style="font-size:14px; font-weight:700; color:#137333;">${safeDate}</div>
                        </td>
                        <td style="vertical-align:top;">
                            <div style="font-size:9px; font-weight:800; color:#9AA0A6; text-transform:uppercase; letter-spacing:1.8px; margin-bottom:4px;">Venue</div>
                            <div style="font-size:13px; font-weight:600; color:#5F6368; line-height:1.4;">${safeVenue}</div>
                        </td>
                    </tr>
                </table>

                <div style="padding-top:14px; border-top:1px solid #EBEBEB;">
                    <span style="font-size:10px; color:#BDC1C6; font-weight:700; letter-spacing:0.5px;">PASS ID: ${safeUserId}</span>
                </div>
            </td>

            <td class="ticket-divider-td" style="width:28px; padding:0; vertical-align:top; position:relative;">
                <table cellpadding="0" cellspacing="0" border="0" style="width:28px; height:100%;">
                    <tr><td style="height:14px; text-align:center;"><div style="width:28px; height:14px; background-color:#F0F0F0; border-radius:0 0 14px 14px; margin:0 auto;"></div></td></tr>
                    <tr><td style="height:100%; vertical-align:top; text-align:center;"><div style="border-left:2px dashed #D9D9D9; height:100%; width:0; margin:0 auto;"></div></td></tr>
                    <tr><td style="height:14px; text-align:center;"><div style="width:28px; height:14px; background-color:#F0F0F0; border-radius:14px 14px 0 0; margin:0 auto;"></div></td></tr>
                </table>
            </td>

            <td class="ticket-right" style="width:200px; padding:36px 28px; vertical-align:middle; text-align:center; background-color:#FAFBFF;">
                <div style="font-size:10px; font-weight:800; color:#1A73E8; text-transform:uppercase; letter-spacing:2px; margin-bottom:20px;">Scan to Enter</div>
                <div style="background-color:#ffffff; border-radius:18px; padding:12px; display:inline-block; box-shadow: 0 6px 20px rgba(25,103,210,0.1); margin:0 auto; text-align:center;">
                    ${qrSectionHtml}
                </div>
                <div style="margin-top:18px; font-size:11px; color:#5F6368; font-weight:600; line-height:1.5;">Show this at<br>the entrance</div>
            </td>
        </tr>
    </table>

    <table cellpadding="0" cellspacing="0" border="0" style="width:100%; max-width:680px; margin:12px auto 0 auto;">
        <tr><td class="info-row" style="padding:14px 18px; background-color:#E8F0FE; border-radius:14px; border:1px solid #C5D9F9;">
            <div style="font-size:9px; color:#1A73E8; font-weight:800; text-transform:uppercase; letter-spacing:1px;">&#10071; Check-In Required</div>
            <div style="font-size:13px; color:#1A73E8; font-weight:700; margin-top:2px; line-height:1.4;">You must check in at the venue to receive your attendance &amp; certificate.</div>
        </td></tr>
        <tr><td style="height:8px;"></td></tr>
        <tr><td class="info-row" style="padding:14px 18px; background-color:#CCF6C5; border-radius:14px; border:1px solid #B8EBB1;">
            <div style="font-size:9px; color:#137333; font-weight:800; text-transform:uppercase; letter-spacing:1px;">&#9989; How to Check In</div>
            <div style="font-size:13px; color:#137333; font-weight:600; margin-top:2px; line-height:1.4;">Show this QR code at the registration desk. Your entry will be verified &amp; marked.</div>
        </td></tr>
        <tr><td style="height:8px;"></td></tr>
        <tr><td class="info-row" style="padding:14px 18px; background-color:#FFE7A5; border-radius:14px; border:1px solid #F6DB8D;">
            <div style="font-size:9px; color:#A06900; font-weight:800; text-transform:uppercase; letter-spacing:1px;">&#128338; Arrive Early</div>
            <div style="font-size:13px; color:#A06900; font-weight:600; margin-top:2px; line-height:1.4;">Gates open 15 min before the event. Carry your college ID for verification.</div>
        </td></tr>
        <tr><td style="height:8px;"></td></tr>
        <tr><td class="info-row" style="padding:14px 18px; background-color:#F8D8D8; border-radius:14px; border:1px solid #EFBFBF;">
            <div style="font-size:9px; color:#C5221F; font-weight:800; text-transform:uppercase; letter-spacing:1px;">&#128680; Important</div>
            <div style="font-size:13px; color:#C5221F; font-weight:600; margin-top:2px; line-height:1.4;">No entry without this pass. This ticket is non-transferable &amp; valid for one-time use only.</div>
        </td></tr>
    </table>

    <div class="footer-area" style="max-width:680px; margin:20px auto 0 auto; text-align:center;">
        <a href="https://gdgvitb.in/events" style="background-color:#202124; color:#ffffff; padding:12px 28px; border-radius:100px; text-decoration:none; font-size:13px; font-weight:700; display:inline-block; box-shadow: 0 4px 12px rgba(0,0,0,0.1);">Explore More Events</a>
        <p style="font-size:12px; color:#9AA0A6; margin:16px 0 0 0;">
            <a href="https://gdgvitb.in" style="color:#4285F4; font-weight:700; text-decoration:none;">gdgvitb.in</a>
            &nbsp;&middot;&nbsp; Google Developer Groups On Campus
        </p>
    </div>
</div>
  `;

  const mailOptions = {
    name: "GDG on Campus VITB",
    htmlBody: htmlBody,
  };
  if (qrBlob) {
    mailOptions.inlineImages = { qrcode: qrBlob };
  }

  GmailApp.sendEmail(
    mail,
    `${eventName} - Your Event Ticket`,
    `Hello ${name}, your ticket for ${eventName} on ${date} at ${venue || "TBD"} (Pass ID: ${qrData}).`,
    mailOptions,
  );
}

function logToSheet(name, mail, eventName, date, userId, status) {
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    let sheet = ss.getSheetByName(SHEET_NAME);
    if (!sheet) {
      sheet = ss.insertSheet(SHEET_NAME);
      sheet.appendRow(["Timestamp", "Name", "Email", "Event", "Date", "User ID", "Status"]);
    }
    sheet.appendRow([new Date(), name, mail, eventName, date, userId, status]);
  } catch (logErr) {
    // Logging should never crash email delivery or JSON responses
    Logger.log("logToSheet warning: " + logErr.toString());
  }
}

function sendTicketsFromSheet(sheetName, eventName = null, eventDate = null, venue = "TBD") {
  const spreadsheet = SpreadsheetApp.openById(SHEET_ID);
  const sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet) {
    throw new Error(`Sheet "${sheetName}" not found`);
  }

  const data = sheet.getDataRange().getValues();
  const headers = data[0] || [];

  const userIdIndex = headers.findIndex(
    (h) => h.toString().toLowerCase().includes("user id") || h.toString().toLowerCase().includes("userid"),
  );
  const nameIndex = headers.findIndex((h) => h.toString().toLowerCase().includes("name"));
  const emailIndex = headers.findIndex((h) => h.toString().toLowerCase().includes("email"));
  const eventNameIndex = headers.findIndex((h) => h.toString().toLowerCase().includes("event name"));
  const eventDateIndex = headers.findIndex(
    (h) => h.toString().toLowerCase().includes("event date") || h.toString().toLowerCase().includes("date"),
  );

  if (userIdIndex === -1 || nameIndex === -1 || emailIndex === -1) {
    throw new Error("Required columns not found (User ID, Name, Email)");
  }

  let successCount = 0;
  let errorCount = 0;

  for (let i = 1; i < data.length; i++) {
    try {
      const row = data[i];
      const userId = String(row[userIdIndex] || "").trim();
      const name = String(row[nameIndex] || "").trim();
      const email = String(row[emailIndex] || "").trim();

      const finalEventName =
        eventNameIndex !== -1 && row[eventNameIndex] ? String(row[eventNameIndex]) : eventName;
      const finalEventDate =
        eventDateIndex !== -1 && row[eventDateIndex] ? String(row[eventDateIndex]) : eventDate;

      if (!userId || !name || !email || !finalEventName || !finalEventDate) {
        continue;
      }

      sendTickets(email, name, finalEventDate, finalEventName, userId, venue);
      logToSheet(name, email, finalEventName, finalEventDate, userId, "SUCCESS");
      successCount++;
    } catch (err) {
      errorCount++;
      logToSheet("", "", "", "", "", "ERROR: " + err.toString());
    }
  }

  return { success: successCount, failed: errorCount };
}

function testSendTicketsFromSheet(eventName = null, eventDate = null, venue = "TBD") {
  return sendTicketsFromSheet(
    TEST_SHEET_NAME,
    eventName || "SUPER AI WORKSHOP",
    eventDate || "09 March 2025",
    venue,
  );
}

function testSendTicket() {
  const mail = "24pa1a05j9@vishnu.edu.in";
  const name = "REGULAGADDA BHARGAVI";
  const date = "09 March 2025";
  const eventName = "FLUTTER WORKSHOP";
  const userId = "NH9VwCryR2M5DeWwWVRpm5P8q4H2";

  sendTickets(mail, name, date, eventName, userId, "C Block, 1st Floor, Seminar Hall");
  logToSheet(name, mail, eventName, date, userId, "SUCCESS");
}
