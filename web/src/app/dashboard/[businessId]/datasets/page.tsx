import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Upload } from "lucide-react";

import { getBusinessForCurrentUser } from "@/actions/business";
import { getDatasetsForBusiness } from "@/actions/datasets";
import { DatasetsManager } from "@/components/datasets/datasets-manager";
import { DashboardHeader } from "@/components/layout/dashboard-header";
import { Button } from "@/components/ui/button";

export default async function DatasetsPage({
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

  const datasets = await getDatasetsForBusiness(businessId);

  return (
    <>
      <DashboardHeader
        title="Datasets"
        description={`Manage uploaded files for ${business.name}`}
      >
        <Link href={`/dashboard/${businessId}/upload`}>
          <Button size="sm" className="gap-2">
            <Upload className="size-4" />
            <span className="hidden sm:inline">Upload file</span>
          </Button>
        </Link>
      </DashboardHeader>

      <main className="mx-auto w-full max-w-[1280px] flex-1 space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <DatasetsManager businessId={businessId} initialDatasets={datasets} />
      </main>
    </>
  );
}
