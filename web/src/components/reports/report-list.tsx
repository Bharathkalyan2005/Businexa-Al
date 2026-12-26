"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Calendar,
  Download,
  Eye,
  FileText,
  Loader2,
  Trash2,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyStateView } from "@/components/ui/state-views";
import type { DashboardSpecV2 } from "@/lib/types/understanding";

interface ReportItem {
  id: string;
  title?: string | null;
  generatedAt: Date | string;
  dataset?: {
    id?: string;
    filename: string;
    detectedDomain?: string | null;
  } | null;
}

interface ReportPreviewPayload {
  id: string;
  title: string;
  generatedAt: string;
  filename: string;
  pdfUrl: string;
  downloadUrl: string;
  specV2: DashboardSpecV2 | null;
  insights: { id: string; text: string; category: string }[];
}

function formatKpiVal(
  val: number | null | undefined,
  unit: string,
  currencySymbol?: string | null,
) {
  if (val === null || val === undefined) return "—";
  if (unit === "currency") {
    const sym = currencySymbol || "$";
    return `${sym}${val.toLocaleString("en-US", {
      minimumFractionDigits: Number.isInteger(val) ? 0 : 2,
      maximumFractionDigits: 2,
    })}`;
  }
  if (unit === "percent") return `${val.toFixed(1)}%`;
  if (Number.isInteger(val)) return val.toLocaleString("en-US");
  return val.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function ReportList({ reports: initialReports }: { reports: ReportItem[] }) {
  const router = useRouter();
  const [reports, setReports] = useState<ReportItem[]>(initialReports);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [preview, setPreview] = useState<ReportPreviewPayload | null>(null);
  const [previewLoadingId, setPreviewLoadingId] = useState<string | null>(null);
  const [previewTab, setPreviewTab] = useState<"summary" | "pdf">("summary");
  const [error, setError] = useState<string | null>(null);

  const openPreview = async (reportId: string) => {
    setPreviewLoadingId(reportId);
    setError(null);
    try {
      const res = await fetch(`/api/reports/${reportId}`);
      const data = (await res.json()) as ReportPreviewPayload & { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Failed to load report preview.");
      } else {
        setPreview(data);
        setPreviewTab(data.specV2 ? "summary" : "pdf");
      }
    } catch {
      setError("Network error while loading report preview.");
    } finally {
      setPreviewLoadingId(null);
    }
  };

  const handleDelete = async (reportId: string) => {
    setDeletingId(reportId);
    setError(null);
    try {
      const res = await fetch(`/api/reports/${reportId}`, { method: "DELETE" });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? "Failed to delete report.");
      } else {
        setReports((prev) => prev.filter((r) => r.id !== reportId));
        if (preview?.id === reportId) setPreview(null);
        setConfirmDeleteId(null);
        router.refresh();
      }
    } catch {
      setError("Network error while deleting report.");
    } finally {
      setDeletingId(null);
    }
  };

  if (!reports || reports.length === 0) {
    return (
      <EmptyStateView
        icon={FileText}
        title="No reports generated yet"
        description="Select an analyzed dataset above and click Generate Report to build a PDF report matching your dashboard."
      />
    );
  }

  return (
    <div className="space-y-4">
      {error ? (
        <div className="rounded-[12px] border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive">
          {error}
        </div>
      ) : null}

      <div className="space-y-3">
        {reports.map((report) => {
          const displayTitle =
            report.title ||
            (report.dataset?.filename
              ? `${report.dataset.filename.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " ")} Report`
              : "Dataset Report");

          const isConfirming = confirmDeleteId === report.id;
          const isDeleting = deletingId === report.id;
          const isLoadingPreview = previewLoadingId === report.id;

          return (
            <Card key={report.id} className="transition-colors hover:bg-card/90">
              <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <div className="rounded-lg bg-primary/10 p-2 text-primary">
                    <FileText className="size-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-foreground">
                        {displayTitle}
                      </p>
                      {report.dataset?.detectedDomain ? (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                          {report.dataset.detectedDomain}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1 tabular-nums" suppressHydrationWarning>
                        <Calendar className="size-3" />
                        {new Date(report.generatedAt).toLocaleDateString("en-US", {
                          year: "numeric",
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                      {report.dataset ? (
                        <span>· Source: {report.dataset.filename}</span>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openPreview(report.id)}
                    disabled={isLoadingPreview}
                    className="gap-1.5"
                  >
                    {isLoadingPreview ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Eye className="size-3.5" />
                    )}
                    Preview
                  </Button>

                  <a href={`/api/reports/${report.id}/pdf?download=1`}>
                    <Button variant="outline" size="sm" className="gap-1.5">
                      <Download className="size-3.5" />
                      Download
                    </Button>
                  </a>

                  {isConfirming ? (
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        onClick={() => handleDelete(report.id)}
                        disabled={isDeleting}
                      >
                        {isDeleting ? "Deleting..." : "Delete"}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirmDeleteId(null)}
                        disabled={isDeleting}
                      >
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => setConfirmDeleteId(report.id)}
                      title="Delete report"
                      aria-label={`Delete ${displayTitle}`}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* On-screen Report Preview Modal */}
      {preview ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-[12px] border border-border bg-card shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-border px-6 py-4">
              <div className="min-w-0">
                <h3 className="truncate text-base font-semibold text-foreground">
                  {preview.title}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Source: {preview.filename}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a href={preview.downloadUrl}>
                  <Button size="sm" variant="outline" className="gap-1.5 text-xs">
                    <Download className="size-3.5" />
                    Download PDF
                  </Button>
                </a>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  onClick={() => setPreview(null)}
                  aria-label="Close preview"
                >
                  <X className="size-4" />
                </Button>
              </div>
            </div>

            <div className="flex items-center gap-2 border-b border-border bg-muted/30 px-6 py-2">
              {preview.specV2 ? (
                <button
                  type="button"
                  onClick={() => setPreviewTab("summary")}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    previewTab === "summary"
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Verified Summary
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setPreviewTab("pdf")}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                  previewTab === "pdf"
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                PDF Preview
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              {previewTab === "summary" && preview.specV2 ? (
                <div className="space-y-6">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                      {preview.specV2.domain_label}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {preview.specV2.summary_sentence}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {preview.specV2.kpi_cards.map((k) => (
                      <div
                        key={k.id}
                        className="rounded-lg border border-border bg-muted/20 p-4"
                      >
                        <p className="text-xs font-medium text-muted-foreground">
                          {k.label}
                        </p>
                        <p className="mt-1 text-xl font-bold tabular-nums text-foreground">
                          {formatKpiVal(k.value, k.unit, k.currency_symbol)}
                        </p>
                        {k.comparison_label && k.delta_pct !== null ? (
                          <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                            {k.delta_pct >= 0 ? "+" : ""}
                            {k.delta_pct.toFixed(1)}% · {k.comparison_label}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>

                  {preview.insights.length > 0 ? (
                    <div className="space-y-2">
                      <h4 className="text-sm font-semibold text-foreground">
                        Observed Insights
                      </h4>
                      <ul className="space-y-1.5 text-sm text-muted-foreground">
                        {preview.insights.map((ins) => (
                          <li key={ins.id} className="rounded-lg border border-border p-3 text-foreground">
                            {ins.text}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {preview.specV2.health_score ? (
                    <div className="rounded-lg border border-border bg-muted/20 p-4">
                      <p className="text-sm font-semibold text-foreground">
                        Business Health Score: {preview.specV2.health_score.score}/100 (
                        {preview.specV2.health_score.label})
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {preview.specV2.health_score.how_calculated}
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : (
                <iframe
                  src={preview.pdfUrl}
                  title={preview.title}
                  className="h-[65vh] w-full rounded-lg border border-border"
                />
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
