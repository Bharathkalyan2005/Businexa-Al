"use client";

import { useRouter } from "next/navigation";
import { Database } from "lucide-react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export interface SwitcherDatasetItem {
  id: string;
  filename: string;
  status: string;
  detectedDomain: string | null;
}

export function DatasetSwitcher({
  businessId,
  activeDatasetId,
  datasets,
}: {
  businessId: string;
  activeDatasetId: string;
  datasets: SwitcherDatasetItem[];
}) {
  const router = useRouter();
  const selectable = datasets.filter(
    (d) => d.status === "analyzed" || d.status === "profiled",
  );

  if (selectable.length === 0) return null;

  const handleChange = (id: string | null) => {
    if (!id) return;
    const target = selectable.find((d) => d.id === id);
    if (!target) return;
    if (target.status === "profiled") {
      router.push(`/dashboard/${businessId}/datasets/${target.id}/confirm`);
    } else {
      router.push(`/dashboard/${businessId}?datasetId=${target.id}`);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <Database className="hidden size-4 text-muted-foreground sm:block" />
      <Select value={activeDatasetId} onValueChange={handleChange}>
        <SelectTrigger className="h-8 w-full min-w-[180px] max-w-[260px] text-xs bg-card">
          <SelectValue placeholder="Switch dataset" />
        </SelectTrigger>
        <SelectContent>
          {selectable.map((ds) => (
            <SelectItem key={ds.id} value={ds.id} className="text-xs">
              {ds.filename}
              {ds.status === "profiled" ? " (Confirm)" : ""}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
