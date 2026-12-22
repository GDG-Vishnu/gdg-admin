/**
 * SlidesService.gs — Validates Google Slides templates, creates safe temporary
 * copies, replaces placeholders, fits long names without clipping, inserts QR
 * code images at {{QR_CODE}}, exports single-page PDFs, and cleans up temp files.
 */

function collectSlidePlaceholders(slide) {
  var found = [];
  var elements = slide.getPageElements();
  for (var i = 0; i < elements.length; i++) {
    var el = elements[i];
    if (el.getPageElementType() === SlidesApp.PageElementType.SHAPE) {
      var text = el.asShape().getText().asString();
      var matches = text.match(/\{\{[A-Z0-9_]+\}\}/g);
      if (matches) {
        Array.prototype.push.apply(found, matches);
      }
    } else if (el.getPageElementType() === SlidesApp.PageElementType.TABLE) {
      var table = el.asTable();
      for (var r = 0; r < table.getNumRows(); r++) {
        for (var c = 0; c < table.getNumColumns(); c++) {
          var cellText = table.getCell(r, c).getText().asString();
          var cellMatches = cellText.match(/\{\{[A-Z0-9_]+\}\}/g);
          if (cellMatches) {
            Array.prototype.push.apply(found, cellMatches);
          }
        }
      }
    }
  }
  return found;
}

function validateSlidesTemplate(slideId, certificateType) {
  var pres = SlidesApp.openById(slideId);
  var slides = pres.getSlides();
  var errors = [];
  var missingSet = {};

  if (certificateType === "APPRECIATION") {
    if (slides.length < 3) {
      errors.push(
        "Appreciation presentation must have 3 slides (Slide 1: GOLD, Slide 2: SILVER, Slide 3: BRONZE). Found " +
          slides.length +
          ".",
      );
      return { errors: errors, missingPlaceholders: APPRECIATION_REQUIRED_PLACEHOLDERS };
    }
    var tierNames = ["Slide 1 (GOLD)", "Slide 2 (SILVER)", "Slide 3 (BRONZE)"];
    for (var s = 0; s < 3; s++) {
      var found = collectSlidePlaceholders(slides[s]);
      for (var p = 0; p < APPRECIATION_REQUIRED_PLACEHOLDERS.length; p++) {
        var ph = APPRECIATION_REQUIRED_PLACEHOLDERS[p];
        if (found.indexOf(ph) === -1) {
          missingSet[ph] = true;
          errors.push(tierNames[s] + " is missing placeholder " + ph);
        }
      }
    }
  } else {
    if (slides.length < 1) {
      errors.push("Participation presentation has no slides.");
      return { errors: errors, missingPlaceholders: PARTICIPATION_REQUIRED_PLACEHOLDERS };
    }
    var foundPart = collectSlidePlaceholders(slides[0]);
    for (var k = 0; k < PARTICIPATION_REQUIRED_PLACEHOLDERS.length; k++) {
      var req = PARTICIPATION_REQUIRED_PLACEHOLDERS[k];
      if (foundPart.indexOf(req) === -1) {
        missingSet[req] = true;
        errors.push("Participation slide is missing placeholder " + req);
      }
    }
  }

  return {
    errors: errors,
    missingPlaceholders: Object.keys(missingSet),
  };
}

/**
 * Scales font size down cleanly for long names so they never clip outside the shape.
 */
function adjustFontSizeForLength(textRange, value, baseThreshold) {
  var len = String(value || "").length;
  if (len <= (baseThreshold || 22)) return;

  try {
    var style = textRange.getTextStyle();
    var currentSize = style.getFontSize();
    if (!currentSize) return;
    var factor = Math.max(0.62, (baseThreshold || 22) / len);
    style.setFontSize(Math.max(12, Math.round(currentSize * factor)));
  } catch (e) {
    // Ignore if shape text has mixed font sizes
  }
}

/**
 * Inserts the QR code PNG precisely over the {{QR_CODE}} placeholder shape
 * preserving square aspect ratio, then removes the placeholder text box.
 */
