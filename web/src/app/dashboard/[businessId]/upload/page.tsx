import { auth } from "@clerk/nextjs/server";
import { notFound } from "next/navigation";

import { getBusinessForCurrentUser } from "@/actions/business";
import { getDatasetsForBusiness } from "@/actions/datasets";
import { DashboardHeader } from "@/components/layout/dashboard-header";
import { UploadSection } from "@/components/upload/upload-section";

type UploadPageProps = PageProps<"/dashboard/[businessId]/upload">;

export default async function UploadPage({ params }: UploadPageProps) {
  await auth.protect();
  const { businessId } = await params;
  const business = await getBusinessForCurrentUser(businessId);

  if (!business) {
    notFound();
  }

  const existingDatasets = await getDatasetsForBusiness(businessId);

  return (
    <>
      <DashboardHeader
        title="Upload"
        description="Upload sales data to analyze your business performance."
      />
      <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl space-y-6">
          <UploadSection
            businessId={businessId}
            existingDatasets={existingDatasets}
          />
        </div>
      </main>
    </>
  );
}
