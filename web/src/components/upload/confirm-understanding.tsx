"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Info,
  Loader2,
  Sparkles,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type {
  ColumnProfileV2,
  ColumnRole,
  ColumnUnit,
  DataProfileV2,
  DatasetUnderstanding,
} from "@/lib/types/understanding";

const UNIT_OPTIONS: { value: ColumnUnit; label: string }[] = [
  { value: "currency", label: "Currency ($)" },
  { value: "count", label: "Count / Number" },
  { value: "percent", label: "Percent (%)" },
  { value: "rating", label: "Rating / Score" },
  { value: "date", label: "Date / Year" },
  { value: "id", label: "ID / Key" },
  { value: "category", label: "Category" },
  { value: "text", label: "Text" },
];

const ROLE_OPTIONS: { value: ColumnRole; label: string }[] = [
  { value: "metric", label: "Metric (measure)" },
  { value: "dimension", label: "Dimension (group by)" },
  { value: "date", label: "Date / Time" },
  { value: "identifier", label: "Identifier" },
  { value: "text", label: "Text / Title" },
  { value: "ignore", label: "Ignore column" },
];

interface EditableColumn {
  column_name: string;
  role: ColumnRole;
  unit: ColumnUnit;
  display_label: string;
  description: string;
  missing_pct: number;
  sample_values: (string | number | boolean | null)[];
}

interface ConfirmUnderstandingProps {
  businessId: string;
  datasetId: string;
  filename: string;
  profile: DataProfileV2;
  understanding: DatasetUnderstanding;
  onBuildingStart?: () => void;
  onCancel?: () => void;
}

