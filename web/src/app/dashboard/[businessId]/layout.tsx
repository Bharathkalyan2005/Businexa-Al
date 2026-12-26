import { auth } from "@clerk/nextjs/server";
import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { getBusinessForCurrentUser } from "@/actions/business";
import { DashboardShell } from "@/components/layout/dashboard-shell";

type DashboardLayoutProps = LayoutProps<"/dashboard/[businessId]">;

export default async function DashboardLayout({
  children,
  params,
}: DashboardLayoutProps) {
  await auth.protect();
  const { businessId } = await params;
  const business = await getBusinessForCurrentUser(businessId);

  if (!business) {
    notFound();
  }

  return (
    <DashboardShell businessId={businessId} businessName={business.name}>
      {children}
    </DashboardShell>
  );
}

export async function generateMetadata({
  params,
}: DashboardLayoutProps): Promise<Metadata> {
  const { businessId } = await params;
  const business = await getBusinessForCurrentUser(businessId);

  return {
    title: business ? `${business.name} | Businexa AI` : "Dashboard | Businexa AI",
  };
}
