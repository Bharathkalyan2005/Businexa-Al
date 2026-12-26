import { DashboardSkeleton } from "@/components/dashboard/dashboard-skeleton";

export default function DashboardLoading() {
  return (
    <div className="p-8">
      <DashboardSkeleton />
    </div>
  );
}
