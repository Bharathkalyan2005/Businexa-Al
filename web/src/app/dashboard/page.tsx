import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { getBusinessesForCurrentUser } from "@/actions/business";

export const dynamic = "force-dynamic";

export default async function DashboardIndexPage() {
  await auth.protect();
  const businesses = await getBusinessesForCurrentUser();

  if (businesses.length === 0) {
    redirect("/onboarding");
  }

  redirect(`/dashboard/${businesses[0].id}`);
}
