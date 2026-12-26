"use client";

import {
  ArrowDownRight,
  ArrowUpRight,
  Info,
  ShieldCheck,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { MetricIcon } from "@/components/ui/metric-icon";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CHART_PALETTE, DELTA_COLORS } from "@/lib/design-tokens";
import type {
  ChartSpecV2,
  ColumnUnit,
  DashboardSpecV2,
  HealthScoreV2,
  KpiCardV2,
} from "@/lib/types/understanding";
import { cn } from "@/lib/utils";

function formatMetricValue(
  value: number | null | undefined,
  unit: ColumnUnit,
  currencySymbol?: string | null,
): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";

  if (unit === "currency") {
    const sym = currencySymbol || "$";
    return `${sym}${value.toLocaleString("en-US", {
      minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
      maximumFractionDigits: 2,
    })}`;
  }
  if (unit === "percent") {
    return `${value.toFixed(1)}%`;
  }
  if (unit === "rating") {
    return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
  if (Number.isInteger(value)) {
    return value.toLocaleString("en-US");
  }
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function formatAxisTick(
  val: number,
  unit: ColumnUnit,
  currencySymbol?: string | null,
): string {
  const prefix = unit === "currency" ? currencySymbol || "$" : "";
  const suffix = unit === "percent" ? "%" : "";
  if (Math.abs(val) >= 1_000_000) {
    return `${prefix}${(val / 1_000_000).toFixed(1)}M${suffix}`;
  }
  if (Math.abs(val) >= 1_000) {
    return `${prefix}${(val / 1_000).toFixed(0)}k${suffix}`;
  }
  return `${prefix}${val}${suffix}`;
}

function KpiCardItem({ card, index }: { card: KpiCardV2; index: number }) {
  const color = CHART_PALETTE[index % CHART_PALETTE.length];
  const hasDelta =
    card.delta_pct !== null &&
    card.delta_pct !== undefined &&
    Boolean(card.comparison_label);
  const isPositive = (card.delta_pct ?? 0) >= 0;

  return (
    <Card className="relative overflow-hidden">
      <div className="absolute inset-x-0 top-0 h-0.5" style={{ backgroundColor: color }} />
      <CardContent className="p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {card.label}
          </span>
          <div
            className="shrink-0 rounded-lg p-2"
            style={{ backgroundColor: `${color}15`, color }}
          >
            <MetricIcon
              iconKey={card.icon}
              label={card.label}
              unit={card.unit}
              className="size-4"
            />
          </div>
        </div>
        <div className="mt-3">
          <p
            suppressHydrationWarning
            className="text-2xl font-bold tracking-tight tabular-nums text-foreground"
          >
            {formatMetricValue(card.value, card.unit, card.currency_symbol)}
          </p>
        </div>
        <div className="mt-2 min-h-[18px] text-xs">
          {hasDelta ? (
            <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
              <span
                className={cn(
                  "inline-flex items-center font-semibold",
                  isPositive ? DELTA_COLORS.positive.text : DELTA_COLORS.negative.text,
                )}
              >
                {isPositive ? (
                  <ArrowUpRight className="mr-0.5 size-3.5" />
                ) : (
                  <ArrowDownRight className="mr-0.5 size-3.5" />
                )}
                {isPositive ? "+" : ""}
                {card.delta_pct?.toFixed(1)}%
              </span>
              <span className="text-muted-foreground">{card.comparison_label}</span>
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

function ChartTooltipBox({
  active,
  payload,
  unit,
  currencySymbol,
}: {
  active?: boolean;
  payload?: readonly { name?: string | number; value?: unknown; payload?: Record<string, unknown> }[];
  unit: ColumnUnit;
  currencySymbol?: string | null;
}) {
  if (!active || !payload?.length) return null;
  const item = payload[0];
  const rawLabel =
    item.payload?.label ?? item.payload?.x ?? item.name ?? "";
  const rawVal = Number(item.value);

  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-md">
      <p className="font-medium text-muted-foreground">{String(rawLabel)}</p>
      <p className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
        {Number.isFinite(rawVal)
          ? formatMetricValue(rawVal, unit, currencySymbol)
          : String(item.value)}
      </p>
    </div>
  );
}

function ChartCardV2({ chart, index }: { chart: ChartSpecV2; index: number }) {
  const data = chart.data ?? [];
  const primaryColor = CHART_PALETTE[index % CHART_PALETTE.length];

  let chartNode: React.ReactNode = null;

  if (chart.chart_type === "area") {
    chartNode = (
      <ResponsiveContainer width="100%" height={260}>
        <AreaChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={`grad-${chart.id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={primaryColor} stopOpacity={0.28} />
              <stop offset="95%" stopColor={primaryColor} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
          <XAxis
            dataKey={chart.x_key}
            stroke="var(--muted-foreground)"
            fontSize={11}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            stroke="var(--muted-foreground)"
            fontSize={11}
            tickLine={false}
            axisLine={false}
            width={52}
            tickFormatter={(v) => formatAxisTick(Number(v), chart.y_unit, chart.currency_symbol)}
          />
          <Tooltip
            content={(props) => (
              <ChartTooltipBox
                active={props.active}
                payload={props.payload}
                unit={chart.y_unit}
                currencySymbol={chart.currency_symbol}
              />
            )}
          />
          <Area
            type="monotone"
            dataKey={chart.y_key}
            stroke={primaryColor}
            strokeWidth={2}
            fill={`url(#grad-${chart.id})`}
          />
        </AreaChart>
      </ResponsiveContainer>
    );
  } else if (chart.chart_type === "line") {
    chartNode = (
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
          <XAxis
            dataKey={chart.x_key}
            stroke="var(--muted-foreground)"
            fontSize={11}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            stroke="var(--muted-foreground)"
            fontSize={11}
            tickLine={false}
            axisLine={false}
            width={52}
            tickFormatter={(v) => formatAxisTick(Number(v), chart.y_unit, chart.currency_symbol)}
          />
          <Tooltip
            content={(props) => (
              <ChartTooltipBox
                active={props.active}
                payload={props.payload}
                unit={chart.y_unit}
                currencySymbol={chart.currency_symbol}
              />
            )}
          />
          <Line
            type="monotone"
            dataKey={chart.y_key}
            stroke={primaryColor}
            strokeWidth={2.25}
            dot={{ r: 3, fill: primaryColor }}
            activeDot={{ r: 5 }}
          />
        </LineChart>
      </ResponsiveContainer>
    );
  } else if (chart.chart_type === "bar") {
    chartNode = (
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
          <XAxis
            dataKey={chart.x_key}
            stroke="var(--muted-foreground)"
            fontSize={11}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            stroke="var(--muted-foreground)"
            fontSize={11}
            tickLine={false}
            axisLine={false}
            width={52}
            tickFormatter={(v) => formatAxisTick(Number(v), chart.y_unit, chart.currency_symbol)}
          />
          <Tooltip
            content={(props) => (
              <ChartTooltipBox
                active={props.active}
                payload={props.payload}
                unit={chart.y_unit}
                currencySymbol={chart.currency_symbol}
              />
            )}
          />
          <Bar dataKey={chart.y_key} fill={primaryColor} radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    );
  } else if (chart.chart_type === "horizontal_bar") {
    chartNode = (
      <ResponsiveContainer width="100%" height={260}>
        <BarChart
          layout="vertical"
          data={data}
          margin={{ top: 6, right: 20, left: 10, bottom: 6 }}
        >
          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--border)" />
          <XAxis
            type="number"
            stroke="var(--muted-foreground)"
            fontSize={11}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v) => formatAxisTick(Number(v), chart.y_unit, chart.currency_symbol)}
          />
          <YAxis
            type="category"
            dataKey={chart.x_key}
            stroke="var(--muted-foreground)"
            fontSize={11}
            tickLine={false}
            axisLine={false}
            width={100}
          />
          <Tooltip
            content={(props) => (
              <ChartTooltipBox
                active={props.active}
                payload={props.payload}
                unit={chart.y_unit}
                currencySymbol={chart.currency_symbol}
              />
            )}
          />
          <Bar dataKey={chart.y_key} fill={primaryColor} radius={[0, 4, 4, 0]} />
        </BarChart>
      </ResponsiveContainer>
    );
  } else if (chart.chart_type === "donut") {
    chartNode = (
      <ResponsiveContainer width="100%" height={260}>
        <PieChart>
          <Pie
            data={data}
            dataKey={chart.y_key}
            nameKey={chart.x_key}
            innerRadius="54%"
            outerRadius="78%"
            paddingAngle={3}
          >
            {data.map((_, i) => (
              <Cell key={i} fill={CHART_PALETTE[i % CHART_PALETTE.length]} />
            ))}
          </Pie>
          <Tooltip
            content={(props) => (
              <ChartTooltipBox
                active={props.active}
                payload={props.payload}
                unit={chart.y_unit}
                currencySymbol={chart.currency_symbol}
              />
            )}
          />
          <Legend
            formatter={(val) => (
              <span className="text-xs text-muted-foreground">{val}</span>
            )}
          />
        </PieChart>
      </ResponsiveContainer>
    );
  } else if (chart.chart_type === "scatter") {
    chartNode = (
      <ResponsiveContainer width="100%" height={260}>
        <ScatterChart margin={{ top: 10, right: 16, left: 0, bottom: 10 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis
            dataKey="x"
            name={chart.x_label}
            stroke="var(--muted-foreground)"
            fontSize={11}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            dataKey="y"
            name={chart.y_label}
            stroke="var(--muted-foreground)"
            fontSize={11}
            tickLine={false}
            axisLine={false}
            width={52}
            tickFormatter={(v) => formatAxisTick(Number(v), chart.y_unit, chart.currency_symbol)}
          />
          <Tooltip
            cursor={{ strokeDasharray: "3 3" }}
            content={(props) => (
              <ChartTooltipBox
                active={props.active}
                payload={props.payload}
                unit={chart.y_unit}
                currencySymbol={chart.currency_symbol}
              />
            )}
          />
          <Scatter data={data} fill={primaryColor} fillOpacity={0.75} />
        </ScatterChart>
      </ResponsiveContainer>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{chart.title}</CardTitle>
        {chart.description ? (
          <CardDescription className="text-xs">{chart.description}</CardDescription>
        ) : null}
      </CardHeader>
      <CardContent>{chartNode}</CardContent>
    </Card>
  );
}

export function HealthScoreCardV2({ health }: { health: HealthScoreV2 }) {
  const colorClass =
    health.score >= 80
      ? DELTA_COLORS.positive.text
      : health.score >= 55
      ? "text-primary"
      : DELTA_COLORS.negative.text;

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">Business Health Score</CardTitle>
            <CardDescription className="text-xs">
              {health.how_calculated}
            </CardDescription>
          </div>
          <ShieldCheck className="size-5 shrink-0 text-primary" />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-baseline justify-between">
          <div className="flex items-baseline gap-1.5">
            <span className={cn("text-4xl font-bold tracking-tight tabular-nums", colorClass)}>
              {health.score}
            </span>
            <span className="text-xs text-muted-foreground">/ 100</span>
          </div>
          <span
            className={cn(
              "rounded-full border border-border px-2.5 py-0.5 text-xs font-semibold",
              colorClass,
            )}
          >
            {health.label}
          </span>
        </div>

        <div className="space-y-2 border-t border-border pt-3">
          {health.components.map((c) => (
            <div
              key={c.name}
              className="flex items-center justify-between gap-2 text-xs text-muted-foreground"
            >
              <span className="truncate">
                {c.name} ({c.weight})
              </span>
              <span className="shrink-0 font-medium tabular-nums text-foreground">
                {c.score}/100 · {c.detail}
              </span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export function AdaptiveDashboardV2({ spec }: { spec: DashboardSpecV2 }) {
  return (
    <div className="space-y-6">
      {/* Header metadata */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
              {spec.domain_label}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {spec.row_count.toLocaleString("en-US")} {spec.entity_name_plural} ·{" "}
              {spec.col_count} columns
            </span>
          </div>
          <h2 className="text-lg font-semibold tracking-tight text-foreground">
            {spec.title}
          </h2>
        </div>
      </div>

      {spec.ai_unavailable ? (
        <div className="flex items-start gap-3 rounded-[12px] border border-amber-500/30 bg-amber-500/10 p-4 text-xs">
          <Info className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <p className="text-foreground">
            AI insights are temporarily unavailable. Showing verified statistical metrics and distributions computed directly from your data.
          </p>
        </div>
      ) : null}

      {/* KPI Cards */}
      {spec.kpi_cards.length > 0 ? (
        <div
          className={cn(
            "grid gap-4",
            spec.kpi_cards.length === 1
              ? "grid-cols-1"
              : spec.kpi_cards.length === 2
              ? "grid-cols-1 sm:grid-cols-2"
              : spec.kpi_cards.length === 3
              ? "grid-cols-1 sm:grid-cols-3"
              : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4",
          )}
        >
          {spec.kpi_cards.map((card, idx) => (
            <KpiCardItem key={card.id} card={card} index={idx} />
          ))}
        </div>
      ) : null}

      {/* Charts Grid */}
      {spec.charts.length > 0 ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {spec.charts.map((chart, idx) => (
            <ChartCardV2 key={chart.id} chart={chart} index={idx} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
