import { DashboardSkeleton } from "@/components/dashboard/dashboard-skeleton";

export default function WorkspaceLoading() {
  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-6 lg:px-8">
      <DashboardSkeleton />
    </div>
  );
}
