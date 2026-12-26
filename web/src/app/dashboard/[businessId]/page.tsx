import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, FileText, Upload } from "lucide-react";

import { getDashboardData } from "@/actions/dashboard";
import { getDatasetsForBusiness } from "@/actions/datasets";
import { getCurrentUser } from "@/lib/auth/get-current-user";
import { DashboardHeader } from "@/components/layout/dashboard-header";
import { KpiCards } from "@/components/dashboard/kpi-cards";
import { RevenueChart } from "@/components/dashboard/revenue-chart";
import { ProfitChart } from "@/components/dashboard/profit-chart";
import { TopProducts } from "@/components/dashboard/top-products";
import { CustomerSection } from "@/components/dashboard/customer-section";
import { InsightsCards } from "@/components/dashboard/insights-cards";
import { HealthScore } from "@/components/dashboard/health-score";
import { EmptyState } from "@/components/dashboard/empty-state";
import { ChatPanel } from "@/components/chat/chat-panel";
import { SkippedSection } from "@/components/dashboard/skipped-section";
import { DashboardWorkspace } from "@/components/dashboard/dashboard-workspace";
import { Button } from "@/components/ui/button";
import { AdaptiveDashboard, type DashboardSpec } from "@/components/dashboard/adaptive-dashboard";
import type { DashboardSpecV2 } from "@/lib/types/understanding";

interface SkippedMetric {
  metric: string;
  reason: string;
}

interface ResolvedColumns {
  date?: string | null;
  revenue?: string | null;
  product?: string | null;
  quantity?: string | null;
  cost?: string | null;
  customer?: string | null;
  status?: string | null;
}

interface DashboardMetrics {
  available_sections?: string[];
  skipped_metrics?: SkippedMetric[];
  resolved_columns?: ResolvedColumns;
  average_order_value?: number | null;
  profit_margin?: number | null;
  total_quantity?: number | null;
  revenue_by_day?: { date: string; revenue: number }[];
  revenue_by_month?: { month: string; revenue: number }[];
  profit_by_day?: { date: string; profit: number }[];
  top_products?: { product: string; revenue: number; pct_of_total: number }[];
  customer_count?: number | null;
  repeat_customer_rate?: number | null;
  dashboard_spec?: DashboardSpec | null;
  dashboard_spec_v2?: DashboardSpecV2 | null;
}

