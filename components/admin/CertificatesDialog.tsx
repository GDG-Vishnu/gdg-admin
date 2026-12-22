"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertTriangle,
  Award,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  History,
  Info,
  Loader2,
  Mail,
  PauseCircle,
  Play,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import type { ManagedEvent } from "@/lib/types/managed-event";
import type {
  CertificateAuditLogDocument,
  CertificateConfigDocument,
  CertificateJobDocument,
  CertificateValidationResponse,
  GenerationMode,
  PrivateCertificateDocument,
} from "@/lib/types/certificate";
import {
  CERTIFICATE_BASE_URL,
  getDefaultCertificateConfigDoc,
  sanitizeCsvCell,
} from "@/lib/certificates/constants";

interface CertificatesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  event: ManagedEvent;
}

type ModalTab = "generate" | "progress" | "history" | "failed";

interface CertificateStatsPayload {
  analytics: {
    totalRecipients: number;
    totalGenerated: number;
    totalStored: number;
    sent: number;
    processing: number;
    pending: number;
    failed: number;
    duplicates: number;
    invalid: number;
    review: number;
    revoked: number;
  };
  jobs: CertificateJobDocument[];
  activeJob: CertificateJobDocument | null;
}

interface PreviewModalState {
  title: string;
  recipientName: string;
  certificateType: "PARTICIPATION" | "APPRECIATION";
  eventName: string;
  eventDate: string;
  position?: string | null;
  category?: string | null;
  certificateId?: string | null;
  verificationUrl?: string | null;
  qrDataUrl?: string | null;
  pdfBase64?: string | null;
  thumbnailDataUrl?: string | null;
  approvedPreviewReference?: string | null;
  downloadRecordId?: string | null;
  unresolvedPlaceholders?: string[];
  warning?: string | null;
}

