"use client";

import React, { useEffect, useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Mail, Save, CheckCircle2, AlertCircle, Loader2, Activity } from "lucide-react";

export function MailSettingsCard() {
  const [url, setUrl] = useState("");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [updatedBy, setUpdatedBy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    fetch("/api/admin/settings/mail")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load settings");
        setUrl(data.appsScriptUrl || "");
        setUpdatedAt(data.updatedAt || null);
        setUpdatedBy(data.updatedBy || null);
      })
      .catch((err) => {
        setFeedback({
          type: "error",
          message: err instanceof Error ? err.message : "Failed to load mail settings",
        });
      })
      .finally(() => setLoading(false));
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/settings/mail", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appsScriptUrl: url }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", message: data.error || "Save failed" });
        return;
      }
      setUrl(data.appsScriptUrl);
      setUpdatedBy(data.updatedBy || null);
      setUpdatedAt(new Date().toISOString());
      setFeedback({
        type: "success",
        message: "Apps Script URL saved. Client mail endpoint will pick it up automatically.",
      });
    } catch {
      setFeedback({ type: "error", message: "Network error while saving." });
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/settings/mail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appsScriptUrl: url }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({
          type: "error",
          message: data.error || "Health check failed",
        });
        return;
      }
      setFeedback({
        type: "success",
        message: `Apps Script reachable: ${JSON.stringify(data.response)}`,
      });
    } catch {
      setFeedback({ type: "error", message: "Failed to test Apps Script URL." });
    } finally {
      setTesting(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Mail className="h-5 w-5 text-primary" />
          <CardTitle>Registration Mailer (Google Apps Script)</CardTitle>
        </div>
        <CardDescription>
          Configure the Google Apps Script Web App URL used by the client portal to send event registration confirmation emails and log to Google Sheets.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading mail configuration...
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label className="text-xs font-medium text-muted-foreground">
                Apps Script Deployment URL (HTTPS) *
              </label>
              <Input
                type="url"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="mt-1 font-mono text-xs"
              />
              {updatedAt && (
                <p className="text-[11px] text-muted-foreground mt-1">
                  Last updated {new Date(updatedAt).toLocaleString()}
                  {updatedBy ? ` by ${updatedBy}` : ""}
                </p>
              )}
            </div>

            {feedback && (
              <div
                className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs ${
                  feedback.type === "success"
                    ? "border-green-500/40 bg-green-500/10 text-green-700 dark:text-green-400"
                    : "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-400"
                }`}
              >
                {feedback.type === "success" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                )}
                <span>{feedback.message}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={saving || !url.trim()}>
                {saving ? (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <Save className="h-4 w-4 mr-2" />
                )}
                Save Mail URL
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleTest}
                disabled={testing || !url.trim()}
              >
                {testing ? (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <Activity className="h-4 w-4 mr-2" />
                )}
                Test Connection
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
