"use client";

import { useState } from "react";
import {
  Download,
  Filter,
  LayoutGrid,
  Loader2,
  MessageSquare,
  RotateCcw,
  Table2,
} from "lucide-react";

import { ChatPanel } from "@/components/chat/chat-panel";
import type { MessageItem } from "@/components/chat/message-list";
import {
  AdaptiveDashboardV2,
  HealthScoreCardV2,
} from "@/components/dashboard/adaptive-dashboard-v2";
import { DataTableView } from "@/components/dashboard/data-table-view";
import {
  DatasetSwitcher,
  type SwitcherDatasetItem,
} from "@/components/dashboard/dataset-switcher";
import { InsightsCards } from "@/components/dashboard/insights-cards";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmptyStateView } from "@/components/ui/state-views";
import type { DashboardSpecV2 } from "@/lib/types/understanding";
import { cn } from "@/lib/utils";

interface InsightRow {
  id?: string;
  insightText: string;
  category: string;
}

export function DashboardWorkspace({
  businessId,
  datasetId,
  datasets,
  initialSpec,
  initialInsights,
  initialChatHistory,
}: {
  businessId: string;
  datasetId: string;
  datasets: SwitcherDatasetItem[];
  initialSpec: DashboardSpecV2;
  initialInsights: InsightRow[];
  initialChatHistory: MessageItem[];
}) {
  const [spec, setSpec] = useState<DashboardSpecV2>(initialSpec);
  const [insights, setInsights] = useState<InsightRow[]>(initialInsights);
  const [activeTab, setActiveTab] = useState<"overview" | "data">("overview");
  const [chatOpen, setChatOpen] = useState(true);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [catFilters, setCatFilters] = useState<Record<string, string>>({});
  const [isFiltering, setIsFiltering] = useState(false);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [emptyFiltered, setEmptyFiltered] = useState(false);

  const hasFilterControls =
    Boolean(initialSpec.filters?.date_column) ||
    (initialSpec.filters?.categories?.length ?? 0) > 0;

  const hasActiveFilters =
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    Object.values(catFilters).some((v) => v && v !== "__all__");

  const applyFilters = async (
    nextDateFrom: string,
    nextDateTo: string,
    nextCats: Record<string, string>,
  ) => {
    setIsFiltering(true);
    setFilterError(null);
    try {
      const res = await fetch(`/api/datasets/${datasetId}/filter`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dateFrom: nextDateFrom || null,
          dateTo: nextDateTo || null,
          categoryFilters: nextCats,
        }),
      });
      const data = (await res.json()) as {
        dashboard_spec_v2?: DashboardSpecV2;
        insights?: { text: string; category: string }[];
        empty_filtered?: boolean;
        error?: string;
      };
      if (!res.ok || !data.dashboard_spec_v2) {
        setFilterError(data.error ?? "Failed to apply filters.");
      } else {
        setSpec(data.dashboard_spec_v2);
        setEmptyFiltered(Boolean(data.empty_filtered));
        setInsights(
          (data.insights ?? []).map((item, idx) => ({
            id: `filtered-${idx}`,
            insightText: item.text,
            category: item.category,
          })),
        );
      }
    } catch {
      setFilterError("Network error while filtering data.");
    } finally {
      setIsFiltering(false);
    }
  };

  const resetFilters = () => {
    setDateFrom("");
    setDateTo("");
    setCatFilters({});
    setFilterError(null);
    setEmptyFiltered(false);
    setSpec(initialSpec);
    setInsights(initialInsights);
  };

  const handleExportCsv = () => {
    const cols = spec.columns.filter((c) => c.role !== "ignore");
    const header = cols.map((c) => `"${c.column_name.replace(/"/g, '""')}"`).join(",");
    const lines = spec.preview_rows.map((row) =>
      cols
        .map((c) => {
          const val = row[c.column_name];
          const str = val === null || val === undefined ? "" : String(val);
          return `"${str.replace(/"/g, '""')}"`;
        })
        .join(","),
    );
    const csv = [header, ...lines].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const safeName = spec.title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    a.download = `${safeName || "dataset"}-export.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      {/* Main analytics column */}
      <div className="min-w-0 flex-1 space-y-6">
        {/* Toolbar: Dataset switcher, Tabs, Export, Ask AI */}
        <div className="flex flex-col gap-3 rounded-[12px] border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <DatasetSwitcher
              businessId={businessId}
              activeDatasetId={datasetId}
              datasets={datasets}
            />

            <div className="inline-flex rounded-lg border border-border bg-muted/50 p-0.5">
              <button
                type="button"
                onClick={() => setActiveTab("overview")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                  activeTab === "overview"
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <LayoutGrid className="size-3.5" />
                Overview
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("data")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                  activeTab === "data"
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Table2 className="size-3.5" />
                View data
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              disabled={spec.preview_rows.length === 0}
              className="gap-1.5 text-xs"
            >
              <Download className="size-3.5" />
              Export CSV
            </Button>
            <Button
              type="button"
              variant={chatOpen ? "default" : "outline"}
              size="sm"
              onClick={() => setChatOpen((v) => !v)}
              className="gap-1.5 text-xs"
            >
              <MessageSquare className="size-3.5" />
              Ask AI
            </Button>
          </div>
        </div>

        {/* Filters bar */}
        {hasFilterControls ? (
          <Card>
            <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-end lg:justify-between">
              <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {initialSpec.filters.date_column ? (
                  <>
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-muted-foreground">
                        From ({initialSpec.filters.date_column})
                      </label>
                      <Input
                        type="date"
                        value={dateFrom}
                        min={initialSpec.filters.date_min ?? undefined}
                        max={initialSpec.filters.date_max ?? undefined}
                        onChange={(e) => setDateFrom(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-muted-foreground">
                        To ({initialSpec.filters.date_column})
                      </label>
                      <Input
                        type="date"
                        value={dateTo}
                        min={initialSpec.filters.date_min ?? undefined}
                        max={initialSpec.filters.date_max ?? undefined}
                        onChange={(e) => setDateTo(e.target.value)}
                        className="h-8 text-xs"
                      />
                    </div>
                  </>
                ) : null}

                {initialSpec.filters.categories.map((cat) => (
                  <div key={cat.column} className="space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">
                      {cat.label}
                    </label>
                    <Select
                      value={catFilters[cat.column] ?? "__all__"}
                      onValueChange={(val) => {
                        const next = { ...catFilters, [cat.column]: val ?? "__all__" };
                        setCatFilters(next);
                        applyFilters(dateFrom, dateTo, next);
                      }}
                    >
                      <SelectTrigger className="h-8 w-full text-xs">
                        <SelectValue placeholder="All" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__all__" className="text-xs">
                          All {cat.label}
                        </SelectItem>
                        {cat.values.map((v) => (
                          <SelectItem key={v} value={v} className="text-xs">
                            {v}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => applyFilters(dateFrom, dateTo, catFilters)}
                  disabled={isFiltering}
                  className="gap-1.5 text-xs"
                >
                  {isFiltering ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Filter className="size-3.5" />
                  )}
                  Apply
                </Button>
                {hasActiveFilters ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={resetFilters}
                    disabled={isFiltering}
                    className="gap-1 text-xs"
                  >
                    <RotateCcw className="size-3.5" />
                    Reset
                  </Button>
                ) : null}
              </div>
            </CardContent>
          </Card>
        ) : null}

        {filterError ? (
          <div className="rounded-[12px] border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive">
            {filterError}
          </div>
        ) : null}

        {emptyFiltered ? (
          <EmptyStateView
            icon={Filter}
            title="No rows match your current filters"
            description="Try widening your date range or clearing a category filter."
            action={
              <Button variant="outline" size="sm" onClick={resetFilters} className="gap-2">
                <RotateCcw className="size-3.5" />
                Clear filters
              </Button>
            }
          />
        ) : activeTab === "data" ? (
          <DataTableView
            columns={spec.columns}
            rows={spec.preview_rows}
            totalRows={spec.row_count}
          />
        ) : (
          <>
            <AdaptiveDashboardV2 spec={spec} />

            <div
              className={
                spec.health_score
                  ? "grid grid-cols-1 gap-6 lg:grid-cols-3"
                  : "grid grid-cols-1 gap-6"
              }
            >
              <div className={spec.health_score ? "lg:col-span-2" : ""}>
                <InsightsCards insights={insights} />
              </div>
              {spec.health_score ? <HealthScoreCardV2 health={spec.health_score} /> : null}
            </div>
          </>
        )}
      </div>

      {/* Side panel chat (docked on desktop, slide-over on mobile) */}
      {chatOpen ? (
        <aside className="w-full shrink-0 lg:sticky lg:top-24 lg:h-[calc(100vh-8rem)] lg:w-[360px]">
          <ChatPanel
            key={datasetId}
            businessId={businessId}
            datasetId={datasetId}
            datasetTitle={spec.title}
            initialMessages={initialChatHistory}
            suggestedQuestions={spec.suggested_questions}
            onClose={() => setChatOpen(false)}
            isSidePanel
          />
        </aside>
      ) : null}
    </div>
  );
}
