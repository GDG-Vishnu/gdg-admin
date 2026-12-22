import type {
  AppreciationCategory,
  CertificateConfigDocument,
  CertificateEmailConfiguration,
} from "@/lib/types/certificate";

export const CERTIFICATE_COLLECTIONS = {
  configs: "certificateConfigs",
  jobs: "certificateJobs",
  privateCertificates: "privateCertificates",
  publicCertificates: "publicCertificates",
  emailLogs: "certificateEmailLogs",
  auditLogs: "certificateAuditLogs",
  systemSettings: "system_settings",
  settingsDocId: "certificates",
} as const;

export const CERTIFICATE_BASE_URL = (
  process.env.CERTIFICATE_BASE_URL || "https://www.gdgvitb.in/certificates"
).replace(/\/+$/, "");

export const CLOUDINARY_CERTIFICATE_FOLDER = (
  process.env.CLOUDINARY_CERTIFICATE_FOLDER || "GDG-VITB-Certificates"
).replace(/^\/+|\/+$/g, "");

export const CERTIFICATE_SENDER_NAME =
  process.env.CERTIFICATE_SENDER_NAME || "GDG on Campus VITB";

export const DEFAULT_PARTICIPATION_SUBJECT =
  "Your Certificate of Participation \u2013 {{EVENT_NAME}} | GDG VITB";

export const DEFAULT_PARTICIPATION_BODY = `Dear {{NAME}},

Thank you for participating in {{EVENT_NAME}}, organized by Google Developer Groups on Campus, Vishnu Institute of Technology.

We appreciate your enthusiasm and active participation.

Please find your Certificate of Participation attached to this email.

We encourage you to share your experience and certificate on LinkedIn and tag GDG on Campus VITB.

We look forward to seeing you at our upcoming events.

Best regards,
GDG on Campus VITB Team`;

export const DEFAULT_APPRECIATION_SUBJECT =
  "Congratulations on Your Achievement \u2013 {{EVENT_NAME}} | GDG VITB";

export const DEFAULT_APPRECIATION_BODY = `Dear {{NAME}},

Congratulations on securing {{POSITION}} in {{EVENT_NAME}}, organized by Google Developer Groups on Campus, Vishnu Institute of Technology.

We appreciate your outstanding performance and dedication.

Please find your Certificate of Appreciation attached to this email.

Certificate ID: {{CERTIFICATE_ID}}

Verify your certificate:
{{VERIFICATION_URL}}

We wish you continued success in your future endeavors.

Best regards,
GDG on Campus VITB Team`;

export function getDefaultEmailConfiguration(): CertificateEmailConfiguration {
  return {
    participation: {
      subject: DEFAULT_PARTICIPATION_SUBJECT,
      body: DEFAULT_PARTICIPATION_BODY,
      testEmail: "",
    },
    appreciation: {
      subject: DEFAULT_APPRECIATION_SUBJECT,
      body: DEFAULT_APPRECIATION_BODY,
      testEmail: "",
    },
  };
}

export function getDefaultCertificateConfigDoc(
  eventId: string,
  archiveFolder: string,
): CertificateConfigDocument {
  return {
    eventId,
    participationSheetUrl: "",
    participationSlideUrl: "",
    appreciationSheetUrl: "",
    appreciationSlideUrl: "",
    worksheetConfiguration: {
      participationTab: "",
      appreciationTab: "",
    },
    emailConfiguration: getDefaultEmailConfiguration(),
    archiveFolder,
    appsScriptWebAppUrl: "",
    updatedBy: "",
    createdAt: null,
    updatedAt: null,
  };
}

const GOOGLE_SHEETS_REGEX =
  /^https:\/\/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]{10,})(?:\/.*|\?.*)?$/i;
const GOOGLE_SLIDES_REGEX =
  /^https:\/\/docs\.google\.com\/presentation\/d\/([a-zA-Z0-9_-]{10,})(?:\/.*|\?.*)?$/i;

