"use client";

import { useCallback, useRef, useState } from "react";
import { Check, FileSpreadsheet, Loader2, Upload, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { DataProfileV2, DatasetUnderstanding } from "@/lib/types/understanding";
import { cn } from "@/lib/utils";

export type UploadProgressStep =
  | "idle"
  | "uploading"
  | "reading"
  | "understanding"
  | "confirm"
  | "building"
  | "error";

export interface UploadUnderstandResponse {
  dataset?: {
    id: string;
    filename: string;
    status: string;
  };
  profile?: DataProfileV2;
  understanding?: DatasetUnderstanding;
  error?: string;
}

const PROGRESS_STEPS: { id: UploadProgressStep; label: string }[] = [
  { id: "uploading", label: "Uploading" },
  { id: "reading", label: "Reading columns" },
  { id: "understanding", label: "Understanding data" },
  { id: "building", label: "Building dashboard" },
];

export function UploadStepBar({ currentStep }: { currentStep: UploadProgressStep }) {
  const order: UploadProgressStep[] = [
    "uploading",
    "reading",
    "understanding",
    "confirm",
    "building",
  ];
  const currentIdx = order.indexOf(currentStep);

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {PROGRESS_STEPS.map((step, idx) => {
        const stepOrderIdx = idx === 3 ? 4 : idx;
        const isDone =
          currentIdx > stepOrderIdx ||
          (currentStep === "confirm" && idx < 3);
        const isActive =
          (currentStep === step.id) ||
          (currentStep === "confirm" && idx === 2 && false);

        return (
          <div
            key={step.id}
            className={cn(
              "flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors",
              isDone
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : isActive
                ? "border-primary/40 bg-primary/10 text-primary"
                : "border-border bg-card text-muted-foreground",
            )}
          >
            {isDone ? (
              <Check className="size-3.5 shrink-0" />
            ) : isActive ? (
              <Loader2 className="size-3.5 shrink-0 animate-spin" />
            ) : (
              <span className="flex size-4 shrink-0 items-center justify-center rounded-full border border-current text-[10px]">
                {idx + 1}
              </span>
            )}
            <span className="truncate">{step.label}</span>
          </div>
        );
      })}
    </div>
  );
}

type DropzoneProps = {
  businessId: string;
  onStepChange?: (step: UploadProgressStep) => void;
  onUploadComplete?: (response: UploadUnderstandResponse) => void;
};

const ACCEPTED_EXTENSIONS = [".csv", ".xlsx"];
const MAX_FILE_SIZE_MB = 10;
const MAX_FILE_SIZE = MAX_FILE_SIZE_MB * 1024 * 1024;

export function Dropzone({
  businessId,
  onStepChange,
  onUploadComplete,
}: DropzoneProps) {
  const [step, setStep] = useState<UploadProgressStep>("idle");
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const setProgressStep = useCallback(
    (next: UploadProgressStep) => {
      setStep(next);
      onStepChange?.(next);
    },
    [onStepChange],
  );

  const validateFile = useCallback((file: File): string | null => {
    const name = file.name.toLowerCase();
    const dotIndex = name.lastIndexOf(".");
    const ext = dotIndex >= 0 ? name.substring(dotIndex) : "";

    if (!ACCEPTED_EXTENSIONS.includes(ext)) {
      return `Unsupported file type. Please upload a ${ACCEPTED_EXTENSIONS.join(" or ")} file.`;
    }

    if (file.size > MAX_FILE_SIZE) {
      return `File is too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Maximum size is ${MAX_FILE_SIZE_MB} MB.`;
    }

    return null;
  }, []);

  const handleFile = useCallback(
    (file: File) => {
      const validationError = validateFile(file);
      if (validationError) {
        setError(validationError);
        return;
      }
      setError(null);
      setSelectedFile(file);
    },
    [validateFile],
  );

  const uploadFile = useCallback(async () => {
    if (!selectedFile) return;

    setError(null);
    setProgressStep("uploading");

    const t1 = setTimeout(() => setProgressStep("reading"), 650);
    const t2 = setTimeout(() => setProgressStep("understanding"), 1700);

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      formData.append("businessId", businessId);

      const res = await fetch("/api/datasets/upload", {
        method: "POST",
        body: formData,
      });

      clearTimeout(t1);
      clearTimeout(t2);

      const data = (await res.json()) as UploadUnderstandResponse;

      if (!res.ok || data.error || !data.profile || !data.understanding) {
        setProgressStep("error");
        setError(data.error ?? `Upload failed (HTTP ${res.status})`);
        return;
      }

      setProgressStep("confirm");
      onUploadComplete?.(data);
    } catch (err) {
      clearTimeout(t1);
      clearTimeout(t2);
      setProgressStep("error");
      setError(
        err instanceof Error ? err.message : "An unexpected error occurred.",
      );
    }
  }, [selectedFile, businessId, onUploadComplete, setProgressStep]);

  const reset = useCallback(() => {
    setProgressStep("idle");
    setError(null);
    setSelectedFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, [setProgressStep]);

  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDragActive(false);

      const file = e.dataTransfer.files[0];
      if (file) {
        handleFile(file);
      }
    },
    [handleFile],
  );

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
        handleFile(file);
      }
    },
    [handleFile],
  );

  const isBusy =
    step === "uploading" || step === "reading" || step === "understanding";

  return (
    <div className="space-y-4">
      <Card
        className={cn(
          "border-2 border-dashed transition-colors cursor-pointer",
          dragActive && "border-primary bg-primary/5",
          step === "error" && "border-destructive/50",
          !dragActive && step === "idle" && "hover:border-primary/50",
        )}
        onDragEnter={handleDrag}
        onDragLeave={handleDrag}
        onDragOver={handleDrag}
        onDrop={handleDrop}
        onClick={() => step === "idle" && !selectedFile && fileInputRef.current?.click()}
      >
        <CardContent className="flex flex-col items-center justify-center gap-3 py-12">
          {isBusy ? (
            <>
              <Loader2 className="size-10 animate-spin text-primary" />
              <p className="text-sm font-medium text-foreground">
                {step === "uploading"
                  ? "Uploading file securely..."
                  : step === "reading"
                  ? "Reading column names, types, and units..."
                  : "Understanding dataset structure..."}
              </p>
              {selectedFile ? (
                <p className="text-xs text-muted-foreground">{selectedFile.name}</p>
              ) : null}
            </>
          ) : selectedFile ? (
            <>
              <FileSpreadsheet className="size-10 text-primary" />
              <div className="text-center">
                <p className="text-sm font-medium">{selectedFile.name}</p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {(selectedFile.size / 1024).toFixed(1)} KB
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                <Button onClick={uploadFile} size="sm" className="gap-2">
                  <Upload className="size-4" />
                  Analyze File
                </Button>
                <Button onClick={reset} variant="outline" size="sm" className="gap-2">
                  <X className="size-4" />
                  Remove
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Upload className="size-6" />
              </div>
              <div className="text-center">
                <p className="text-sm font-medium text-foreground">
                  Drop your CSV or Excel file here, or click to browse
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Supports .csv and .xlsx files up to {MAX_FILE_SIZE_MB} MB
                </p>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.xlsx"
        onChange={handleInputChange}
        className="hidden"
      />

      {error ? (
        <div className="rounded-[12px] border border-destructive/30 bg-destructive/10 p-4">
          <p className="text-sm text-destructive">{error}</p>
          <Button onClick={reset} variant="outline" size="sm" className="mt-2">
            Try again
          </Button>
        </div>
      ) : null}
    </div>
  );
}
