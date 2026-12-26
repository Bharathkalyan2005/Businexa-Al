import { auth } from "@clerk/nextjs/server";
import { notFound } from "next/navigation";

import { getBusinessForCurrentUser } from "@/actions/business";
import { getDatasetsForBusiness } from "@/actions/datasets";
import { getReportsForBusiness } from "@/actions/reports";
import { DashboardHeader } from "@/components/layout/dashboard-header";
import { GenerateButton } from "@/components/reports/generate-button";
import { ReportList } from "@/components/reports/report-list";

export default async function ReportsPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  await auth.protect();
  const { businessId } = await params;
  const business = await getBusinessForCurrentUser(businessId);

  if (!business) {
    notFound();
  }

  const [reports, datasets] = await Promise.all([
    getReportsForBusiness(businessId),
    getDatasetsForBusiness(businessId),
  ]);

  return (
    <>
      <DashboardHeader
        title="Reports"
        description={`Dataset summaries and downloadable PDF reports for ${business.name}.`}
      />
      <main className="mx-auto w-full max-w-[1280px] flex-1 space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Reports</h2>
            <p className="text-sm text-muted-foreground">
              Every report matches your dataset dashboard numbers and units 1:1.
            </p>
          </div>
          <GenerateButton
            businessId={businessId}
            datasets={datasets.map((d) => ({
              id: d.id,
              filename: d.filename,
              status: d.status,
            }))}
          />
        </div>

        <ReportList reports={reports} />
      </main>
    </>
  );
}