export function extractGoogleSheetId(url: string): string | null {
  const trimmed = (url || "").trim();
  const match = trimmed.match(GOOGLE_SHEETS_REGEX);
  return match ? match[1] : null;
}

export function extractGoogleSlidesId(url: string): string | null {
  const trimmed = (url || "").trim();
  const match = trimmed.match(GOOGLE_SLIDES_REGEX);
  return match ? match[1] : null;
}

export function isValidGoogleSheetUrl(url: string): boolean {
  return extractGoogleSheetId(url) !== null;
}

export function isValidGoogleSlidesUrl(url: string): boolean {
  return extractGoogleSlidesId(url) !== null;
}

export function normalizeEmail(email: unknown): string {
  return String(email ?? "")
    .trim()
    .toLowerCase();
}

export function normalizeName(name: unknown): string {
  return String(name ?? "")
    .trim()
    .replace(/\s+/g, " ");
}

export function isValidEmail(email: string): boolean {
  const normalized = normalizeEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized);
}

export function isValidCertificateId(id: string): boolean {
  return /^[A-F0-9]{16}$/.test((id || "").trim().toUpperCase());
}

export interface NormalizedPosition {
  category: AppreciationCategory;
  displayPosition: string;
  slideIndex: 0 | 1 | 2;
}

const GOLD_VALUES = new Set(["1", "FIRST", "WINNER", "GOLD", "FIRST PRIZE"]);
const SILVER_VALUES = new Set([
  "2",
  "SECOND",
  "SILVER",
  "FIRST RUNNER-UP",
  "FIRST RUNNER UP",
  "1ST RUNNER-UP",
  "1ST RUNNER UP",
  "SECOND PRIZE",
]);
const BRONZE_VALUES = new Set([
  "3",
  "THIRD",
  "BRONZE",
  "SECOND RUNNER-UP",
  "SECOND RUNNER UP",
  "2ND RUNNER-UP",
  "2ND RUNNER UP",
  "THIRD PRIZE",
]);

export function normalizeAppreciationPosition(
  raw: unknown,
): NormalizedPosition | null {
  const cleaned = String(raw ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();
  if (!cleaned) return null;

  if (GOLD_VALUES.has(cleaned)) {
    return { category: "GOLD", displayPosition: "Winner", slideIndex: 0 };
  }
  if (SILVER_VALUES.has(cleaned)) {
    return {
      category: "SILVER",
      displayPosition: "First Runner-up",
      slideIndex: 1,
    };
  }
  if (BRONZE_VALUES.has(cleaned)) {
    return {
      category: "BRONZE",
      displayPosition: "Second Runner-up",
      slideIndex: 2,
    };
  }
  return null;
}

export function formatEventDateString(value: unknown): string {
  if (!value) return "TBD";
  try {
    let date: Date | null = null;
    if (typeof value === "string") {
      date = new Date(value);
    } else if (typeof value === "object" && value !== null) {
      const obj = value as {
        toDate?: () => Date;
        _seconds?: number;
        seconds?: number;
      };
      if (typeof obj.toDate === "function") {
        date = obj.toDate();
      } else if (typeof (obj._seconds ?? obj.seconds) === "number") {
        date = new Date((obj._seconds ?? obj.seconds)! * 1000);
      }
    }
    if (!date || isNaN(date.getTime())) return "TBD";
    return date.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });
  } catch {
    return "TBD";
  }
}

export function tsToISO(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (typeof value === "object" && value !== null) {
    const obj = value as {
      toDate?: () => Date;
      _seconds?: number;
      seconds?: number;
    };
    if (typeof obj.toDate === "function") {
      return obj.toDate().toISOString();
    }
    const secs = obj._seconds ?? obj.seconds;
    if (typeof secs === "number") {
      return new Date(secs * 1000).toISOString();
    }
  }
  return null;
}

/**
 * Protects CSV exports from Excel / Google Sheets formula injection.
 */
export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? "");
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}