export function ConfirmUnderstanding({
  businessId,
  datasetId,
  filename,
  profile,
  understanding,
  onBuildingStart,
  onCancel,
}: ConfirmUnderstandingProps) {
  const router = useRouter();
  const [domainLabel, setDomainLabel] = useState(understanding.domain_label);
  const [entityName, setEntityName] = useState(understanding.entity_name);
  const [isBusinessPerformance, setIsBusinessPerformance] = useState(
    understanding.is_business_performance,
  );
  const [isBuilding, setIsBuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const meaningMap = new Map(
    (understanding.column_meanings ?? []).map((m) => [m.column_name, m]),
  );

  const [columns, setColumns] = useState<EditableColumn[]>(() =>
    profile.columns.map((col: ColumnProfileV2) => {
      const m = meaningMap.get(col.column_name);
      const unit = (m?.unit && m.unit !== "currency") || col.unit === "currency"
        ? (m?.unit ?? col.unit)
        : col.unit;
      return {
        column_name: col.column_name,
        role: m?.role ?? col.role,
        unit,
        display_label: m?.display_label ?? col.column_name.replace(/_/g, " "),
        description: m?.description ?? "",
        missing_pct: col.missing_pct,
        sample_values: col.sample_values ?? [],
      };
    }),
  );

  const updateColumn = (idx: number, patch: Partial<EditableColumn>) => {
    setColumns((prev) =>
      prev.map((col, i) => (i === idx ? { ...col, ...patch } : col)),
    );
  };

  const handleBuildDashboard = async () => {
    setError(null);
    setIsBuilding(true);
    onBuildingStart?.();

    try {
      const res = await fetch(`/api/datasets/${datasetId}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          overrides: {
            domain_label: domainLabel.trim() || understanding.domain_label,
            entity_name: entityName.trim() || understanding.entity_name,
            is_business_performance: isBusinessPerformance,
            columns: columns.map((c) => ({
              column_name: c.column_name,
              role: c.role,
              unit: c.unit,
              display_label: c.display_label.trim() || c.column_name,
            })),
          },
        }),
      });

      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Failed to build dashboard.");
        setIsBuilding(false);
        return;
      }

      router.push(`/dashboard/${businessId}?datasetId=${datasetId}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to build dashboard.");
      setIsBuilding(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Summary recognition banner */}
      <Card className="border-primary/30 bg-primary/[0.03]">
        <CardContent className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
              <Sparkles className="size-3.5" />
              {domainLabel}
            </div>
            <h2 className="text-lg font-semibold tracking-tight text-foreground">
              {understanding.summary_sentence}
            </h2>
            <p className="text-xs text-muted-foreground tabular-nums">
              {filename} · {profile.row_count.toLocaleString("en-US")} rows ·{" "}
              {profile.col_count} columns · Data quality{" "}
              {profile.quality_score.toFixed(0)}/100
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {onCancel ? (
              <Button variant="outline" size="sm" onClick={onCancel} disabled={isBuilding}>
                Upload another
              </Button>
            ) : null}
            <Button onClick={handleBuildDashboard} disabled={isBuilding} className="gap-2">
              {isBuilding ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Building dashboard...
                </>
              ) : (
                <>
                  Build Dashboard
                  <ArrowRight className="size-4" />
                </>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>

      {understanding.ai_unavailable ? (
        <div className="flex items-start gap-3 rounded-[12px] border border-amber-500/30 bg-amber-500/10 p-4 text-sm">
          <Info className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <p className="font-medium text-foreground">
              AI labeling is temporarily unavailable
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Showing deterministic column classifications from Python. You can adjust any column unit or role below before building your dashboard.
            </p>
          </div>
        </div>
      ) : null}

      {/* Dataset-level settings */}
      <Card>
        <CardHeader>
          <CardTitle>Confirm dataset meaning</CardTitle>
          <CardDescription>
            Verify how Businexa understands your file before computing metrics and charts.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="domain-label">Detected type</Label>
            <Input
              id="domain-label"
              value={domainLabel}
              onChange={(e) => setDomainLabel(e.target.value)}
              disabled={isBuilding}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="entity-name">Each row represents a</Label>
            <Input
              id="entity-name"
              value={entityName}
              onChange={(e) => setEntityName(e.target.value)}
              placeholder="e.g. title, employee, order"
              disabled={isBuilding}
            />
          </div>
          <div className="sm:col-span-2 flex items-start gap-3 rounded-lg border border-border bg-muted/40 p-3">
            <input
              id="biz-perf-toggle"
              type="checkbox"
              checked={isBusinessPerformance}
              onChange={(e) => setIsBusinessPerformance(e.target.checked)}
              disabled={isBuilding}
              className="mt-0.5 size-4 rounded border-border accent-primary"
            />
            <label htmlFor="biz-perf-toggle" className="text-xs leading-relaxed cursor-pointer">
              <span className="font-medium text-foreground block">
                This is business financial / sales performance data
              </span>
              <span className="text-muted-foreground">
                When checked (and a currency column is present), the dashboard includes a Business Health Score with its calculation breakdown. Leave unchecked for catalogs, HR directories, or non-financial tables.
              </span>
            </label>
          </div>
        </CardContent>
      </Card>

      {/* Column-by-column confirmation table */}
      <Card>
        <CardHeader>
          <CardTitle>Detected columns & units</CardTitle>
          <CardDescription>
            Check each column&apos;s unit and role. Only columns marked as Currency will show a currency symbol.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-border bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                  <th className="px-4 py-3">Column</th>
                  <th className="px-4 py-3">Sample values (masked)</th>
                  <th className="px-4 py-3">Display label</th>
                  <th className="px-4 py-3">Unit</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3 text-right">Missing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {columns.map((col, idx) => (
                  <tr key={col.column_name} className="hover:bg-muted/20">
                    <td className="px-4 py-3 align-top">
                      <p className="font-mono text-xs font-semibold text-foreground">
                        {col.column_name}
                      </p>
                      {col.description ? (
                        <p className="mt-0.5 max-w-[200px] text-[11px] text-muted-foreground">
                          {col.description}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div className="flex max-w-[220px] flex-wrap gap-1">
                        {col.sample_values.slice(0, 3).map((val, sIdx) => (
                          <span
                            key={sIdx}
                            className="max-w-[140px] truncate rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground"
                            title={String(val ?? "")}
                          >
                            {val === null ? "null" : String(val)}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <Input
                        value={col.display_label}
                        onChange={(e) =>
                          updateColumn(idx, { display_label: e.target.value })
                        }
                        disabled={isBuilding}
                        className="h-8 min-w-[130px] text-xs"
                      />
                    </td>
                    <td className="px-4 py-3 align-top">
                      <Select
                        value={col.unit}
                        onValueChange={(v) =>
                          updateColumn(idx, { unit: v as ColumnUnit })
                        }
                        disabled={isBuilding}
                      >
                        <SelectTrigger className="h-8 w-[145px] text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {UNIT_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <Select
                        value={col.role}
                        onValueChange={(v) =>
                          updateColumn(idx, { role: v as ColumnRole })
                        }
                        disabled={isBuilding}
                      >
                        <SelectTrigger className="h-8 w-[160px] text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {ROLE_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </td>
                    <td className="px-4 py-3 text-right align-top text-xs tabular-nums text-muted-foreground">
                      {col.missing_pct.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {error ? (
        <div className="flex items-center gap-2 rounded-[12px] border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          <AlertCircle className="size-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-3">
        <Button
          size="lg"
          onClick={handleBuildDashboard}
          disabled={isBuilding}
          className="gap-2"
        >
          {isBuilding ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              Building dashboard...
            </>
          ) : (
            <>
              <CheckCircle2 className="size-4" />
              Confirm & Build Dashboard
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