export default async function DashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ businessId: string }>;
  searchParams: Promise<{ datasetId?: string }>;
}) {
  await auth.protect();
  const { businessId } = await params;
  const { datasetId } = await searchParams;

  const [, data, datasetsList] = await Promise.all([
    getCurrentUser(),
    getDashboardData(businessId, datasetId),
    getDatasetsForBusiness(businessId),
  ]);

  if (!data || !data.business) {
    notFound();
  }

  const { business, dataset, snapshot, insightsList, chatHistory } = data;
  const metrics = snapshot?.rawJson as DashboardMetrics | undefined;

  const specV2 = metrics?.dashboard_spec_v2 ?? null;
  const adaptiveSpec = metrics?.dashboard_spec ?? null;

  const sections = new Set(metrics?.available_sections ?? []);
  const skipped = metrics?.skipped_metrics ?? [];
  const resolved = metrics?.resolved_columns ?? {};

  const skipReasonFor = (metric: string) =>
    skipped.find((s) => s.metric === metric)?.reason ?? null;

  const revenueData =
    (metrics?.revenue_by_day?.length ?? 0) >= 2
      ? metrics!.revenue_by_day!
      : (metrics?.revenue_by_month ?? []);

  const revenueLabel = resolved.revenue ?? "Revenue";
  const productLabel = resolved.product ?? "Product";
  const customerLabel = resolved.customer ?? "Customer";

  const showLegacyHealth =
    !specV2 &&
    adaptiveSpec &&
    ["retail", "restaurant", "salon", "cleaning_service", "ecommerce", "food_beverage"].includes(
      adaptiveSpec.domain,
    );

  const headerTitle =
    specV2?.title ??
    (dataset ? dataset.filename.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " ") : business.name);

  return (
    <>
      <DashboardHeader
        title={headerTitle}
        description={
          dataset ? `${business.name} · ${dataset.filename}` : `Workspace: ${business.name}`
        }
      >
        <Link href={`/dashboard/${businessId}/upload`}>
          <Button size="sm" className="gap-2">
            <Upload className="size-4" />
            <span className="hidden sm:inline">Upload</span>
          </Button>
        </Link>
        <Link href={`/dashboard/${businessId}/reports`}>
          <Button variant="outline" size="sm" className="gap-2">
            <FileText className="size-4 text-primary" />
            <span className="hidden sm:inline">Reports</span>
          </Button>
        </Link>
      </DashboardHeader>

      <main className="mx-auto w-full max-w-[1280px] flex-1 space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        {dataset && dataset.status === "profiled" && !snapshot ? (
          <div className="flex flex-col gap-4 rounded-[12px] border border-primary/30 bg-primary/5 p-6 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                Confirm understanding for {dataset.filename}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Review detected column units and roles before building the dashboard.
              </p>
            </div>
            <Link href={`/dashboard/${businessId}/datasets/${dataset.id}/confirm`}>
              <Button size="sm" className="gap-2">
                Review & Build
                <ArrowRight className="size-4" />
              </Button>
            </Link>
          </div>
        ) : !dataset || !snapshot || !metrics ? (
          <EmptyState businessId={businessId} businessName={business.name} />
        ) : (
          <>
            {specV2 ? (
              <DashboardWorkspace
                businessId={businessId}
                datasetId={dataset.id}
                datasets={datasetsList.map((d) => ({
                  id: d.id,
                  filename: d.filename,
                  status: d.status,
                  detectedDomain: d.detectedDomain,
                }))}
                initialSpec={specV2}
                initialInsights={insightsList.map((i) => ({
                  id: i.id,
                  insightText: i.insightText,
                  category: i.category,
                }))}
                initialChatHistory={chatHistory.map((m) => ({
                  id: m.id,
                  role: m.role as "user" | "assistant",
                  content: m.content,
                  createdAt: m.createdAt,
                }))}
              />
            ) : (
              <>
                {adaptiveSpec ? (
                  <AdaptiveDashboard spec={adaptiveSpec} />
                ) : (
                  <>
                    <KpiCards
                      revenue={sections.has("revenue") && snapshot.revenue != null ? Number(snapshot.revenue) : null}
                      profit={sections.has("profit") && snapshot.profit != null ? Number(snapshot.profit) : null}
                      orders={snapshot.orders != null ? Number(snapshot.orders) : null}
                      aov={sections.has("revenue") ? (metrics.average_order_value ?? null) : null}
                      growthPct={snapshot.growthPct != null ? Number(snapshot.growthPct) : null}
                      profitMargin={sections.has("profit") ? (metrics.profit_margin ?? null) : null}
                      totalQuantity={sections.has("quantity") ? (metrics.total_quantity ?? null) : null}
                      revenueLabel={revenueLabel}
                      skippedRevenue={!sections.has("revenue") ? skipReasonFor("revenue") : null}
                      skippedProfit={!sections.has("profit") ? skipReasonFor("profit_margin") : null}
                    />

                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                      {sections.has("revenue_trend") ? (
                        <RevenueChart data={revenueData} label={revenueLabel} />
                      ) : (
                        <SkippedSection
                          title="Revenue Trend"
                          description="Sales performance over time"
                          reason={skipReasonFor("revenue_trend") ?? "No time-series data available."}
                        />
                      )}

                      {sections.has("profit_trend") ? (
                        <ProfitChart data={metrics.profit_by_day ?? []} />
                      ) : (
                        <SkippedSection
                          title="Profit Breakdown"
                          description="Net profitability over time"
                          reason={skipReasonFor("profit_trend") ?? "No cost data available."}
                        />
                      )}
                    </div>

                    {(sections.has("top_products") || sections.has("customers")) && (
                      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                        {sections.has("top_products") && (
                          <TopProducts
                            products={metrics.top_products ?? []}
                            label={productLabel}
                          />
                        )}
                        {sections.has("customers") && (
                          <CustomerSection
                            customerCount={metrics.customer_count}
                            repeatCustomerRate={metrics.repeat_customer_rate}
                            label={customerLabel}
                          />
                        )}
                      </div>
                    )}
                  </>
                )}

                <div
                  className={
                    showLegacyHealth
                      ? "grid grid-cols-1 gap-6 lg:grid-cols-3"
                      : "grid grid-cols-1 gap-6"
                  }
                >
                  <div className={showLegacyHealth ? "lg:col-span-2" : ""}>
                    <InsightsCards
                      insights={insightsList.map((i) => ({
                        id: i.id,
                        insightText: i.insightText,
                        category: i.category,
                      }))}
                    />
                  </div>
                  {showLegacyHealth ? (
                    <HealthScore
                      growthPct={snapshot.growthPct ? Number(snapshot.growthPct) : null}
                      profitMargin={sections.has("profit") ? (metrics.profit_margin ?? null) : null}
                      repeatRate={metrics.repeat_customer_rate ?? null}
                      orders={snapshot.orders ? Number(snapshot.orders) : null}
                      domain={adaptiveSpec?.domain}
                    />
                  ) : null}
                </div>

                <div>
                  <ChatPanel
                    key={dataset.id}
                    businessId={businessId}
                    datasetId={dataset.id}
                    datasetTitle={dataset.filename}
                    initialMessages={chatHistory.map((m) => ({
                      id: m.id,
                      role: m.role as "user" | "assistant",
                      content: m.content,
                      createdAt: m.createdAt,
                    }))}
                  />
                </div>
              </>
            )}
          </>
        )}
      </main>
    </>
  );
}