function insertQrAtPlaceholder(slide, qrBase64Png) {
  if (!qrBase64Png) return;
  var bytes = Utilities.base64Decode(qrBase64Png);
  var blob = Utilities.newBlob(bytes, "image/png", "qr-verification.png");

  var elements = slide.getPageElements();
  for (var i = 0; i < elements.length; i++) {
    var el = elements[i];
    if (el.getPageElementType() === SlidesApp.PageElementType.SHAPE) {
      var shape = el.asShape();
      var txt = shape.getText().asString();
      if (txt.indexOf("{{QR_CODE}}") !== -1) {
        var left = shape.getLeft();
        var top = shape.getTop();
        var w = shape.getWidth();
        var h = shape.getHeight();
        var size = Math.min(w, h);
        var offsetX = left + (w - size) / 2;
        var offsetY = top + (h - size) / 2;
        slide.insertImage(blob, offsetX, offsetY, size, size);
        shape.remove();
        return;
      }
    }
  }
}

/**
 * Generates a personalized single-page PDF blob from a Google Slides template
 * without modifying the original template. Always cleans up temporary files.
 */
function renderSlideToPdfBlob(options) {
  var templateFile = DriveApp.getFileById(options.slideId);
  var tempName =
    "TMP_CERT_" +
    (options.certificateId || options.internalRecordId || Date.now());
  var tempFile = templateFile.makeCopy(tempName);
  var tempId = tempFile.getId();

  try {
    var pres = SlidesApp.openById(tempId);
    var slides = pres.getSlides();
    var targetIndex = options.slideIndex || 0;
    if (targetIndex < 0 || targetIndex >= slides.length) {
      targetIndex = 0;
    }

    // Remove all slides except the intended target slide for single-page PDF export
    for (var i = slides.length - 1; i >= 0; i--) {
      if (i !== targetIndex) {
        slides[i].remove();
      }
    }

    var activeSlide = pres.getSlides()[0];

    // Replace {{QR_CODE}} first when present
    if (options.qrBase64Png) {
      insertQrAtPlaceholder(activeSlide, options.qrBase64Png);
    }

    var placeholders = options.placeholders || {};
    var tokenMap = {
      "{{NAME}}": placeholders.NAME || "",
      "{{EVENT_NAME}}": placeholders.EVENT_NAME || "",
      "{{EVENT_DATE}}": placeholders.EVENT_DATE || "",
      "{{POSITION}}": placeholders.POSITION || "",
      "{{CATEGORY}}": placeholders.CATEGORY || "",
      "{{CERTIFICATE_ID}}": placeholders.CERTIFICATE_ID || "",
    };

    // Replace tokens and fit long recipient names
    var pageEls = activeSlide.getPageElements();
    for (var e = 0; e < pageEls.length; e++) {
      var el = pageEls[e];
      if (el.getPageElementType() === SlidesApp.PageElementType.SHAPE) {
        var textRange = el.asShape().getText();
        var raw = textRange.asString();
        var hadName = raw.indexOf("{{NAME}}") !== -1;
        Object.keys(tokenMap).forEach(function (token) {
          if (raw.indexOf(token) !== -1) {
            textRange.replaceAllText(token, String(tokenMap[token]));
          }
        });
        if (hadName) {
          adjustFontSizeForLength(textRange, tokenMap["{{NAME}}"], 22);
        }
      } else if (el.getPageElementType() === SlidesApp.PageElementType.TABLE) {
        var table = el.asTable();
        for (var r = 0; r < table.getNumRows(); r++) {
          for (var c = 0; c < table.getNumColumns(); c++) {
            var cellRange = table.getCell(r, c).getText();
            Object.keys(tokenMap).forEach(function (token) {
              cellRange.replaceAllText(token, String(tokenMap[token]));
            });
          }
        }
      }
    }

    pres.saveAndClose();

    // Re-open briefly to verify zero unresolved placeholders remain
    var verifyPres = SlidesApp.openById(tempId);
    var remaining = collectSlidePlaceholders(verifyPres.getSlides()[0]);
    verifyPres.saveAndClose();

    if (remaining.length > 0 && !options.allowUnresolvedInPreview) {
      throw new Error(
        "Unresolved placeholders remain in generated certificate: " +
          remaining.join(", "),
      );
    }

    var pdfBlob = DriveApp.getFileById(tempId).getAs(MimeType.PDF);
    pdfBlob.setName((options.pdfFileName || "Certificate") + ".pdf");

    return {
      pdfBlob: pdfBlob,
      unresolvedPlaceholders: remaining,
    };
  } finally {
    try {
      DriveApp.getFileById(tempId).setTrashed(true);
    } catch (cleanupErr) {
      Logger.log("Cleanup warning for temp file " + tempId + ": " + cleanupErr);
    }
  }
}
