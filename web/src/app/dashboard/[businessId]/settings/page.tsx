import { auth } from "@clerk/nextjs/server";
import { notFound } from "next/navigation";

import { getBusinessForCurrentUser } from "@/actions/business";
import { DashboardHeader } from "@/components/layout/dashboard-header";
import { SettingsPanel } from "@/components/settings/settings-panel";
import { getCurrentUser } from "@/lib/auth/get-current-user";

export default async function SettingsPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  await auth.protect();
  const { businessId } = await params;

  const [user, business] = await Promise.all([
    getCurrentUser(),
    getBusinessForCurrentUser(businessId),
  ]);

  if (!user || !business) {
    notFound();
  }

  return (
    <>
      <DashboardHeader
        title="Settings"
        description="Manage your profile, workspace, theme, and data."
      />
      <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
        <SettingsPanel
          user={{ name: user.name, email: user.email }}
          business={{
            id: business.id,
            name: business.name,
            businessType: business.businessType,
          }}
        />
      </main>
    </>
  );
}
