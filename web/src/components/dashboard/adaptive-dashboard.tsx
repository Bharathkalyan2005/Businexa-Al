"use client";

import {
  AreaChart, Area, BarChart, Bar, LineChart, Line,
  PieChart, Pie, Cell, Tooltip, XAxis, YAxis,
  CartesianGrid, ResponsiveContainer, Legend,
} from "recharts";
import { MetricIcon } from "@/components/ui/metric-icon";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CHART_PALETTE } from "@/lib/design-tokens";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface KpiCardSpec {
  label: string;
  value_key: string;
  value: number | null | undefined;
  format: "currency" | "percent" | "number" | "integer";
  icon: string;
}

export interface ChartSpec {
  title: string;
  chart_type: "area" | "bar" | "line" | "donut" | "horizontal_bar" | "scatter";
  data_key: string;
  x_key: string;
  y_key: string;
  data: Record<string, unknown>[];
  description?: string;
}

export interface DashboardSpec {
  domain: string;
  title: string;
  accent_color: string;
  kpi_cards: KpiCardSpec[];
  charts: ChartSpec[];
}

function formatValue(value: number | null | undefined, format: string): string {
  if (value === null || value === undefined) return "—";
  switch (format) {
    case "currency":
      return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    case "percent":
      return `${value.toFixed(1)}%`;
    case "integer":
      return value.toLocaleString("en-US");
    default:
      return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
}

function KpiCard({ card, accent }: { card: KpiCardSpec; accent: string }) {
  const hasValue = card.value !== null && card.value !== undefined;

  return (
    <Card className="relative overflow-hidden transition-shadow hover:shadow-md">
      <div
        className="absolute inset-x-0 top-0 h-0.5"
        style={{ background: accent }}
      />
      <CardContent className="p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {card.label}
          </span>
          <div
            className="shrink-0 rounded-lg p-2"
            style={{ backgroundColor: `${accent}18`, color: accent }}
          >
            <MetricIcon
              iconKey={card.icon}
              label={card.label}
              unit={card.format}
              className="size-4"
            />
          </div>
        </div>
        <div className="mt-3">
          <p
            suppressHydrationWarning
            className={`text-2xl font-bold tracking-tight tabular-nums ${hasValue ? "" : "text-muted-foreground"}`}
          >
            {formatValue(card.value as number | null, card.format)}
          </p>
        </div>
        <div className="mt-2 h-4" />
      </CardContent>
    </Card>
  );
}

// ─── Chart renderers ──────────────────────────────────────────────────────────

const CHART_COLORS = CHART_PALETTE;

function resolveDataKeys(
  firstItem: Record<string, unknown> | undefined,
  desiredX: string,
  desiredY: string,
): { xKey: string; yKey: string } {
  if (!firstItem) return { xKey: desiredX, yKey: desiredY };

  let xKey = desiredX;
  if (!(desiredX in firstItem)) {
    const xCandidates = ["product", "product_name", "item", "name", "category", "label", "date", "month", "cohort", "title", "type", "format"];
    const found = xCandidates.find((c) => c in firstItem);
    if (found) xKey = found;
    else {
      const stringKey = Object.keys(firstItem).find((k) => typeof firstItem[k] === "string");
      if (stringKey) xKey = stringKey;
    }
  }

  let yKey = desiredY;
  if (!(desiredY in firstItem)) {
    const yCandidates = ["revenue", "value", "profit", "count", "amount", "total", "votes", "pct_of_total"];
    const found = yCandidates.find((c) => c in firstItem);
    if (found) yKey = found;
    else {
      const numKey = Object.keys(firstItem).find((k) => typeof firstItem[k] === "number");
      if (numKey) yKey = numKey;
    }
  }

  return { xKey, yKey };
}

function AdaptiveChart({ chart, accent }: { chart: ChartSpec; accent: string }) {
  const data = chart.data ?? [];
  const color = accent || CHART_COLORS[0];
  const firstItem = data[0] as Record<string, unknown> | undefined;
  const { xKey, yKey } = resolveDataKeys(firstItem, chart.x_key, chart.y_key);

  const empty = (
    <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
      No data available for this chart.
    </div>
  );

  let chartEl: React.ReactNode;

  if (chart.chart_type === "area") {
    chartEl = data.length < 2 ? empty : (
      <ResponsiveContainer width="100%" height={256}>
        <AreaChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
          <defs>
            <linearGradient id={`grad-${chart.data_key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={color} stopOpacity={0.3} />
              <stop offset="95%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey={xKey} stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
          <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false}
            tickFormatter={(v) => v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v} />
          <Tooltip
            content={({ active, payload }) => active && payload?.length ? (
              <div className="rounded-lg border border-border bg-background p-2.5 shadow-md text-sm">
                <p className="text-xs text-muted-foreground">{String(payload[0].payload[xKey])}</p>
                <p className="font-semibold">{Number(payload[0].value).toLocaleString("en-US")}</p>
              </div>
            ) : null}
          />
          <Area type="monotone" dataKey={yKey} stroke={color} strokeWidth={2} fillOpacity={1} fill={`url(#grad-${chart.data_key})`} />
        </AreaChart>
      </ResponsiveContainer>
    );

  } else if (chart.chart_type === "line") {
    chartEl = data.length < 2 ? empty : (
      <ResponsiveContainer width="100%" height={256}>
        <LineChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey={xKey} stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
          <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false}
            tickFormatter={(v) => v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v} />
          <Tooltip
            content={({ active, payload }) => active && payload?.length ? (
              <div className="rounded-lg border border-border bg-background p-2.5 shadow-md text-sm">
                <p className="text-xs text-muted-foreground">{String(payload[0].payload[xKey])}</p>
                <p className="font-semibold">{Number(payload[0].value).toLocaleString("en-US")}</p>
              </div>
            ) : null}
          />
          <Line type="monotone" dataKey={yKey} stroke={color} strokeWidth={2} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    );

  } else if (chart.chart_type === "bar") {
    chartEl = data.length === 0 ? empty : (
      <ResponsiveContainer width="100%" height={256}>
        <BarChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey={xKey} stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
          <YAxis stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false}
            tickFormatter={(v) => v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v} />
          <Tooltip
            content={({ active, payload }) => active && payload?.length ? (
              <div className="rounded-lg border border-border bg-background p-2.5 shadow-md text-sm">
                <p className="text-xs text-muted-foreground">{String(payload[0].payload[xKey])}</p>
                <p className="font-semibold">{Number(payload[0].value).toLocaleString("en-US")}</p>
              </div>
            ) : null}
          />
          <Bar dataKey={yKey} fill={color} radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    );

  } else if (chart.chart_type === "donut") {
    chartEl = data.length === 0 ? empty : (
      <ResponsiveContainer width="100%" height={256}>
        <PieChart>
          <Pie
            data={data}
            dataKey={yKey}
            nameKey={xKey}
            innerRadius="52%"
            outerRadius="75%"
            paddingAngle={3}
          >
            {data.map((_, i) => (
              <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
            ))}
          </Pie>
          <Tooltip
            content={({ active, payload }) => active && payload?.length ? (
              <div className="rounded-lg border border-border bg-background p-2.5 shadow-md text-sm">
                <p className="text-xs text-muted-foreground">{String(payload[0].name)}</p>
                <p className="font-semibold">{Number(payload[0].value).toLocaleString("en-US")}</p>
              </div>
            ) : null}
          />
          <Legend formatter={(v) => <span className="text-xs text-muted-foreground">{v}</span>} />
        </PieChart>
      </ResponsiveContainer>
    );

  } else if (chart.chart_type === "horizontal_bar") {
    chartEl = data.length === 0 ? empty : (
      <ResponsiveContainer width="100%" height={256}>
        <BarChart layout="vertical" data={data} margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="hsl(var(--border))" />
          <XAxis type="number" stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false}
            tickFormatter={(v) => v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v} />
          <YAxis type="category" dataKey={yKey} stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} width={90} />
          <Tooltip
            content={({ active, payload }) => active && payload?.length ? (
              <div className="rounded-lg border border-border bg-background p-2.5 shadow-md text-sm">
                <p className="text-xs text-muted-foreground">{String(payload[0].payload[yKey])}</p>
                <p className="font-semibold">{Number(payload[0].value).toLocaleString("en-US")}</p>
              </div>
            ) : null}
          />
          <Bar dataKey={xKey} fill={color} radius={[0, 4, 4, 0]} />
        </BarChart>
      </ResponsiveContainer>
    );

  } else {
    chartEl = empty;
  }

  return (
    <Card className="border-border/80 bg-card/60 backdrop-blur-sm">
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-semibold">{chart.title}</CardTitle>
        {chart.description && (
          <CardDescription className="text-xs">{chart.description}</CardDescription>
        )}
      </CardHeader>
      <CardContent>{chartEl}</CardContent>
    </Card>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

interface AdaptiveDashboardProps {
  spec: DashboardSpec;
}

export function AdaptiveDashboard({ spec }: AdaptiveDashboardProps) {
  const accent = spec.accent_color || "#6366f1";

  // Split charts into rows of 2
  const chartPairs: ChartSpec[][] = [];
  for (let i = 0; i < spec.charts.length; i += 2) {
    chartPairs.push(spec.charts.slice(i, i + 2));
  }

  return (
    <div className="space-y-8">
      {/* Domain badge + title */}
      <div className="flex items-center gap-3">
        <div
          className="h-3 w-3 rounded-full"
          style={{ backgroundColor: accent }}
        />
        <h2 className="text-lg font-semibold text-foreground">{spec.title}</h2>
        <span
          className="rounded-full px-2.5 py-0.5 text-xs font-medium"
          style={{ backgroundColor: `${accent}18`, color: accent }}
        >
          {spec.domain.replace(/_/g, " ")}
        </span>
      </div>

      {/* KPI Cards */}
      {spec.kpi_cards.length > 0 && (
        <div className={`grid gap-4 ${
          spec.kpi_cards.length === 1 ? "grid-cols-1" :
          spec.kpi_cards.length === 2 ? "grid-cols-1 sm:grid-cols-2" :
          spec.kpi_cards.length === 3 ? "grid-cols-1 sm:grid-cols-3" :
          "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
        }`}>
          {spec.kpi_cards.map((card, i) => (
            <KpiCard key={i} card={card} accent={accent} />
          ))}
        </div>
      )}

      {/* Charts */}
      {chartPairs.map((pair, rowIdx) => (
        <div
          key={rowIdx}
          className={`grid gap-6 ${pair.length === 1 ? "grid-cols-1" : "grid-cols-1 lg:grid-cols-2"}`}
        >
          {pair.map((chart, ci) => (
            <AdaptiveChart key={ci} chart={chart} accent={accent} />
          ))}
        </div>
      ))}
    </div>
  );
}