function formatTs(iso: string | null | undefined): string {
  if (!iso) return "–";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "–";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function emailBadgeClass(status: string): string {
  switch (status) {
    case "SENT":
      return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30";
    case "PROCESSING":
      return "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30";
    case "FAILED":
      return "bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/30";
    case "REVIEW":
      return "bg-orange-500/15 text-orange-700 dark:text-orange-400 border-orange-500/30";
    default:
      return "bg-zinc-500/15 text-zinc-700 dark:text-zinc-300 border-zinc-500/30";
  }
}

function storageBadgeClass(status: string): string {
  switch (status) {
    case "STORED":
      return "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30";
    case "FAILED":
      return "bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/30";
    default:
      return "bg-zinc-500/15 text-zinc-700 dark:text-zinc-300 border-zinc-500/30";
  }
}

export function CertificatesDialog({
  open,
  onOpenChange,
  event,
}: CertificatesDialogProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>("generate");
  const [loadingInitial, setLoadingInitial] = useState(false);

  // Event & Admin context retrieved from backend
  const [adminEmail, setAdminEmail] = useState("");
  const [eventDateDisplay, setEventDateDisplay] = useState("");
  const [appsScriptConfigured, setAppsScriptConfigured] = useState(false);

  // Form config state
  const [config, setConfig] = useState<CertificateConfigDocument>(() =>
    getDefaultCertificateConfigDoc(event.eventId, event.eventId),
  );
  const [generationMode, setGenerationMode] =
    useState<GenerationMode>("PARTICIPATION");
  const [showScriptConfig, setShowScriptConfig] = useState(false);

  // Validation & feedback
  const [savingConfig, setSavingConfig] = useState(false);
  const [validating, setValidating] = useState(false);
  const [validationResult, setValidationResult] =
    useState<CertificateValidationResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState<
    "PARTICIPATION" | "APPRECIATION" | null
  >(null);
  const [testLoading, setTestLoading] = useState<
    "PARTICIPATION" | "APPRECIATION" | null
  >(null);
  const [submittingJob, setSubmittingJob] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const [banner, setBanner] = useState<{
    type: "success" | "error" | "info";
    message: string;
  } | null>(null);

  // Preview, Audit & Revoke sub-modals
  const [previewData, setPreviewData] = useState<PreviewModalState | null>(null);
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState<CertificateAuditLogDocument[]>([]);
  const [revokeTarget, setRevokeTarget] =
    useState<PrivateCertificateDocument | null>(null);
  const [revokeReason, setRevokeReason] = useState("");
  const [revoking, setRevoking] = useState(false);
  const [errorDetailTarget, setErrorDetailTarget] =
    useState<PrivateCertificateDocument | null>(null);

  // Progress & Stats
  const [statsData, setStatsData] = useState<CertificateStatsPayload | null>(
    null,
  );
  const [loadingStats, setLoadingStats] = useState(false);

  // History & Failed/Review
  const [historyRecords, setHistoryRecords] = useState<
    PrivateCertificateDocument[]
  >([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTotalPages, setHistoryTotalPages] = useState(1);
  const [historyTotalItems, setHistoryTotalItems] = useState(0);
  const [historySearch, setHistorySearch] = useState("");
  const [historyTypeFilter, setHistoryTypeFilter] = useState("ALL");
  const [historyStatusFilter, setHistoryStatusFilter] = useState("ALL");

  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [bulkRetrying, setBulkRetrying] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const needParticipation =
    generationMode === "PARTICIPATION" || generationMode === "BOTH";
  const needAppreciation =
    generationMode === "APPRECIATION" || generationMode === "BOTH";

  const fetchConfig = useCallback(async () => {
    setLoadingInitial(true);
    try {
      const res = await fetch(
        `/api/events/${event.eventId}/certificates/config`,
      );
      const data = await res.json();
      if (!res.ok) {
        setBanner({
          type: "error",
          message: data.error || "Failed to load certificate configuration.",
        });
        return;
      }
      setConfig(data.config);
      setAdminEmail(data.admin?.email || "");
      setEventDateDisplay(data.event?.formattedDate || "");
      setAppsScriptConfigured(Boolean(data.appsScriptConfigured));

      // Infer smart initial mode based on saved URLs
      const hasPart = Boolean(
        data.config?.participationSheetUrl ||
          data.config?.participationSlideUrl,
      );
      const hasAppr = Boolean(
        data.config?.appreciationSheetUrl || data.config?.appreciationSlideUrl,
      );
      if (hasPart && hasAppr) setGenerationMode("BOTH");
      else if (hasAppr && !hasPart) setGenerationMode("APPRECIATION");
      else setGenerationMode("PARTICIPATION");
    } catch {
      setBanner({
        type: "error",
        message: "Network error while loading certificate configuration.",
      });
    } finally {
      setLoadingInitial(false);
    }
  }, [event.eventId]);

  const fetchStats = useCallback(async () => {
    setLoadingStats(true);
    try {
      const res = await fetch(
        `/api/events/${event.eventId}/certificates/stats`,
      );
      const data = await res.json();
      if (res.ok) {
        setStatsData(data);
      }
    } catch {
      // ignore transient poll failure
    } finally {
      setLoadingStats(false);
    }
  }, [event.eventId]);

  const fetchHistory = useCallback(
    async (opts?: { includeAudit?: boolean; loadAll?: boolean }) => {
      setHistoryLoading(true);
      try {
        const qs = new URLSearchParams({
          page: String(historyPage),
          limit: "12",
          search: historySearch,
          type: historyTypeFilter,
          emailStatus: historyStatusFilter,
        });
        if (opts?.includeAudit) qs.set("includeAudit", "true");
        if (opts?.loadAll) qs.set("all", "true");

        const res = await fetch(
          `/api/events/${event.eventId}/certificates/history?${qs.toString()}`,
        );
        const data = await res.json();
        if (res.ok) {
          setHistoryRecords(data.data || []);
          setHistoryTotalPages(data.pagination?.totalPages || 1);
          setHistoryTotalItems(data.pagination?.totalItems || 0);
          if (Array.isArray(data.auditLogs)) {
            setAuditLogs(data.auditLogs);
          }
        }
      } catch {
        setBanner({
          type: "error",
          message: "Failed to load certificate history.",
        });
      } finally {
        setHistoryLoading(false);
      }
    },
    [
      event.eventId,
      historyPage,
      historySearch,
      historyTypeFilter,
      historyStatusFilter,
    ],
  );

  useEffect(() => {
    if (open) {
      setBanner(null);
      setValidationResult(null);
      fetchConfig();
      fetchStats();
      fetchHistory({ includeAudit: true });
    }
  }, [open, fetchConfig, fetchStats, fetchHistory]);

  // Refresh history whenever filters/page change while modal is open
  useEffect(() => {
    if (open && (activeTab === "history" || activeTab === "failed")) {
      fetchHistory();
    }
  }, [open, activeTab, fetchHistory]);

  // Poll live job progress every 5s while an active job is PENDING or PROCESSING
  useEffect(() => {
    if (!open || !statsData?.activeJob) return;
    const st = statsData.activeJob.status;
    if (st !== "PENDING" && st !== "PROCESSING") return;
    const timer = setInterval(() => {
      fetchStats();
      if (activeTab === "history" || activeTab === "failed") {
        fetchHistory();
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [open, statsData?.activeJob, activeTab, fetchStats, fetchHistory]);

  /* ── Handlers ── */

  async function handleSaveConfig(silent = false): Promise<boolean> {
    setSavingConfig(true);
    if (!silent) setBanner(null);
    try {
      const res = await fetch(
        `/api/events/${event.eventId}/certificates/config`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(config),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        setBanner({
          type: "error",
          message: data.error || "Failed to save configuration.",
        });
        return false;
      }
      setConfig(data.config);
      setAppsScriptConfigured(Boolean(data.config?.appsScriptWebAppUrl));
      if (!silent) {
        setBanner({
          type: "success",
          message: "Certificate configuration saved for this event.",
        });
      }
      return true;
    } catch {
      setBanner({
        type: "error",
        message: "Network error while saving configuration.",
      });
      return false;
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleValidateLinks(): Promise<CertificateValidationResponse | null> {
    setValidating(true);
    setBanner(null);
    try {
      const res = await fetch(
        `/api/events/${event.eventId}/certificates/validate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: generationMode,
            participationSheetUrl: config.participationSheetUrl,
            participationSlideUrl: config.participationSlideUrl,
            appreciationSheetUrl: config.appreciationSheetUrl,
            appreciationSlideUrl: config.appreciationSlideUrl,
            worksheetConfiguration: config.worksheetConfiguration,
            appsScriptWebAppUrl: config.appsScriptWebAppUrl,
          }),
        },
      );
      const data: CertificateValidationResponse = await res.json();
      setValidationResult(data);

      // Auto-select default worksheet tab if returned and unset
      if (data.participation?.selectedTab && !config.worksheetConfiguration.participationTab) {
        setConfig((prev) => ({
          ...prev,
          worksheetConfiguration: {
            ...prev.worksheetConfiguration,
            participationTab: data.participation!.selectedTab,
          },
        }));
      }
      if (data.appreciation?.selectedTab && !config.worksheetConfiguration.appreciationTab) {
        setConfig((prev) => ({
          ...prev,
          worksheetConfiguration: {
            ...prev.worksheetConfiguration,
            appreciationTab: data.appreciation!.selectedTab,
          },
        }));
      }

      if (data.valid) {
        setBanner({
          type: "success",
          message:
            "All spreadsheets, tabs, columns, Slides templates, and placeholders validated successfully.",
        });
      } else {
        setBanner({
          type: "error",
          message:
            data.errors?.[0] || "Validation reported issues. Review details below.",
        });
      }
      return data;
    } catch {
      setBanner({
        type: "error",
        message: "Network error while validating Google links.",
      });
      return null;
    } finally {
      setValidating(false);
    }
  }

  async function handlePreview(type: "PARTICIPATION" | "APPRECIATION") {
    const slideUrl =
      type === "APPRECIATION"
        ? config.appreciationSlideUrl
        : config.participationSlideUrl;
    if (!slideUrl.trim()) {
      setBanner({
        type: "error",
        message: `Enter a ${type.toLowerCase()} Google Slides URL first.`,
      });
      return;
    }
    setPreviewLoading(type);
    setBanner(null);
    try {
      const res = await fetch(
        `/api/events/${event.eventId}/certificates/preview`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            certificateType: type,
            slideUrl,
            sampleName: adminEmail ? adminEmail.split("@")[0] : "Adiseshu Hanumanthu",
            samplePosition: "Winner",
            appsScriptWebAppUrl: config.appsScriptWebAppUrl,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        setBanner({
          type: "error",
          message: data.error || "Failed to preview certificate.",
        });
        return;
      }
      setPreviewData({
        title: `${type === "APPRECIATION" ? "Appreciation" : "Participation"} Template Preview`,
        recipientName: data.sampleName,
        certificateType: type,
        eventName: data.eventName,
        eventDate: data.eventDate,
        position: type === "APPRECIATION" ? data.position : null,
        category: type === "APPRECIATION" ? data.category : null,
        certificateId: data.certificateId,
        verificationUrl: data.verificationUrl,
        qrDataUrl: data.qrDataUrl,
        pdfBase64: data.pdfBase64,
        thumbnailDataUrl: data.thumbnailDataUrl,
        unresolvedPlaceholders: data.unresolvedPlaceholders,
        warning: data.warning,
      });
    } catch {
      setBanner({
        type: "error",
        message: "Failed to generate certificate preview.",
      });
    } finally {
      setPreviewLoading(null);
    }
  }

  async function handleSendTestEmail(type: "PARTICIPATION" | "APPRECIATION") {
    const emailCfg =
      type === "APPRECIATION"
        ? config.emailConfiguration.appreciation
        : config.emailConfiguration.participation;
    const slideUrl =
      type === "APPRECIATION"
        ? config.appreciationSlideUrl
        : config.participationSlideUrl;

    setTestLoading(type);
    setBanner(null);
    try {
      const res = await fetch(
        `/api/events/${event.eventId}/certificates/test`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            certificateType: type,
            testEmail: emailCfg.testEmail,
            slideUrl,
            subject: emailCfg.subject,
            body: emailCfg.body,
            appsScriptWebAppUrl: config.appsScriptWebAppUrl,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        setBanner({
          type: "error",
          message: data.error || "Test email failed.",
        });
        return;
      }
      setBanner({
        type: "success",
        message: data.message || `Sample test email sent to ${emailCfg.testEmail}.`,
      });
    } catch {
      setBanner({
        type: "error",
        message: "Network error while sending test email.",
      });
    } finally {
      setTestLoading(null);
    }
  }

  async function handlePrepareGenerate() {
    const saved = await handleSaveConfig(true);
    if (!saved) return;
    const validated = await handleValidateLinks();
    if (validated?.valid) {
      setConfirmOpen(true);
    }
  }

  async function handleConfirmGenerateJob() {
    if (submittingJob) return;
    setSubmittingJob(true);
    setBanner(null);
    try {
      const totalToSend =
        (needParticipation
          ? validationResult?.participation?.emailsToSend ?? 0
          : 0) +
        (needAppreciation
          ? validationResult?.appreciation?.emailsToSend ?? 0
          : 0);

      const res = await fetch(
        `/api/events/${event.eventId}/certificates/generate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: generationMode,
            ...config,
            totalRecipients: totalToSend,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        setBanner({
          type: "error",
          message: data.error || "Failed to queue certificate job.",
        });
        return;
      }
      setConfirmOpen(false);
      setActiveTab("progress");
      setBanner({
        type: "success",
        message: `Background job ${data.jobId} queued. The global Apps Script worker will process certificates automatically even if you close this modal.`,
      });
      await fetchStats();
    } catch {
      setBanner({
        type: "error",
        message: "Network error while creating certificate job.",
      });
    } finally {
      setSubmittingJob(false);
    }
  }

  async function handleRetryRecord(
    recordId: string,
    reconcileAction?: "MARK_SENT" | "ALLOW_RETRY",
  ) {
    setRetryingId(recordId);
    setBanner(null);
    try {
      const res = await fetch(`/api/certificates/${recordId}/retry`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          reconcileAction ? { reconcileAction } : {},
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({
          type: "error",
          message: data.error || "Retry failed.",
        });
        return;
      }
      setBanner({
        type: "success",
        message: data.message || "Retry completed.",
      });
      await Promise.all([fetchStats(), fetchHistory()]);
    } catch {
      setBanner({
        type: "error",
        message: "Network error while retrying certificate.",
      });
    } finally {
      setRetryingId(null);
    }
  }

  async function handleRetryAllFailed() {
    const failedItems = historyRecords.filter(
      (r) => r.emailStatus === "FAILED",
    );
    if (failedItems.length === 0) {
      setActiveTab("failed");
      return;
    }
    setBulkRetrying(true);
    setBanner(null);
    let ok = 0;
    let fail = 0;
    for (const item of failedItems) {
      try {
        const res = await fetch(
          `/api/certificates/${item.internalRecordId}/retry`,
          { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
        );
        if (res.ok) ok++;
        else fail++;
      } catch {
        fail++;
      }
    }
    setBulkRetrying(false);
    setBanner({
      type: fail === 0 ? "success" : "error",
      message: `Retried ${ok + fail} failed records: ${ok} succeeded, ${fail} failed.`,
    });
    await Promise.all([fetchStats(), fetchHistory()]);
  }

  async function handleConfirmRevoke() {
    if (!revokeTarget) return;
    setRevoking(true);
    setBanner(null);
    try {
      const res = await fetch(
        `/api/certificates/${revokeTarget.internalRecordId}/revoke`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reason: revokeReason.trim() || "Revoked by administrator",
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        setBanner({
          type: "error",
          message: data.error || "Failed to revoke certificate.",
        });
        return;
      }
      setRevokeTarget(null);
      setRevokeReason("");
      setBanner({
        type: "success",
        message: `Certificate ${data.certificateId} has been revoked.`,
      });
      await Promise.all([fetchStats(), fetchHistory()]);
    } catch {
      setBanner({
        type: "error",
        message: "Network error while revoking certificate.",
      });
    } finally {
      setRevoking(false);
    }
  }

  async function handleDownloadCsvReport() {
    try {
      const res = await fetch(
        `/api/events/${event.eventId}/certificates/history?all=true`,
      );
      const payload = await res.json();
      const rows: PrivateCertificateDocument[] = payload.data || [];
      if (rows.length === 0) {
        setBanner({
          type: "info",
          message: "No certificate records available yet for CSV export.",
        });
        return;
      }
      const headers = [
        "Internal Record ID",
        "Recipient Name",
        "Email",
        "Certificate Type",
        "Position",
        "Category",
        "Certificate ID",
        "Verification URL",
        "Storage Status",
        "Email Status",
        "Verification Status",
        "Generated At",
        "Sent At",
        "Retry Count",
        "Error Message",
      ];
      const csvLines = [
        headers.map((h) => sanitizeCsvCell(h)).join(","),
        ...rows.map((r) =>
          [
            r.internalRecordId,
            r.recipientName,
            r.recipientEmail,
            r.certificateType,
            r.position || "",
            r.category || "",
            r.certificateId || "",
            r.verificationUrl || "",
            r.storageStatus,
            r.emailStatus,
            r.verificationStatus || "",
            r.generatedAt || "",
            r.sentAt || "",
            r.retryCount,
            r.errorMessage || "",
          ]
            .map((cell) => sanitizeCsvCell(cell))
            .join(","),
        ),
      ];
      const blob = new Blob([csvLines.join("\n")], {
        type: "text/csv;charset=utf-8;",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `certificates-${event.eventId}-report.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setBanner({
        type: "error",
        message: "Failed to generate CSV report.",
      });
    }
  }

  function handleCopyVerificationUrl(url: string, key: string) {
    navigator.clipboard.writeText(url);
    setCopiedId(key);
    setTimeout(() => setCopiedId(null), 1800);
  }

  const confirmationSummary = useMemo(() => {
    const part = needParticipation ? validationResult?.participation : undefined;
    const appr = needAppreciation ? validationResult?.appreciation : undefined;
    return {
      totalRecipients: (part?.totalRows || 0) + (appr?.totalRows || 0),
      validRecipients:
        (part?.validRecipients || 0) + (appr?.validRecipients || 0),
      previouslySent:
        (part?.previouslySentRecipients || 0) +
        (appr?.previouslySentRecipients || 0),
      duplicates:
        (part?.duplicateRecipients || 0) + (appr?.duplicateRecipients || 0),
      invalid: (part?.invalidRecipients || 0) + (appr?.invalidRecipients || 0),
      emailsToSend: (part?.emailsToSend || 0) + (appr?.emailsToSend || 0),
    };
  }, [needParticipation, needAppreciation, validationResult]);

  const failedAndReviewRecords = useMemo(
    () =>
      historyRecords.filter(
        (r) => r.emailStatus === "FAILED" || r.emailStatus === "REVIEW",
      ),
    [historyRecords],
  );

  const activeJob = statsData?.activeJob || statsData?.jobs?.[0] || null;
  const progressPct =
    activeJob && activeJob.totalRecipients > 0
      ? Math.min(
          100,
          Math.round(
            (activeJob.processedCount / activeJob.totalRecipients) * 100,
          ),
        )
      : 0;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="w-[96vw] max-w-5xl sm:max-w-5xl max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden">
          {/* ── Top Header ── */}
          <DialogHeader className="px-5 py-4 border-b border-border bg-card shrink-0 pr-12">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <DialogTitle className="flex items-center gap-2 text-base sm:text-lg">
                  <Award className="h-4 w-4 text-primary shrink-0" />
                  <span className="truncate">
                    Certificates — {event.title}
                  </span>
                </DialogTitle>
                <DialogDescription className="text-xs mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>ID: {event.eventId}</span>
                  <span>&middot;</span>
                  <span>{eventDateDisplay || "TBD"}</span>
                  <span>&middot;</span>
                  <span>{event.eventType}</span>
                  <span>&middot;</span>
                  <span>{event.venue || "TBD"}</span>
                  <span>&middot;</span>
                  <span className="font-medium text-foreground">
                    {event.status}
                  </span>
                  {adminEmail && (
                    <>
                      <span>&middot;</span>
                      <span>Admin: {adminEmail}</span>
                    </>
                  )}
                </DialogDescription>
              </div>
              <div className="flex items-center gap-2">
                <Badge
                  variant="outline"
                  className={`text-[10px] ${
                    appsScriptConfigured
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                      : "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                  }`}
                >
                  {appsScriptConfigured
                    ? "Apps Script Connected"
                    : "Apps Script Setup Needed"}
                </Badge>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  onClick={() => setShowScriptConfig((v) => !v)}
                >
                  {showScriptConfig ? "Hide Worker URL" : "Worker URL"}
                </Button>
              </div>
            </div>

            {/* Optional Global Apps Script Web App URL bar */}
            {showScriptConfig && (
              <div className="mt-3 pt-3 border-t border-border flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <Label className="text-xs whitespace-nowrap text-muted-foreground">
                  Global Apps Script Web App URL:
                </Label>
                <Input
                  type="url"
                  value={config.appsScriptWebAppUrl || ""}
                  onChange={(e) =>
                    setConfig((p) => ({
                      ...p,
                      appsScriptWebAppUrl: e.target.value,
                    }))
                  }
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="h-8 text-xs font-mono flex-1"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs shrink-0"
                  onClick={() => handleSaveConfig(false)}
                  disabled={savingConfig}
                >
                  {savingConfig ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                  ) : (
                    <Save className="h-3.5 w-3.5 mr-1" />
                  )}
                  Save URL
                </Button>
              </div>
            )}

            {/* 4 Navigation Tabs */}
            <div className="flex flex-wrap gap-1.5 pt-3">
              {(
                [
                  { id: "generate", label: "Generate Certificates", icon: Sparkles },
                  { id: "progress", label: "Progress", icon: Clock },
                  {
                    id: "history",
                    label: `Certificate History (${statsData?.analytics.totalGenerated ?? historyTotalItems})`,
                    icon: History,
                  },
                  {
                    id: "failed",
                    label: `Failed / Review (${
                      (statsData?.analytics.failed ?? 0) +
                      (statsData?.analytics.review ?? 0)
                    })`,
                    icon: AlertTriangle,
                  },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border ${
                    activeTab === id
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-muted/40 text-muted-foreground border-border hover:text-foreground hover:bg-muted"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>
          </DialogHeader>

          {/* ── Scrollable Body ── */}
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {banner && (
              <div
                className={`flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
                  banner.type === "success"
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                    : banner.type === "error"
                      ? "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400"
                      : "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-400"
                }`}
              >
                {banner.type === "success" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                ) : banner.type === "error" ? (
                  <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
                ) : (
                  <Info className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <span className="flex-1">{banner.message}</span>
                <button
                  type="button"
                  onClick={() => setBanner(null)}
                  className="opacity-70 hover:opacity-100"
                >
                  Dismiss
                </button>
              </div>
            )}

            {loadingInitial ? (
              <div className="flex items-center justify-center py-16 text-sm text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin mr-2" />
                Loading certificate workspace...
              </div>
            ) : (
              <>
                {/* ══════════════════════════════════════════════════
                    TAB 1: GENERATE CERTIFICATES
                ══════════════════════════════════════════════════ */}
                {activeTab === "generate" && (
                  <div className="space-y-5">
                    {/* Generation Option Selector */}
                    <div className="rounded-xl border border-border bg-muted/20 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Generation Mode
                        </p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Choose which certificate tracks to configure and issue for{" "}
                          <strong>{event.title}</strong>.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {(
                          [
                            { id: "PARTICIPATION", label: "Participation Only" },
                            { id: "APPRECIATION", label: "Appreciation Only" },
                            { id: "BOTH", label: "Both" },
                          ] as const
                        ).map((opt) => (
                          <Button
                            key={opt.id}
                            type="button"
                            size="sm"
                            variant={
                              generationMode === opt.id ? "default" : "outline"
                            }
                            className="h-8 text-xs"
                            onClick={() => setGenerationMode(opt.id)}
                          >
                            {opt.label}
                          </Button>
                        ))}
                      </div>
                    </div>

                    {/* Section A: Participation Certificates */}
                    {needParticipation && (
                      <div className="rounded-xl border border-border bg-card overflow-hidden">
                        <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2 bg-muted/20">
                          <div className="flex items-center gap-2">
                            <FileCheck2 className="h-4 w-4 text-blue-500" />
                            <span className="text-xs font-semibold uppercase tracking-wide">
                              A. Participation Certificates
                            </span>
                          </div>
                          <span className="text-[11px] text-muted-foreground">
                            Placeholders: {"{{NAME}}, {{EVENT_NAME}}, {{EVENT_DATE}}"}
                          </span>
                        </div>

                        <div className="p-4 space-y-3.5">
                          <div className="grid gap-3 md:grid-cols-2">
                            <div className="space-y-1.5">
                              <Label className="text-xs">
                                Participant Google Spreadsheet URL *
                              </Label>
                              <Input
                                type="url"
                                value={config.participationSheetUrl}
                                onChange={(e) =>
                                  setConfig((p) => ({
                                    ...p,
                                    participationSheetUrl: e.target.value,
                                  }))
                                }
                                placeholder="https://docs.google.com/spreadsheets/d/..."
                                className="h-8 text-xs font-mono"
                              />
                            </div>
                            <div className="space-y-1.5">
                              <Label className="text-xs">
                                Participation Google Slides Template URL *
                              </Label>
                              <Input
                                type="url"
                                value={config.participationSlideUrl}
                                onChange={(e) =>
                                  setConfig((p) => ({
                                    ...p,
                                    participationSlideUrl: e.target.value,
                                  }))
                                }
                                placeholder="https://docs.google.com/presentation/d/..."
                                className="h-8 text-xs font-mono"
                              />
                            </div>
                          </div>

                          {/* Worksheet Tab Selector (shown when validated tabs exist) */}
                          {validationResult?.participation?.tabs &&
                            validationResult.participation.tabs.length > 0 && (
                              <div className="grid gap-3 md:grid-cols-2 items-end">
                                <div className="space-y-1.5">
                                  <Label className="text-xs">
                                    Participation Worksheet Tab
                                  </Label>
                                  <Select
                                    value={
                                      config.worksheetConfiguration
                                        .participationTab ||
                                      validationResult.participation.selectedTab
                                    }
                                    onValueChange={(tab) =>
                                      setConfig((p) => ({
                                        ...p,
                                        worksheetConfiguration: {
                                          ...p.worksheetConfiguration,
                                          participationTab: tab,
                                        },
                                      }))
                                    }
                                  >
                                    <SelectTrigger className="h-8 text-xs">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {validationResult.participation.tabs.map(
                                        (tab) => (
                                          <SelectItem key={tab} value={tab}>
                                            {tab}
                                          </SelectItem>
                                        ),
                                      )}
                                    </SelectContent>
                                  </Select>
                                </div>
                                <div className="text-xs text-muted-foreground">
                                  Valid: {validationResult.participation.validRecipients} &middot;
                                  Already Sent:{" "}
                                  {validationResult.participation.previouslySentRecipients} &middot;
                                  To Send: {validationResult.participation.emailsToSend}
                                </div>
                              </div>
                            )}

                          <div className="space-y-1.5">
                            <Label className="text-xs">
                              Participation Email Subject *
                            </Label>
                            <Input
                              value={config.emailConfiguration.participation.subject}
                              onChange={(e) =>
                                setConfig((p) => ({
                                  ...p,
                                  emailConfiguration: {
                                    ...p.emailConfiguration,
                                    participation: {
                                      ...p.emailConfiguration.participation,
                                      subject: e.target.value,
                                    },
                                  },
                                }))
                              }
                              className="h-8 text-xs"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <Label className="text-xs">
                              Participation Email Body *
                            </Label>
                            <Textarea
                              rows={5}
                              value={config.emailConfiguration.participation.body}
                              onChange={(e) =>
                                setConfig((p) => ({
                                  ...p,
                                  emailConfiguration: {
                                    ...p.emailConfiguration,
                                    participation: {
                                      ...p.emailConfiguration.participation,
                                      body: e.target.value,
                                    },
                                  },
                                }))
                              }
                              className="text-xs"
                            />
                          </div>

                          <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2 pt-1">
                            <div className="flex-1 space-y-1.5">
                              <Label className="text-xs">
                                Test Email Address
                              </Label>
                              <Input
                                type="email"
                                value={
                                  config.emailConfiguration.participation
                                    .testEmail
                                }
                                onChange={(e) =>
                                  setConfig((p) => ({
                                    ...p,
                                    emailConfiguration: {
                                      ...p.emailConfiguration,
                                      participation: {
                                        ...p.emailConfiguration.participation,
                                        testEmail: e.target.value,
                                      },
                                    },
                                  }))
                                }
                                placeholder="organizer@vishnu.edu.in"
                                className="h-8 text-xs"
                              />
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-8 text-xs"
                              disabled={previewLoading !== null}
                              onClick={() => handlePreview("PARTICIPATION")}
                            >
                              {previewLoading === "PARTICIPATION" ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                              ) : (
                                <Eye className="h-3.5 w-3.5 mr-1.5" />
                              )}
                              Preview Certificate
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-8 text-xs"
                              disabled={testLoading !== null}
                              onClick={() =>
                                handleSendTestEmail("PARTICIPATION")
                              }
                            >
                              {testLoading === "PARTICIPATION" ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                              ) : (
                                <Mail className="h-3.5 w-3.5 mr-1.5" />
                              )}
                              Send Test Email
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Section B: Appreciation Certificates */}
                    {needAppreciation && (
                      <div className="rounded-xl border border-border bg-card overflow-hidden">
                        <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2 bg-muted/20">
                          <div className="flex items-center gap-2">
                            <Award className="h-4 w-4 text-amber-500" />
                            <span className="text-xs font-semibold uppercase tracking-wide">
                              B. Appreciation Certificates (Winners)
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="outline" className="text-[10px]">
                              Slide 1: GOLD
                            </Badge>
                            <Badge variant="outline" className="text-[10px]">
                              Slide 2: SILVER
                            </Badge>
                            <Badge variant="outline" className="text-[10px]">
                              Slide 3: BRONZE
                            </Badge>
                            <Badge variant="outline" className="text-[10px]">
                              16-Hex ID + QR
                            </Badge>
                          </div>
                        </div>

                        <div className="p-4 space-y-3.5">
                          <div className="rounded-lg border border-border bg-muted/20 px-3 py-2 text-[11px] text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span>
                              Required Sheet Columns: <strong>Name, Email, Position</strong>
                            </span>
                            <span>&middot;</span>
                            <span>
                              Placeholders:{" "}
                              {"{{NAME}}, {{EVENT_NAME}}, {{EVENT_DATE}}, {{POSITION}}, {{CATEGORY}}, {{CERTIFICATE_ID}}, {{QR_CODE}}"}
                            </span>
                            <span>&middot;</span>
                            <span>
                              Verify Base: <code>{CERTIFICATE_BASE_URL}/&#123;certificateId&#125;</code>
                            </span>
                          </div>

                          <div className="grid gap-3 md:grid-cols-2">
                            <div className="space-y-1.5">
                              <Label className="text-xs">
                                Winners Google Spreadsheet URL *
                              </Label>
                              <Input
                                type="url"
                                value={config.appreciationSheetUrl}
                                onChange={(e) =>
                                  setConfig((p) => ({
                                    ...p,
                                    appreciationSheetUrl: e.target.value,
                                  }))
                                }
                                placeholder="https://docs.google.com/spreadsheets/d/..."
                                className="h-8 text-xs font-mono"
                              />
                            </div>
                            <div className="space-y-1.5">
                              <Label className="text-xs">
                                Appreciation Google Slides Template URL (3 Slides) *
                              </Label>
                              <Input
                                type="url"
                                value={config.appreciationSlideUrl}
                                onChange={(e) =>
                                  setConfig((p) => ({
                                    ...p,
                                    appreciationSlideUrl: e.target.value,
                                  }))
                                }
                                placeholder="https://docs.google.com/presentation/d/..."
                                className="h-8 text-xs font-mono"
                              />
                            </div>
                          </div>

                          {validationResult?.appreciation?.tabs &&
                            validationResult.appreciation.tabs.length > 0 && (
                              <div className="grid gap-3 md:grid-cols-2 items-end">
                                <div className="space-y-1.5">
                                  <Label className="text-xs">
                                    Appreciation Worksheet Tab
                                  </Label>
                                  <Select
                                    value={
                                      config.worksheetConfiguration
                                        .appreciationTab ||
                                      validationResult.appreciation.selectedTab
                                    }
                                    onValueChange={(tab) =>
                                      setConfig((p) => ({
                                        ...p,
                                        worksheetConfiguration: {
                                          ...p.worksheetConfiguration,
                                          appreciationTab: tab,
                                        },
                                      }))
                                    }
                                  >
                                    <SelectTrigger className="h-8 text-xs">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {validationResult.appreciation.tabs.map(
                                        (tab) => (
                                          <SelectItem key={tab} value={tab}>
                                            {tab}
                                          </SelectItem>
                                        ),
                                      )}
                                    </SelectContent>
                                  </Select>
                                </div>
                                <div className="text-xs text-muted-foreground">
                                  Valid: {validationResult.appreciation.validRecipients} &middot;
                                  Already Sent:{" "}
                                  {validationResult.appreciation.previouslySentRecipients} &middot;
                                  To Send: {validationResult.appreciation.emailsToSend}
                                </div>
                              </div>
                            )}

                          <div className="space-y-1.5">
                            <Label className="text-xs">
                              Appreciation Email Subject *
                            </Label>
                            <Input
                              value={config.emailConfiguration.appreciation.subject}
                              onChange={(e) =>
                                setConfig((p) => ({
                                  ...p,
                                  emailConfiguration: {
                                    ...p.emailConfiguration,
                                    appreciation: {
                                      ...p.emailConfiguration.appreciation,
                                      subject: e.target.value,
                                    },
                                  },
                                }))
                              }
                              className="h-8 text-xs"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <Label className="text-xs">
                              Appreciation Email Body *
                            </Label>
                            <Textarea
                              rows={6}
                              value={config.emailConfiguration.appreciation.body}
                              onChange={(e) =>
                                setConfig((p) => ({
                                  ...p,
                                  emailConfiguration: {
                                    ...p.emailConfiguration,
                                    appreciation: {
                                      ...p.emailConfiguration.appreciation,
                                      body: e.target.value,
                                    },
                                  },
                                }))
                              }
                              className="text-xs"
                            />
                          </div>

                          <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2 pt-1">
                            <div className="flex-1 space-y-1.5">
                              <Label className="text-xs">
                                Test Email Address
                              </Label>
                              <Input
                                type="email"
                                value={
                                  config.emailConfiguration.appreciation
                                    .testEmail
                                }
                                onChange={(e) =>
                                  setConfig((p) => ({
                                    ...p,
                                    emailConfiguration: {
                                      ...p.emailConfiguration,
                                      appreciation: {
                                        ...p.emailConfiguration.appreciation,
                                        testEmail: e.target.value,
                                      },
                                    },
                                  }))
                                }
                                placeholder="organizer@vishnu.edu.in"
                                className="h-8 text-xs"
                              />
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-8 text-xs"
                              disabled={previewLoading !== null}
                              onClick={() => handlePreview("APPRECIATION")}
                            >
                              {previewLoading === "APPRECIATION" ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                              ) : (
                                <Eye className="h-3.5 w-3.5 mr-1.5" />
                              )}
                              Preview Certificate
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-8 text-xs"
                              disabled={testLoading !== null}
                              onClick={() =>
                                handleSendTestEmail("APPRECIATION")
                              }
                            >
                              {testLoading === "APPRECIATION" ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                              ) : (
                                <Mail className="h-3.5 w-3.5 mr-1.5" />
                              )}
                              Send Test Email
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Validation Summary Panel */}
                    {validationResult && (
                      <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-2 text-xs">
                        <p className="font-semibold">Validation Summary</p>
                        {validationResult.errors.length > 0 && (
                          <ul className="list-disc pl-5 text-red-600 dark:text-red-400 space-y-1">
                            {validationResult.errors.map((err, i) => (
                              <li key={i}>{err}</li>
                            ))}
                          </ul>
                        )}
                        {validationResult.participation && (
                          <p className="text-muted-foreground">
                            <strong>Participation:</strong>{" "}
                            {validationResult.participation.totalRows} rows &middot;{" "}
                            {validationResult.participation.validRecipients} valid &middot;{" "}
                            {validationResult.participation.previouslySentRecipients} sent &middot;{" "}
                            {validationResult.participation.duplicateRecipients} duplicate &middot;{" "}
                            {validationResult.participation.invalidRecipients} invalid &middot;{" "}
                            <strong>{validationResult.participation.emailsToSend} to send</strong>
                          </p>
                        )}
                        {validationResult.appreciation && (
                          <p className="text-muted-foreground">
                            <strong>Appreciation:</strong>{" "}
                            {validationResult.appreciation.totalRows} rows &middot;{" "}
                            {validationResult.appreciation.validRecipients} valid &middot;{" "}
                            {validationResult.appreciation.previouslySentRecipients} sent &middot;{" "}
                            {validationResult.appreciation.duplicateRecipients} duplicate &middot;{" "}
                            {validationResult.appreciation.invalidRecipients} invalid &middot;{" "}
                            <strong>{validationResult.appreciation.emailsToSend} to send</strong>
                          </p>
                        )}
                      </div>
                    )}

                    {/* Actions Footer */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs"
                          disabled={savingConfig}
                          onClick={() => handleSaveConfig(false)}
                        >
                          {savingConfig ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                          ) : (
                            <Save className="h-3.5 w-3.5 mr-1.5" />
                          )}
                          Save Configuration
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs"
                          disabled={validating}
                          onClick={handleValidateLinks}
                        >
                          {validating ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                          ) : (
                            <ShieldCheck className="h-3.5 w-3.5 mr-1.5" />
                          )}
                          Validate Links
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs"
                          disabled={bulkRetrying}
                          onClick={handleRetryAllFailed}
                        >
                          {bulkRetrying ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                          ) : (
                            <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                          )}
                          Retry Failed Emails
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs"
                          onClick={handleDownloadCsvReport}
                        >
                          <Download className="h-3.5 w-3.5 mr-1.5" />
                          Download Report
                        </Button>
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        className="h-8 text-xs"
                        disabled={validating || submittingJob || savingConfig}
                        onClick={handlePrepareGenerate}
                      >
                        {validating || submittingJob ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                        ) : (
                          <Play className="h-3.5 w-3.5 mr-1.5" />
                        )}
                        Generate and Send
                      </Button>
                    </div>
                  </div>
                )}

                {/* ══════════════════════════════════════════════════
                    TAB 2: PROGRESS & ANALYTICS
                ══════════════════════════════════════════════════ */}
                {activeTab === "progress" && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Live Background Job & Analytics
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        disabled={loadingStats}
                        onClick={fetchStats}
                      >
                        <RefreshCw
                          className={`h-3 w-3 mr-1.5 ${
                            loadingStats ? "animate-spin" : ""
                          }`}
                        />
                        Refresh
                      </Button>
                    </div>

                    {/* Active/Latest Job Progress Card */}
                    {activeJob ? (
                      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-sm font-semibold">
                              Processing Certificates ({activeJob.certificateType})
                            </p>
                            <p className="text-xs text-muted-foreground font-mono">
                              Job ID: {activeJob.jobId}
                            </p>
                          </div>
                          <Badge variant="outline" className="text-xs">
                            {activeJob.status}
                          </Badge>
                        </div>

                        {activeJob.status === "PAUSED_QUOTA" && (
                          <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                            <PauseCircle className="h-4 w-4 shrink-0 mt-0.5" />
                            <span>
                              Job paused due to Google email quota limits:{" "}
                              {activeJob.pauseReason ||
                                "Completed work is preserved and will automatically resume when sending quota resets."}
                            </span>
                          </div>
                        )}

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium tabular-nums">
                              {activeJob.processedCount} /{" "}
                              {activeJob.totalRecipients}
                            </span>
                            <span className="font-semibold tabular-nums">
                              {progressPct}% Completed
                            </span>
                          </div>
                          <div className="h-2.5 w-full rounded-full bg-muted overflow-hidden">
                            <div
                              className="h-full bg-primary transition-all duration-500"
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs pt-1">
                          <div className="rounded-lg border border-border p-2">
                            <span className="text-muted-foreground block text-[10px]">
                              Stored
                            </span>
                            <span className="font-semibold tabular-nums">
                              {activeJob.storedCount}
                            </span>
                          </div>
                          <div className="rounded-lg border border-border p-2">
                            <span className="text-muted-foreground block text-[10px]">
                              Sent
                            </span>
                            <span className="font-semibold text-emerald-600 tabular-nums">
                              {activeJob.sentCount}
                            </span>
                          </div>
                          <div className="rounded-lg border border-border p-2">
                            <span className="text-muted-foreground block text-[10px]">
                              Failed
                            </span>
                            <span className="font-semibold text-red-600 tabular-nums">
                              {activeJob.failedCount}
                            </span>
                          </div>
                          <div className="rounded-lg border border-border p-2">
                            <span className="text-muted-foreground block text-[10px]">
                              Duplicates
                            </span>
                            <span className="font-semibold tabular-nums">
                              {activeJob.duplicateCount}
                            </span>
                          </div>
                          <div className="rounded-lg border border-border p-2">
                            <span className="text-muted-foreground block text-[10px]">
                              Review
                            </span>
                            <span className="font-semibold text-amber-600 tabular-nums">
                              {activeJob.reviewCount}
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-border bg-muted/20 p-6 text-center text-xs text-muted-foreground">
                        No certificate jobs have been queued for this event yet.
                      </div>
                    )}

                    {/* Event Analytics Grid */}
                    {statsData && (
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                        {[
                          ["Total Recipients", statsData.analytics.totalRecipients],
                          ["Generated", statsData.analytics.totalGenerated],
                          ["Stored (Cloudinary)", statsData.analytics.totalStored],
                          ["Successfully Sent", statsData.analytics.sent],
                          ["Processing", statsData.analytics.processing],
                          ["Pending", statsData.analytics.pending],
                          ["Failed", statsData.analytics.failed],
                          ["Duplicates", statsData.analytics.duplicates],
                          ["Invalid", statsData.analytics.invalid],
                          ["Review Required", statsData.analytics.review],
                        ].map(([label, val]) => (
                          <div
                            key={String(label)}
                            className="rounded-xl border border-border bg-card p-3"
                          >
                            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                              {label}
                            </p>
                            <p className="text-lg font-bold tabular-nums mt-0.5">
                              {val}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* ══════════════════════════════════════════════════
                    TAB 3: CERTIFICATE HISTORY
                ══════════════════════════════════════════════════ */}
                {activeTab === "history" && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 flex-1">
                        <div className="relative flex-1 min-w-[180px] max-w-xs">
                          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                          <Input
                            value={historySearch}
                            onChange={(e) => {
                              setHistorySearch(e.target.value);
                              setHistoryPage(1);
                            }}
                            placeholder="Search name, email, ID..."
                            className="pl-8 h-8 text-xs"
                          />
                        </div>
                        <Select
                          value={historyTypeFilter}
                          onValueChange={(v) => {
                            setHistoryTypeFilter(v);
                            setHistoryPage(1);
                          }}
                        >
                          <SelectTrigger className="h-8 text-xs w-[140px]">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ALL">All Types</SelectItem>
                            <SelectItem value="PARTICIPATION">
                              Participation
                            </SelectItem>
                            <SelectItem value="APPRECIATION">
                              Appreciation
                            </SelectItem>
                          </SelectContent>
                        </Select>
                        <Select
                          value={historyStatusFilter}
                          onValueChange={(v) => {
                            setHistoryStatusFilter(v);
                            setHistoryPage(1);
                          }}
                        >
                          <SelectTrigger className="h-8 text-xs w-[135px]">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ALL">All Statuses</SelectItem>
                            <SelectItem value="SENT">SENT</SelectItem>
                            <SelectItem value="PENDING">PENDING</SelectItem>
                            <SelectItem value="PROCESSING">PROCESSING</SelectItem>
                            <SelectItem value="FAILED">FAILED</SelectItem>
                            <SelectItem value="REVIEW">REVIEW</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs"
                          onClick={() => {
                            fetchHistory({ includeAudit: true });
                            setAuditModalOpen(true);
                          }}
                        >
                          <History className="h-3.5 w-3.5 mr-1.5" />
                          Audit Trail
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs"
                          onClick={handleDownloadCsvReport}
                        >
                          <Download className="h-3.5 w-3.5 mr-1.5" />
                          CSV Report
                        </Button>
                      </div>
                    </div>

                    <div className="rounded-xl border border-border overflow-x-auto">
                      {historyLoading ? (
                        <div className="py-12 text-center text-xs text-muted-foreground">
                          <Loader2 className="h-4 w-4 animate-spin mx-auto mb-2" />
                          Loading certificate history...
                        </div>
                      ) : historyRecords.length === 0 ? (
                        <div className="py-12 text-center text-xs text-muted-foreground">
                          No certificate records match your filters.
                        </div>
                      ) : (
                        <Table>
                          <TableHeader>
                            <TableRow className="hover:bg-transparent">
                              <TableHead className="text-xs">Recipient</TableHead>
                              <TableHead className="text-xs">Email</TableHead>
                              <TableHead className="text-xs">Type</TableHead>
                              <TableHead className="text-xs">Position</TableHead>
                              <TableHead className="text-xs">Cert ID</TableHead>
                              <TableHead className="text-xs">Storage</TableHead>
                              <TableHead className="text-xs">Email</TableHead>
                              <TableHead className="text-xs">Generated</TableHead>
                              <TableHead className="text-xs">Sent</TableHead>
                              <TableHead className="text-xs text-right">
                                Actions
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {historyRecords.map((rec) => (
                              <TableRow key={rec.internalRecordId} className="text-xs">
                                <TableCell className="font-medium">
                                  {rec.recipientName}
                                </TableCell>
                                <TableCell className="text-muted-foreground">
                                  {rec.recipientEmail}
                                </TableCell>
                                <TableCell>
                                  <Badge variant="outline" className="text-[10px]">
                                    {rec.certificateType}
                                  </Badge>
                                </TableCell>
                                <TableCell>
                                  {rec.position ? (
                                    <span className="font-medium">
                                      {rec.position} ({rec.category})
                                    </span>
                                  ) : (
                                    "–"
                                  )}
                                </TableCell>
                                <TableCell className="font-mono">
                                  {rec.certificateId ? (
                                    <span className="px-1.5 py-0.5 rounded bg-muted border border-border">
                                      {rec.certificateId}
                                    </span>
                                  ) : (
                                    "–"
                                  )}
                                </TableCell>
                                <TableCell>
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${storageBadgeClass(
                                      rec.storageStatus,
                                    )}`}
                                  >
                                    {rec.storageStatus}
                                  </span>
                                </TableCell>
                                <TableCell>
                                  <div className="flex items-center gap-1">
                                    <span
                                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${emailBadgeClass(
                                        rec.emailStatus,
                                      )}`}
                                    >
                                      {rec.emailStatus}
                                    </span>
                                    {rec.verificationStatus === "REVOKED" && (
                                      <span className="px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-red-600 text-white">
                                        REVOKED
                                      </span>
                                    )}
                                  </div>
                                </TableCell>
                                <TableCell className="text-muted-foreground whitespace-nowrap">
                                  {formatTs(rec.generatedAt)}
                                </TableCell>
                                <TableCell className="text-muted-foreground whitespace-nowrap">
                                  {formatTs(rec.sentAt)}
                                </TableCell>
                                <TableCell className="text-right">
                                  <div className="flex items-center justify-end gap-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPreviewData({
                                          title: `${rec.recipientName} — Certificate`,
                                          recipientName: rec.recipientName,
                                          certificateType: rec.certificateType,
                                          eventName: rec.eventName,
                                          eventDate: rec.eventDate,
                                          position: rec.position,
                                          category: rec.category,
                                          certificateId: rec.certificateId,
                                          verificationUrl: rec.verificationUrl,
                                          approvedPreviewReference:
                                            rec.approvedPreviewReference,
                                          downloadRecordId:
                                            rec.storageStatus === "STORED"
                                              ? rec.internalRecordId
                                              : null,
                                        })
                                      }
                                      className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                                      title="Preview Certificate"
                                    >
                                      <Eye className="h-3.5 w-3.5" />
                                    </button>
                                    {rec.storageStatus === "STORED" && (
                                      <a
                                        href={`/api/certificates/${rec.internalRecordId}/download`}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-primary"
                                        title="Download Archived PDF"
                                      >
                                        <Download className="h-3.5 w-3.5" />
                                      </a>
                                    )}
                                    {rec.verificationUrl && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleCopyVerificationUrl(
                                            rec.verificationUrl!,
                                            rec.internalRecordId,
                                          )
                                        }
                                        className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                                        title="Copy Verification URL"
                                      >
                                        {copiedId === rec.internalRecordId ? (
                                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                                        ) : (
                                          <Copy className="h-3.5 w-3.5" />
                                        )}
                                      </button>
                                    )}
                                    {rec.emailStatus === "FAILED" && (
                                      <button
                                        type="button"
                                        disabled={retryingId === rec.internalRecordId}
                                        onClick={() =>
                                          handleRetryRecord(rec.internalRecordId)
                                        }
                                        className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-primary"
                                        title="Retry Failed Email"
                                      >
                                        {retryingId === rec.internalRecordId ? (
                                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        ) : (
                                          <Send className="h-3.5 w-3.5" />
                                        )}
                                      </button>
                                    )}
                                    {rec.errorMessage && (
                                      <button
                                        type="button"
                                        onClick={() => setErrorDetailTarget(rec)}
                                        className="p-1 rounded hover:bg-muted text-red-500"
                                        title="View Error"
                                      >
                                        <Info className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                    {rec.certificateType === "APPRECIATION" &&
                                      rec.certificateId &&
                                      rec.verificationStatus !== "REVOKED" && (
                                        <button
                                          type="button"
                                          onClick={() => setRevokeTarget(rec)}
                                          className="p-1 rounded hover:bg-red-500/10 text-muted-foreground hover:text-red-500"
                                          title="Revoke Appreciation Certificate"
                                        >
                                          <Ban className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                  </div>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      )}
                    </div>

                    {/* Pagination */}
                    {historyTotalPages > 1 && (
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>
                          Page {historyPage} of {historyTotalPages} (
                          {historyTotalItems} total)
                        </span>
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            className="h-7 w-7"
                            disabled={historyPage <= 1}
                            onClick={() => setHistoryPage((p) => p - 1)}
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            className="h-7 w-7"
                            disabled={historyPage >= historyTotalPages}
                            onClick={() => setHistoryPage((p) => p + 1)}
                          >
                            <ChevronRight className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* ══════════════════════════════════════════════════
                    TAB 4: FAILED / REVIEW
                ══════════════════════════════════════════════════ */}
                {activeTab === "failed" && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-muted-foreground">
                        Confirmed <strong>FAILED</strong> emails can be retried
                        using their archived PDF. Uncertain <strong>REVIEW</strong>{" "}
                        records are never auto-resent until manually reconciled.
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs"
                        disabled={
                          bulkRetrying ||
                          !failedAndReviewRecords.some(
                            (r) => r.emailStatus === "FAILED",
                          )
                        }
                        onClick={handleRetryAllFailed}
                      >
                        {bulkRetrying ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                        ) : (
                          <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                        )}
                        Retry All Confirmed Failures
                      </Button>
                    </div>

                    {failedAndReviewRecords.length === 0 ? (
                      <div className="rounded-xl border border-border bg-muted/20 p-10 text-center text-xs text-muted-foreground">
                        <CheckCircle2 className="h-6 w-6 text-emerald-500 mx-auto mb-2" />
                        No failed or review-pending certificate records for this event.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {failedAndReviewRecords.map((rec) => (
                          <div
                            key={rec.internalRecordId}
                            className="rounded-xl border border-border bg-card p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold">
                                  {rec.recipientName}
                                </span>
                                <span className="text-xs text-muted-foreground">
                                  {rec.recipientEmail}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${emailBadgeClass(
                                    rec.emailStatus,
                                  )}`}
                                >
                                  {rec.emailStatus}
                                </span>
                                <Badge variant="outline" className="text-[10px]">
                                  {rec.certificateType}
                                </Badge>
                              </div>
                              <p className="text-xs text-red-600 dark:text-red-400">
                                {rec.errorMessage ||
                                  "Delivery outcome requires inspection."}
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                Retries: {rec.retryCount} &middot; Storage:{" "}
                                {rec.storageStatus}
                                {rec.certificateId
                                  ? ` · Cert ID: ${rec.certificateId}`
                                  : ""}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {rec.emailStatus === "FAILED" ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-8 text-xs"
                                  disabled={retryingId === rec.internalRecordId}
                                  onClick={() =>
                                    handleRetryRecord(rec.internalRecordId)
                                  }
                                >
                                  {retryingId === rec.internalRecordId ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                                  ) : (
                                    <Send className="h-3.5 w-3.5 mr-1.5" />
                                  )}
                                  Retry Email
                                </Button>
                              ) : (
                                <>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-8 text-xs"
                                    disabled={retryingId === rec.internalRecordId}
                                    onClick={() =>
                                      handleRetryRecord(
                                        rec.internalRecordId,
                                        "MARK_SENT",
                                      )
                                    }
                                  >
                                    Mark as Sent
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    className="h-8 text-xs"
                                    disabled={retryingId === rec.internalRecordId}
                                    onClick={() =>
                                      handleRetryRecord(
                                        rec.internalRecordId,
                                        "ALLOW_RETRY",
                                      )
                                    }
                                  >
                                    Reconcile & Retry
                                  </Button>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Pre-Send Confirmation Modal ── */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Confirm Certificate Generation
            </DialogTitle>
            <DialogDescription>
              Review the validated summary before queuing background generation
              and email delivery.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-xl border border-border bg-muted/20 divide-y divide-border text-xs">
            {[
              ["Event Name", event.title],
              ["Certificate Type", generationMode],
              ["Total Recipients", String(confirmationSummary.totalRecipients)],
              ["Valid Recipients", String(confirmationSummary.validRecipients)],
              [
                "Previously Sent",
                String(confirmationSummary.previouslySent),
              ],
              ["Duplicate Recipients", String(confirmationSummary.duplicates)],
              ["Invalid Recipients", String(confirmationSummary.invalid)],
              [
                "Actual Emails to Send",
                String(confirmationSummary.emailsToSend),
              ],
            ].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between px-3.5 py-2">
                <span className="text-muted-foreground">{k}</span>
                <span className="font-semibold">{v}</span>
              </div>
            ))}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submittingJob}
              onClick={() => setConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={submittingJob}
              onClick={handleConfirmGenerateJob}
            >
              {submittingJob ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
              ) : (
                <Play className="h-3.5 w-3.5 mr-1.5" />
              )}
              {submittingJob ? "Queuing Job..." : "Start Background Job"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Certificate Preview Modal ── */}
      <Dialog
        open={Boolean(previewData)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setPreviewData(null);
        }}
      >
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          {previewData && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-base">
                  <Award className="h-4 w-4 text-primary" />
                  {previewData.title}
                </DialogTitle>
                <DialogDescription className="text-xs">
                  {previewData.eventName} &middot; {previewData.eventDate}
                </DialogDescription>
              </DialogHeader>

              {previewData.warning && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                  {previewData.warning}
                </div>
              )}

              {previewData.unresolvedPlaceholders &&
                previewData.unresolvedPlaceholders.length > 0 && (
                  <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-400">
                    Unresolved placeholders detected:{" "}
                    {previewData.unresolvedPlaceholders.join(", ")}
                  </div>
                )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-2 text-xs">
                  <p className="font-semibold uppercase tracking-wide text-muted-foreground text-[10px]">
                    Certificate Metadata
                  </p>
                  <p>
                    <strong>Recipient:</strong> {previewData.recipientName}
                  </p>
                  <p>
                    <strong>Type:</strong> {previewData.certificateType}
                  </p>
                  {previewData.position && (
                    <p>
                      <strong>Position:</strong> {previewData.position} (
                      {previewData.category})
                    </p>
                  )}
                  {previewData.certificateId && (
                    <p>
                      <strong>Certificate ID:</strong>{" "}
                      <code className="px-1.5 py-0.5 rounded bg-muted">
                        {previewData.certificateId}
                      </code>
                    </p>
                  )}
                  {previewData.verificationUrl && (
                    <div className="pt-1">
                      <a
                        href={previewData.verificationUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-primary hover:underline break-all"
                      >
                        <ExternalLink className="h-3 w-3 shrink-0" />
                        {previewData.verificationUrl}
                      </a>
                    </div>
                  )}
                </div>

                {previewData.qrDataUrl && (
                  <div className="rounded-xl border border-border bg-white p-3.5 flex flex-col items-center justify-center gap-2 text-zinc-900">
                    <Image
                      src={previewData.qrDataUrl}
                      alt="Verification QR"
                      width={128}
                      height={128}
                      unoptimized
                      className="w-32 h-32 object-contain"
                    />
                    <span className="text-[10px] font-mono text-zinc-600 flex items-center gap-1">
                      <QrCode className="h-3 w-3" /> Scans to /certificates/
                      {previewData.certificateId}
                    </span>
                  </div>
                )}
              </div>

              {previewData.approvedPreviewReference && (
                <div className="rounded-xl border border-border overflow-hidden bg-muted/20 p-2">
                  <Image
                    src={previewData.approvedPreviewReference}
                    alt="Certificate Preview"
                    width={1400}
                    height={990}
                    unoptimized
                    className="w-full h-auto rounded-lg"
                  />
                </div>
              )}

              {previewData.thumbnailDataUrl && (
                <div className="rounded-xl border border-border overflow-hidden bg-muted/20 p-2">
                  <Image
                    src={previewData.thumbnailDataUrl}
                    alt="Google Slides Preview"
                    width={1400}
                    height={990}
                    unoptimized
                    className="w-full h-auto rounded-lg"
                  />
                </div>
              )}

              {previewData.pdfBase64 && (
                <div className="flex justify-end">
                  <a
                    href={`data:application/pdf;base64,${previewData.pdfBase64}`}
                    download={`preview-${previewData.certificateType.toLowerCase()}.pdf`}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                  >
                    <Download className="h-3.5 w-3.5" /> Download Sample PDF
                  </a>
                </div>
              )}

              {previewData.downloadRecordId && (
                <DialogFooter>
                  <Button asChild size="sm">
                    <a
                      href={`/api/certificates/${previewData.downloadRecordId}/download`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Download className="h-3.5 w-3.5 mr-1.5" /> View / Download
                      Archived PDF
                    </a>
                  </Button>
                </DialogFooter>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* ── Revoke Appreciation Certificate Modal ── */}
      <Dialog
        open={Boolean(revokeTarget)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setRevokeTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-600">
              <Ban className="h-4 w-4" /> Revoke Appreciation Certificate
            </DialogTitle>
            <DialogDescription>
              Revoking marks{" "}
              <strong className="font-mono">
                {revokeTarget?.certificateId}
              </strong>{" "}
              as REVOKED on the public verification portal while keeping the
              official Cloudinary audit archive intact.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label className="text-xs">Reason for Revocation</Label>
            <Textarea
              rows={3}
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              placeholder="e.g. Disqualified / Incorrect position entry"
              className="text-xs"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={revoking}
              onClick={() => setRevokeTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={revoking}
              onClick={handleConfirmRevoke}
            >
              {revoking ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
              ) : (
                <Ban className="h-3.5 w-3.5 mr-1.5" />
              )}
              Confirm Revoke
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Error Details Modal ── */}
      <Dialog
        open={Boolean(errorDetailTarget)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setErrorDetailTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm">Error Details</DialogTitle>
            <DialogDescription className="text-xs">
              {errorDetailTarget?.recipientName} ({errorDetailTarget?.recipientEmail})
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-xs text-red-700 dark:text-red-400 break-words">
            {errorDetailTarget?.errorMessage || "No error message recorded."}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Audit Trail Modal ── */}
      <Dialog open={auditModalOpen} onOpenChange={setAuditModalOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <History className="h-4 w-4" /> Certificate Audit Trail
            </DialogTitle>
            <DialogDescription className="text-xs">
              Immutable configuration, generation, retry, and revocation history
              for {event.title}.
            </DialogDescription>
          </DialogHeader>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-muted-foreground py-8 text-center">
              No audit log entries recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border">
              {auditLogs.map((log) => (
                <div key={log.auditId} className="p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="outline" className="text-[10px]">
                      {log.action}
                    </Badge>
                    <span className="text-muted-foreground">
                      {formatTs(log.createdAt)}
                    </span>
                  </div>
                  <p className="text-muted-foreground">
                    Actor: <strong className="text-foreground">{log.actor}</strong>
                    {log.targetId ? ` · Target: ${log.targetId}` : ""}
                  </p>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
