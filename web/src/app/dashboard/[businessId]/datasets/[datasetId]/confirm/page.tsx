import { auth } from "@clerk/nextjs/server";
import { notFound } from "next/navigation";

import { getCurrentUser, getOwnedDataset } from "@/lib/auth/get-current-user";
import { DashboardHeader } from "@/components/layout/dashboard-header";
import { ErrorStateView } from "@/components/ui/state-views";
import { ConfirmUnderstanding } from "@/components/upload/confirm-understanding";
import type { DataProfileV2, DatasetUnderstanding } from "@/lib/types/understanding";

export default async function ConfirmDatasetPage({
  params,
}: {
  params: Promise<{ businessId: string; datasetId: string }>;
}) {
  await auth.protect();
  const user = await getCurrentUser();
  if (!user) {
    notFound();
  }

  const { businessId, datasetId } = await params;
  const dataset = await getOwnedDataset(datasetId, user.id);

  if (!dataset || dataset.businessId !== businessId) {
    notFound();
  }

  const stored = (dataset.profileJson ?? {}) as {
    profile?: DataProfileV2;
    understanding?: DatasetUnderstanding;
  };

  return (
    <>
      <DashboardHeader
        title="Confirm dataset understanding"
        description={dataset.filename}
      />
      <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {stored.profile && stored.understanding ? (
          <ConfirmUnderstanding
            businessId={businessId}
            datasetId={dataset.id}
            filename={dataset.filename}
            profile={stored.profile}
            understanding={stored.understanding}
          />
        ) : (
          <ErrorStateView
            title="Profile unavailable"
            message="This dataset has not been profiled yet or its profile is missing. Re-upload or retry profiling from the Datasets page."
          />
        )}
      </main>
    </>
  );
}
