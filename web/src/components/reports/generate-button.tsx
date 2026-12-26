"use client";

import { useState, useTransition } from "react";
import { Loader2, Sparkles } from "lucide-react";

import { triggerReportGeneration } from "@/actions/reports";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface DatasetOption {
  id: string;
  filename: string;
  status: string;
}

interface GenerateButtonProps {
  businessId: string;
  datasets: DatasetOption[];
}

export function GenerateButton({ businessId, datasets }: GenerateButtonProps) {
  const analyzed = datasets.filter((d) => d.status === "analyzed");
  const [selectedId, setSelectedId] = useState<string>(analyzed[0]?.id ?? "");
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const handleGenerate = () => {
    setError(null);
    startTransition(async () => {
      const res = await triggerReportGeneration(businessId, selectedId || undefined);
      if (res.error) {
        setError(res.error);
      }
    });
  };

  return (
    <div className="flex flex-col items-stretch gap-2 sm:items-end">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        {analyzed.length > 0 ? (
          <Select
            value={selectedId}
            onValueChange={(v) => v && setSelectedId(v)}
            disabled={isPending}
          >
            <SelectTrigger className="h-9 w-full min-w-[200px] sm:w-[240px] text-xs bg-card">
              <SelectValue placeholder="Choose dataset" />
            </SelectTrigger>
            <SelectContent>
              {analyzed.map((ds) => (
                <SelectItem key={ds.id} value={ds.id} className="text-xs">
                  {ds.filename}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}

        <Button
          onClick={handleGenerate}
          disabled={isPending || analyzed.length === 0}
          className="gap-2"
        >
          {isPending ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              Generating PDF...
            </>
          ) : (
            <>
              <Sparkles className="size-4" />
              Generate Report
            </>
          )}
        </Button>
      </div>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
