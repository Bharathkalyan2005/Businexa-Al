import { auth } from "@clerk/nextjs/server";

import { getBusinessesForCurrentUser } from "@/actions/business";
import { OnboardingFlow } from "@/components/onboarding/onboarding-flow";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  await auth.protect();
  const businesses = await getBusinessesForCurrentUser();
  const primary = businesses[0]
    ? { id: businesses[0].id, name: businesses[0].name }
    : null;

  return <OnboardingFlow existingBusiness={primary} />;
}
