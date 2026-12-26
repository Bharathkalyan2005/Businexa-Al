"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";

import type { DatasetWithColumns } from "@/actions/datasets";
import { ConfirmUnderstanding } from "@/components/upload/confirm-understanding";
import {
  Dropzone,
  UploadStepBar,
  type UploadProgressStep,
  type UploadUnderstandResponse,
} from "@/components/upload/dropzone";
import { Button } from "@/components/ui/button";

type UploadSectionProps = {
  businessId: string;
  existingDatasets: DatasetWithColumns[];
};

export function UploadSection({ businessId, existingDatasets }: UploadSectionProps) {
  const router = useRouter();
  const [step, setStep] = useState<UploadProgressStep>("idle");
  const [uploadedResult, setUploadedResult] = useState<UploadUnderstandResponse | null>(
    null,
  );

  const handleUploadComplete = useCallback(
    (response: UploadUnderstandResponse) => {
      setUploadedResult(response);
      setStep("confirm");
      router.refresh();
    },
    [router],
  );

  return (
    <div className="space-y-6">
      <UploadStepBar currentStep={step} />

      {uploadedResult?.dataset &&
      uploadedResult.profile &&
      uploadedResult.understanding ? (
        <ConfirmUnderstanding
          businessId={businessId}
          datasetId={uploadedResult.dataset.id}
          filename={uploadedResult.dataset.filename}
          profile={uploadedResult.profile}
          understanding={uploadedResult.understanding}
          onBuildingStart={() => setStep("building")}
          onCancel={() => {
            setUploadedResult(null);
            setStep("idle");
          }}
        />
      ) : (
        <Dropzone
          businessId={businessId}
          onStepChange={setStep}
          onUploadComplete={handleUploadComplete}
        />
      )}

      {existingDatasets.length > 0 && !uploadedResult ? (
        <div className="flex items-center justify-between rounded-[12px] border border-border bg-card px-4 py-3 text-sm">
          <span className="text-muted-foreground tabular-nums">
            {existingDatasets.length} existing dataset
            {existingDatasets.length === 1 ? "" : "s"} in this workspace
          </span>
          <Link href={`/dashboard/${businessId}/datasets`}>
            <Button variant="ghost" size="sm" className="gap-1.5">
              Manage datasets
              <ArrowRight className="size-3.5" />
            </Button>
          </Link>
        </div>
      ) : null}
    </div>
  );
}
