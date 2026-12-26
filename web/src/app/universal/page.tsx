import { auth } from "@clerk/nextjs/server";

import { UniversalWorkspace } from "@/components/universal/universal-workspace";

export default async function UniversalDashboardPage() {
  await auth.protect();
  return <UniversalWorkspace />;
}
