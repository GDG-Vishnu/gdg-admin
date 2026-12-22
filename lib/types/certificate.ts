export type CertificateType = "PARTICIPATION" | "APPRECIATION";
export type GenerationMode = "PARTICIPATION" | "APPRECIATION" | "BOTH";
export type AppreciationCategory = "GOLD" | "SILVER" | "BRONZE";

export type SheetRecipientStatus =
  | "PENDING"
  | "PROCESSING"
  | "STORED"
  | "SENT"
  | "FAILED"
  | "REVIEW"
  | "DUPLICATE"
  | "INVALID";

export type CertificateStorageStatus = "PENDING" | "STORED" | "FAILED";
export type CertificateEmailStatus =
  | "PENDING"
  | "PROCESSING"
  | "SENT"
  | "FAILED"
  | "REVIEW";

export type CertificateJobStatus =
  | "PENDING"
  | "PROCESSING"
  | "PAUSED_QUOTA"
  | "COMPLETED"
  | "COMPLETED_WITH_ERRORS"
  | "FAILED";

export type VerificationStatus = "ACTIVE" | "REVOKED";

export interface WorksheetConfig {
  participationTab: string;
  appreciationTab: string;
}

export interface EmailTemplateConfig {
  subject: string;
  body: string;
  testEmail: string;
}

export interface CertificateEmailConfiguration {
  participation: EmailTemplateConfig;
  appreciation: EmailTemplateConfig;
}

export interface CertificateConfigDocument {
  eventId: string;
  participationSheetUrl: string;
  participationSlideUrl: string;
  appreciationSheetUrl: string;
  appreciationSlideUrl: string;
  worksheetConfiguration: WorksheetConfig;
  emailConfiguration: CertificateEmailConfiguration;
  archiveFolder: string;
  appsScriptWebAppUrl?: string;
  updatedBy: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface CertificateJobDocument {
  jobId: string;
  eventId: string;
  eventName: string;
  eventDate: string;
  certificateType: GenerationMode;
  configurationSnapshot: {
    participationSheetUrl: string;
    participationSlideUrl: string;
    appreciationSheetUrl: string;
    appreciationSlideUrl: string;
    worksheetConfiguration: WorksheetConfig;
    emailConfiguration: CertificateEmailConfiguration;
    archiveFolder: string;
  };
  status: CertificateJobStatus;
  totalRecipients: number;
  processedCount: number;
  storedCount: number;
  sentCount: number;
  failedCount: number;
  pendingCount: number;
  duplicateCount: number;
  invalidCount: number;
  reviewCount: number;
  pauseReason?: string | null;
  lastError?: string | null;
  createdBy: string;
  createdAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  leaseExpiresAt: string | null;
  workerId?: string | null;
}

export interface PrivateCertificateDocument {
  internalRecordId: string;
  certificateId: string | null;
  eventId: string;
  eventName: string;
  eventDate: string;
  recipientName: string;
  recipientEmail: string;
  certificateType: CertificateType;
  position: string | null;
  category: AppreciationCategory | null;
  idempotencyKey: string;
  verificationUrl: string | null;
  cloudinaryAssetId: string | null;
  cloudinaryPublicId: string | null;
  cloudinaryResourceType: string | null;
  cloudinaryDeliveryType: string | null;
  cloudinaryFormat: string | null;
  cloudinaryBytes: number | null;
  cloudinaryVersion: number | null;
  cloudinaryUploadedAt: string | null;
  cloudinarySecureUrl: string | null;
  approvedPreviewReference: string | null;
  storageStatus: CertificateStorageStatus;
  emailStatus: CertificateEmailStatus;
  verificationStatus?: VerificationStatus;
  revokedReason?: string | null;
  revokedBy?: string | null;
  revokedAt?: string | null;
  generatedAt: string | null;
  sentAt: string | null;
  errorMessage: string | null;
  retryCount: number;
  jobId?: string | null;
}

export interface PublicCertificateDocument {
  certificateId: string;
  recipientName: string;
  eventName: string;
  eventId: string;
  eventDate: string;
  position: string;
  category: AppreciationCategory;
  certificateType: "APPRECIATION";
  issuedBy: string;
  verificationStatus: VerificationStatus;
  issuedAt: string | null;
  approvedPreviewReference: string | null;
  revokedAt?: string | null;
}

export interface CertificateEmailLogDocument {
  logId: string;
  internalRecordId: string;
  certificateId: string | null;
  eventId: string;
  recipientEmail: string;
  certificateType: CertificateType;
  status: "SENT" | "FAILED" | "REVIEW" | "TEST_SENT";
  subject: string;
  errorMessage: string | null;
  attempt: number;
  createdAt: string | null;
}

export interface CertificateAuditLogDocument {
  auditId: string;
  eventId: string;
  action:
    | "CONFIG_SAVED"
    | "LINKS_VALIDATED"
    | "TEST_EMAIL_SENT"
    | "JOB_CREATED"
    | "JOB_CLAIMED"
    | "JOB_COMPLETED"
    | "JOB_PAUSED"
    | "CERTIFICATE_ISSUED"
    | "CERTIFICATE_ARCHIVED"
    | "CERTIFICATE_RETRIED"
    | "CERTIFICATE_RECONCILED"
    | "CERTIFICATE_REVOKED";
  actor: string;
  targetId?: string | null;
  details: Record<string, unknown>;
  createdAt: string | null;
}

export interface SheetValidationSection {
  valid: boolean;
  spreadsheetId: string | null;
  slideId: string | null;
  tabs: string[];
  selectedTab: string;
  missingColumns: string[];
  missingPlaceholders: string[];
  totalRows: number;
  validRecipients: number;
  previouslySentRecipients: number;
  duplicateRecipients: number;
  invalidRecipients: number;
  emailsToSend: number;
  errors: string[];
  warnings: string[];
}

export interface CertificateValidationResponse {
  valid: boolean;
  appsScriptConnected: boolean;
  participation?: SheetValidationSection;
  appreciation?: SheetValidationSection;
  errors: string[];
}
