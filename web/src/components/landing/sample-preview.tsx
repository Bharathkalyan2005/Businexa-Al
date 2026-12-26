"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Film, Coffee, Users } from "lucide-react";

import { AdaptiveDashboardV2 } from "@/components/dashboard/adaptive-dashboard-v2";
import { Button } from "@/components/ui/button";
import type { DashboardSpecV2 } from "@/lib/types/understanding";
import { cn } from "@/lib/utils";

const PREVIEW_SPECS: Record<"netflix" | "cafe" | "hr", DashboardSpecV2> = {
  netflix: {
    version: 2,
    domain: "movie_tv_catalog",
    domain_label: "Movie / TV Catalog",
    entity_name: "title",
    entity_name_plural: "titles",
    is_business_performance: false,
    summary_sentence: "This looks like a movie/TV catalog.",
    title: "Netflix Catalog",
    report_title: "Netflix Catalog Report",
    ai_unavailable: false,
    row_count: 12,
    col_count: 8,
    quality_score: 100,
    kpi_cards: [
      {
        id: "n1",
        label: "Total Titles",
        column: null,
        agg: "row_count",
        value: 12,
        unit: "count",
        icon: "film",
        delta_pct: null,
        comparison_label: null,
      },
      {
        id: "n2",
        label: "Total Audience Votes",
        column: "votes",
        agg: "sum",
        value: 1639200,
        unit: "count",
        icon: "activity",
        delta_pct: null,
        comparison_label: null,
      },
      {
        id: "n3",
        label: "Average IMDb Rating",
        column: "imdb_rating",
        agg: "mean",
        value: 7.93,
        unit: "rating",
        icon: "star",
        delta_pct: null,
        comparison_label: null,
      },
      {
        id: "n4",
        label: "Countries Represented",
        column: "country",
        agg: "unique_count",
        value: 8,
        unit: "count",
        icon: "globe",
        delta_pct: null,
        comparison_label: null,
      },
    ],
    charts: [
      {
        id: "nc1",
        title: "Catalog Share by Format",
        description: "Count of titles split between Movies and TV Shows.",
        chart_type: "donut",
        x_key: "label",
        y_key: "value",
        x_label: "Type",
        y_label: "Titles",
        y_unit: "count",
        data: [
          { label: "Movie", value: 7, pct: 58.3 },
          { label: "TV Show", value: 5, pct: 41.7 },
        ],
      },
      {
        id: "nc2",
        title: "Audience Votes by Genre",
        description: "Total viewer votes grouped by genre (count, not currency).",
        chart_type: "horizontal_bar",
        x_key: "label",
        y_key: "value",
        x_label: "Genre",
        y_label: "Votes",
        y_unit: "count",
        data: [
          { label: "Sci-Fi", value: 482900, pct: 29.5 },
          { label: "Crime", value: 417600, pct: 25.5 },
          { label: "Thriller", value: 220900, pct: 13.5 },
          { label: "Drama", value: 214300, pct: 13.1 },
          { label: "Comedy", value: 119200, pct: 7.3 },
        ],
      },
    ],
    health_score: null,
    filters: { date_column: null, date_min: null, date_max: null, categories: [] },
    suggested_questions: [],
    columns: [],
    preview_rows: [],
  },
  cafe: {
    version: 2,
    domain: "cafe_sales",
    domain_label: "Cafe Sales",
    entity_name: "order",
    entity_name_plural: "orders",
    is_business_performance: true,
    summary_sentence: "This looks like cafe sales performance data.",
    title: "Cafe Sales",
    report_title: "Cafe Sales Report",
    ai_unavailable: false,
    row_count: 12,
    col_count: 7,
    quality_score: 100,
    kpi_cards: [
      {
        id: "c1",
        label: "Total Revenue",
        column: "revenue",
        agg: "sum",
        value: 2805.5,
        unit: "currency",
        currency_symbol: "$",
        icon: "dollar",
        delta_pct: 21.1,
        comparison_label: "Mar 2025 vs Feb 2025",
      },
      {
        id: "c2",
        label: "Net Profit",
        column: "cost",
        agg: "profit",
        value: 1953.5,
        unit: "currency",
        currency_symbol: "$",
        icon: "trending-up",
        delta_pct: null,
        comparison_label: null,
      },
      {
        id: "c3",
        label: "Total Units Sold",
        column: "units",
        agg: "sum",
        value: 491,
        unit: "count",
        icon: "package",
        delta_pct: 19.4,
        comparison_label: "Mar 2025 vs Feb 2025",
      },
      {
        id: "c4",
        label: "Profit Margin",
        column: "cost",
        agg: "profit_margin",
        value: 69.6,
        unit: "percent",
        icon: "percent",
        delta_pct: null,
        comparison_label: null,
      },
    ],
    charts: [
      {
        id: "cc1",
        title: "Monthly Revenue",
        description: "Revenue progression across January to March 2025.",
        chart_type: "area",
        x_key: "label",
        y_key: "value",
        x_label: "Month",
        y_label: "Revenue",
        y_unit: "currency",
        currency_symbol: "$",
        data: [
          { label: "2025-01", value: 740.5 },
          { label: "2025-02", value: 932.0 },
          { label: "2025-03", value: 1129.0 },
        ],
      },
      {
        id: "cc2",
        title: "Revenue by Category",
        description: "Share of total cafe revenue by menu category.",
        chart_type: "bar",
        x_key: "label",
        y_key: "value",
        x_label: "Category",
        y_label: "Revenue",
        y_unit: "currency",
        currency_symbol: "$",
        data: [
          { label: "Coffee", value: 1719.5, pct: 61.3 },
          { label: "Tea", value: 557.0, pct: 19.9 },
          { label: "Pastry", value: 525.0, pct: 18.7 },
        ],
      },
    ],
    health_score: null,
    filters: { date_column: null, date_min: null, date_max: null, categories: [] },
    suggested_questions: [],
    columns: [],
    preview_rows: [],
  },
  hr: {
    version: 2,
    domain: "hr_workforce",
    domain_label: "HR & Workforce",
    entity_name: "employee",
    entity_name_plural: "employees",
    is_business_performance: false,
    summary_sentence: "This looks like an employee & compensation roster.",
    title: "HR Workforce",
    report_title: "HR Workforce Report",
    ai_unavailable: false,
    row_count: 10,
    col_count: 9,
    quality_score: 100,
    kpi_cards: [
      {
        id: "h1",
        label: "Total Employees",
        column: null,
        agg: "row_count",
        value: 10,
        unit: "count",
        icon: "users",
        delta_pct: null,
        comparison_label: null,
      },
      {
        id: "h2",
        label: "Total Payroll",
        column: "salary",
        agg: "sum",
        value: 1103000,
        unit: "currency",
        currency_symbol: "$",
        icon: "dollar",
        delta_pct: null,
        comparison_label: null,
      },
      {
        id: "h3",
        label: "Average Salary",
        column: "salary",
        agg: "mean",
        value: 110300,
        unit: "currency",
        currency_symbol: "$",
        icon: "activity",
        delta_pct: null,
        comparison_label: null,
      },
      {
        id: "h4",
        label: "Avg Satisfaction",
        column: "satisfaction_score",
        agg: "mean",
        value: 4.37,
        unit: "rating",
        icon: "star",
        delta_pct: null,
        comparison_label: null,
      },
    ],
    charts: [
      {
        id: "hc1",
        title: "Headcount by Department",
        description: "Number of employees across departments.",
        chart_type: "donut",
        x_key: "label",
        y_key: "value",
        x_label: "Department",
        y_label: "Employees",
        y_unit: "count",
        data: [
          { label: "Engineering", value: 3, pct: 30.0 },
          { label: "Sales", value: 2, pct: 20.0 },
          { label: "Support", value: 2, pct: 20.0 },
          { label: "Product", value: 2, pct: 20.0 },
          { label: "People", value: 1, pct: 10.0 },
        ],
      },
      {
        id: "hc2",
        title: "Average Salary by Department",
        description: "Mean compensation per employee across teams.",
        chart_type: "horizontal_bar",
        x_key: "label",
        y_key: "value",
        x_label: "Department",
        y_label: "Avg Salary",
        y_unit: "currency",
        currency_symbol: "$",
        data: [
          { label: "Engineering", value: 138667 },
          { label: "Product", value: 123500 },
          { label: "Sales", value: 106000 },
          { label: "People", value: 86000 },
          { label: "Support", value: 71000 },
        ],
      },
    ],
    health_score: null,
    filters: { date_column: null, date_min: null, date_max: null, categories: [] },
    suggested_questions: [],
    columns: [],
    preview_rows: [],
  },
};

