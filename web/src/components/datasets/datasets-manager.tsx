"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Database,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  Pencil,
  RotateCw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";

import type { DatasetWithColumns } from "@/actions/datasets";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { EmptyStateView } from "@/components/ui/state-views";
import { cn } from "@/lib/utils";

type StatusFilter = "all" | "analyzed" | "profiled" | "issues";

function StatusBadge({ status }: { status: string }) {
  switch (status) {
    case "analyzed":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="size-3.5" />
          Ready
        </span>
      );
    case "profiled":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
          <Clock className="size-3.5" />
          Needs confirm
        </span>
      );
    case "failed":
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/10 px-2.5 py-0.5 text-xs font-medium text-rose-700 dark:text-rose-400">
          <AlertCircle className="size-3.5" />
          Failed
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
          <Clock className="size-3.5" />
          Stuck ({status})
        </span>
      );
  }
}

export function DatasetsManager({
  businessId,
  initialDatasets,
}: {
  businessId: string;
  initialDatasets: DatasetWithColumns[];
}) {
  const router = useRouter();
  const [datasets, setDatasets] = useState<DatasetWithColumns[]>(initialDatasets);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return datasets.filter((ds) => {
      if (statusFilter === "analyzed" && ds.status !== "analyzed") return false;
      if (statusFilter === "profiled" && ds.status !== "profiled") return false;
      if (
        statusFilter === "issues" &&
        (ds.status === "analyzed" || ds.status === "profiled")
      ) {
        return false;
      }
      if (!q) return true;
      return (
        ds.filename.toLowerCase().includes(q) ||
        (ds.detectedDomain ?? "").toLowerCase().includes(q)
      );
    });
  }, [datasets, search, statusFilter]);

  const startRename = (ds: DatasetWithColumns) => {
    setRenamingId(ds.id);
    setRenameValue(ds.filename);
    setActionError(null);
  };

  const saveRename = async (datasetId: string) => {
    const trimmed = renameValue.trim();
    if (!trimmed) return;
    setBusyId(datasetId);
    setActionError(null);
    try {
      const res = await fetch(`/api/datasets/${datasetId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: trimmed }),
      });
      const data = (await res.json()) as { filename?: string; error?: string };
      if (!res.ok) {
        setActionError(data.error ?? "Failed to rename dataset.");
      } else {
        setDatasets((prev) =>
          prev.map((d) =>
            d.id === datasetId ? { ...d, filename: data.filename ?? trimmed } : d,
          ),
        );
        setRenamingId(null);
        router.refresh();
      }
    } catch {
      setActionError("Network error while renaming dataset.");
    } finally {
      setBusyId(null);
    }
  };

  const handleRetry = async (ds: DatasetWithColumns) => {
    setBusyId(ds.id);
    setActionError(null);
    try {
      const res = await fetch(`/api/datasets/${ds.id}/retry`, { method: "POST" });
      const data = (await res.json()) as { status?: string; error?: string };
      if (!res.ok) {
        setActionError(data.error ?? "Retry failed.");
        setDatasets((prev) =>
          prev.map((d) =>
            d.id === ds.id
              ? { ...d, status: "failed", errorMessage: data.error ?? "Retry failed" }
              : d,
          ),
        );
      } else {
        const nextStatus = data.status ?? "profiled";
        setDatasets((prev) =>
          prev.map((d) =>
            d.id === ds.id ? { ...d, status: nextStatus, errorMessage: null } : d,
          ),
        );
        router.refresh();
        if (nextStatus === "profiled") {
          router.push(`/dashboard/${businessId}/datasets/${ds.id}/confirm`);
        }
      }
    } catch {
      setActionError("Network error while retrying dataset.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (datasetId: string) => {
    setBusyId(datasetId);
    setActionError(null);
    try {
      const res = await fetch(`/api/datasets/${datasetId}`, { method: "DELETE" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setActionError(data.error ?? "Failed to delete dataset.");
      } else {
        setDatasets((prev) => prev.filter((d) => d.id !== datasetId));
        setConfirmDeleteId(null);
        router.refresh();
      }
    } catch {
      setActionError("Network error while deleting dataset.");
    } finally {
      setBusyId(null);
    }
  };

  const openHrefFor = (ds: DatasetWithColumns) =>
    ds.status === "profiled"
      ? `/dashboard/${businessId}/datasets/${ds.id}/confirm`
      : `/dashboard/${businessId}?datasetId=${ds.id}`;

  if (datasets.length === 0) {
    return (
      <EmptyStateView
        icon={Database}
        title="No datasets uploaded yet"
        description="Upload a CSV or Excel file to build your first dashboard, chat with your data, and export reports."
        action={
          <Link href={`/dashboard/${businessId}/upload`}>
            <Button size="sm" className="gap-2">
              <Upload className="size-4" />
              Upload dataset
            </Button>
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Search + status filter bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or type..."
            className="pl-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "all", label: "All" },
              { id: "analyzed", label: "Ready" },
              { id: "profiled", label: "Needs confirm" },
              { id: "issues", label: "Failed / Stuck" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={cn(
                "rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                statusFilter === tab.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {actionError ? (
        <div className="flex items-center justify-between gap-2 rounded-[12px] border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Dismiss error"
          >
            <X className="size-4" />
          </button>
        </div>
      ) : null}

      {filtered.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            No datasets match your search or filter.
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Desktop table */}
          <Card className="hidden md:block">
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3">Detected type</th>
                      <th className="px-4 py-3 text-right">Rows</th>
                      <th className="px-4 py-3 text-right">Cols</th>
                      <th className="px-4 py-3">Uploaded</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filtered.map((ds) => {
                      const isBusy = busyId === ds.id;
                      const isRenaming = renamingId === ds.id;
                      const isConfirmingDelete = confirmDeleteId === ds.id;

                      return (
                        <tr key={ds.id} className="hover:bg-muted/20">
                          <td className="px-4 py-3">
                            {isRenaming ? (
                              <div className="flex items-center gap-1.5">
                                <Input
                                  value={renameValue}
                                  onChange={(e) => setRenameValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") saveRename(ds.id);
                                    if (e.key === "Escape") setRenamingId(null);
                                  }}
                                  className="h-8 max-w-[220px] text-xs"
                                  disabled={isBusy}
                                  autoFocus
                                />
                                <Button
                                  size="icon-sm"
                                  onClick={() => saveRename(ds.id)}
                                  disabled={isBusy}
                                  aria-label="Save name"
                                >
                                  <Check className="size-3.5" />
                                </Button>
                                <Button
                                  size="icon-sm"
                                  variant="ghost"
                                  onClick={() => setRenamingId(null)}
                                  disabled={isBusy}
                                  aria-label="Cancel rename"
                                >
                                  <X className="size-3.5" />
                                </Button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2.5">
                                <FileSpreadsheet className="size-4 shrink-0 text-muted-foreground" />
                                <div className="min-w-0">
                                  <p className="truncate font-medium text-foreground max-w-[240px]">
                                    {ds.filename}
                                  </p>
                                  {ds.errorMessage ? (
                                    <p className="truncate text-[11px] text-destructive max-w-[240px]">
                                      {ds.errorMessage}
                                    </p>
                                  ) : null}
                                </div>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs text-muted-foreground">
                            {ds.detectedDomain ?? "—"}
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums text-xs">
                            {ds.rowCount !== null ? ds.rowCount.toLocaleString("en-US") : "—"}
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums text-xs">
                            {ds.columns.length || "—"}
                          </td>
                          <td
                            className="px-4 py-3 text-xs text-muted-foreground tabular-nums"
                            suppressHydrationWarning
                          >
                            {new Date(ds.uploadedAt).toLocaleDateString("en-US", {
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                            })}
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge status={ds.status} />
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-1.5">
                              {ds.status === "analyzed" || ds.status === "profiled" ? (
                                <Link href={openHrefFor(ds)}>
                                  <Button variant="outline" size="xs" className="gap-1">
                                    <ExternalLink className="size-3" />
                                    {ds.status === "profiled" ? "Confirm" : "Open"}
                                  </Button>
                                </Link>
                              ) : null}

                              <Button
                                variant="ghost"
                                size="icon-xs"
                                onClick={() => startRename(ds)}
                                disabled={isBusy}
                                title="Rename"
                                aria-label={`Rename ${ds.filename}`}
                              >
                                <Pencil className="size-3.5" />
                              </Button>

                              <Button
                                variant="ghost"
                                size="icon-xs"
                                onClick={() => handleRetry(ds)}
                                disabled={isBusy}
                                title="Retry processing"
                                aria-label={`Retry ${ds.filename}`}
                              >
                                {isBusy ? (
                                  <Loader2 className="size-3.5 animate-spin" />
                                ) : (
                                  <RotateCw className="size-3.5" />
                                )}
                              </Button>

                              {isConfirmingDelete ? (
                                <div className="flex items-center gap-1">
                                  <Button
                                    variant="destructive"
                                    size="xs"
                                    onClick={() => handleDelete(ds.id)}
                                    disabled={isBusy}
                                  >
                                    Delete
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="xs"
                                    onClick={() => setConfirmDeleteId(null)}
                                    disabled={isBusy}
                                  >
                                    Cancel
                                  </Button>
                                </div>
                              ) : (
                                <Button
                                  variant="ghost"
                                  size="icon-xs"
                                  onClick={() => setConfirmDeleteId(ds.id)}
                                  disabled={isBusy}
                                  title="Delete"
                                  aria-label={`Delete ${ds.filename}`}
                                  className="text-muted-foreground hover:text-destructive"
                                >
                                  <Trash2 className="size-3.5" />
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          {/* Mobile card list (375px safe) */}
          <div className="space-y-3 md:hidden">
            {filtered.map((ds) => {
              const isBusy = busyId === ds.id;
              const isRenaming = renamingId === ds.id;
              const isConfirmingDelete = confirmDeleteId === ds.id;

              return (
                <Card key={ds.id}>
                  <CardContent className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        {isRenaming ? (
                          <div className="flex items-center gap-1.5">
                            <Input
                              value={renameValue}
                              onChange={(e) => setRenameValue(e.target.value)}
                              className="h-8 text-xs"
                              disabled={isBusy}
                            />
                            <Button
                              size="icon-sm"
                              onClick={() => saveRename(ds.id)}
                              disabled={isBusy}
                            >
                              <Check className="size-3.5" />
                            </Button>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              onClick={() => setRenamingId(null)}
                            >
                              <X className="size-3.5" />
                            </Button>
                          </div>
                        ) : (
                          <p className="truncate text-sm font-semibold text-foreground">
                            {ds.filename}
                          </p>
                        )}
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {ds.detectedDomain ?? "Unknown type"} ·{" "}
                          <span className="tabular-nums">
                            {ds.rowCount !== null ? `${ds.rowCount.toLocaleString("en-US")} rows` : "—"} · {ds.columns.length} cols
                          </span>
                        </p>
                      </div>
                      <StatusBadge status={ds.status} />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {ds.status === "analyzed" || ds.status === "profiled" ? (
                        <Link href={openHrefFor(ds)}>
                          <Button variant="outline" size="xs" className="gap-1">
                            <ExternalLink className="size-3" />
                            {ds.status === "profiled" ? "Confirm" : "Open"}
                          </Button>
                        </Link>
                      ) : null}
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => startRename(ds)}
                        disabled={isBusy}
                        className="gap-1"
                      >
                        <Pencil className="size-3" />
                        Rename
                      </Button>
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => handleRetry(ds)}
                        disabled={isBusy}
                        className="gap-1"
                      >
                        <RotateCw className="size-3" />
                        Retry
                      </Button>
                      {isConfirmingDelete ? (
                        <Button
                          variant="destructive"
                          size="xs"
                          onClick={() => handleDelete(ds.id)}
                          disabled={isBusy}
                        >
                          Confirm delete
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => setConfirmDeleteId(ds.id)}
                          disabled={isBusy}
                          className="text-destructive"
                        >
                          <Trash2 className="size-3" />
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