const TABS = [
  { id: "netflix", label: "Netflix Catalog", icon: Film },
  { id: "cafe", label: "Cafe Sales", icon: Coffee },
  { id: "hr", label: "HR Workforce", icon: Users },
] as const;

export function SamplePreview({ isSignedIn }: { isSignedIn: boolean }) {
  const [tab, setTab] = useState<"netflix" | "cafe" | "hr">("netflix");
  const spec = PREVIEW_SPECS[tab];

  return (
    <div className="rounded-[12px] border border-border bg-card shadow-lg overflow-hidden">
      {/* Window chrome */}
      <div className="flex flex-col gap-3 border-b border-border bg-muted/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <span className="size-2.5 rounded-full bg-rose-400/80" />
          <span className="size-2.5 rounded-full bg-amber-400/80" />
          <span className="size-2.5 rounded-full bg-emerald-400/80" />
          <span className="ml-2 text-xs font-medium text-muted-foreground">
            Businexa AI — Live Sample Output
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {TABS.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                  tab === t.id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Real AdaptiveDashboardV2 rendered inside preview */}
      <div className="bg-background/70 p-4 sm:p-6">
        <AdaptiveDashboardV2 spec={spec} />
      </div>

      <div className="flex flex-col gap-3 border-t border-border bg-muted/30 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">
          {tab === "netflix"
            ? "Notice: Votes are formatted as counts (not $), ratings are averaged, and no Business Health Score is shown."
            : tab === "cafe"
            ? "Notice: Revenue & profit use $, and period comparison explicitly names Mar 2025 vs Feb 2025."
            : "Notice: Emails and names are masked before AI sees them; satisfaction ratings are never summed."}
        </p>
        <Link
          href={isSignedIn ? "/onboarding" : "/sign-up"}
          className="shrink-0"
        >
          <Button size="sm" className="gap-1.5 text-xs">
            Try with your data
            <ArrowRight className="size-3.5" />
          </Button>
        </Link>
      </div>
    </div>
  );
}
