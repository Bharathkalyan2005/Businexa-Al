"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Loader2,
  Sparkles,
  Upload,
} from "lucide-react";

import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dropzone } from "@/components/upload/dropzone";
import { SAMPLE_DATASETS } from "@/lib/samples/datasets";

export function OnboardingFlow({
  existingBusiness,
}: {
  existingBusiness: { id: string; name: string } | null;
}) {
  const router = useRouter();
  const [business, setBusiness] = useState<{ id: string; name: string } | null>(
    existingBusiness,
  );
  const [workspaceName, setWorkspaceName] = useState("");
  const [creating, setCreating] = useState(false);
  const [loadingSampleId, setLoadingSampleId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = workspaceName.trim();
    if (!trimmed) return;

    setCreating(true);
    setError(null);
    try {
      const res = await fetch("/api/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed, businessType: "other" }),
      });
      const data = (await res.json()) as {
        id?: string;
        name?: string;
        error?: string;
      };
      if (!res.ok || !data.id) {
        setError(data.error ?? "Failed to create workspace.");
      } else {
        setBusiness({ id: data.id, name: data.name ?? trimmed });
      }
    } catch {
      setError("Network error while creating workspace.");
    } finally {
      setCreating(false);
    }
  };

  const handleLoadSample = async (sampleId: string) => {
    if (!business) return;
    setLoadingSampleId(sampleId);
    setError(null);
    try {
      const res = await fetch("/api/datasets/sample", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessId: business.id, sampleId }),
      });
      const data = (await res.json()) as { datasetId?: string; error?: string };
      if (!res.ok || !data.datasetId) {
        setError(data.error ?? "Failed to load sample dataset.");
        setLoadingSampleId(null);
      } else {
        router.push(`/dashboard/${business.id}/datasets/${data.datasetId}/confirm`);
      }
    } catch {
      setError("Network error while loading sample dataset.");
      setLoadingSampleId(null);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <header className="border-b border-border bg-card px-4 py-3.5 sm:px-6">
        <div className="mx-auto flex max-w-4xl items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <BarChart3 className="size-4" />
            </div>
            <span className="text-base font-semibold tracking-tight">Businexa AI</span>
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            {business ? (
              <Link href={`/dashboard/${business.id}`}>
                <Button variant="outline" size="sm" className="gap-1.5 text-xs">
                  Go to Dashboard
                  <ArrowRight className="size-3.5" />
                </Button>
              </Link>
            ) : null}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-10 sm:px-6">
        <div className="mb-8 space-y-2 text-center">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            Workspace Setup
          </p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            {business
              ? `Add your first dataset to ${business.name}`
              : "Name your workspace"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {business
              ? "Upload a CSV or Excel file, or start with a built-in sample dataset."
              : "Create a private workspace for your spreadsheets, dashboards, chat, and reports."}
          </p>
        </div>

        {error ? (
          <div className="mb-6 rounded-[12px] border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        ) : null}

        {!business ? (
          <Card className="mx-auto max-w-md">
            <CardHeader>
              <CardTitle>Step 1 — Create workspace</CardTitle>
              <CardDescription>
                Give your workspace a name (e.g. Personal Analytics, Cafe Operations, HR Team).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreateWorkspace} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="workspace-name">Workspace name</Label>
                  <Input
                    id="workspace-name"
                    value={workspaceName}
                    onChange={(e) => setWorkspaceName(e.target.value)}
                    placeholder="My Analytics Workspace"
                    required
                    disabled={creating}
                  />
                </div>
                <Button
                  type="submit"
                  className="w-full gap-2"
                  disabled={creating || !workspaceName.trim()}
                >
                  {creating ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Creating workspace...
                    </>
                  ) : (
                    <>
                      Continue
                      <ArrowRight className="size-4" />
                    </>
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-8">
            {/* Step 1 completed pill */}
            <div className="flex items-center justify-between rounded-[12px] border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-xs">
              <div className="flex items-center gap-2 font-medium text-foreground">
                <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
                Workspace ready: <span className="font-semibold">{business.name}</span>
              </div>
              <Link
                href={`/dashboard/${business.id}`}
                className="font-medium text-primary hover:underline"
              >
                Open workspace
              </Link>
            </div>

            {/* Option A: Upload file */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Upload className="size-4 text-primary" />
                  <CardTitle>Option A — Upload your own CSV or Excel file</CardTitle>
                </div>
                <CardDescription>
                  Businexa profiles every column, masks personal fields, and lets you confirm before building.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Dropzone
                  businessId={business.id}
                  onUploadComplete={(resp) => {
                    if (resp.dataset?.id) {
                      router.push(
                        `/dashboard/${business.id}/datasets/${resp.dataset.id}/confirm`,
                      );
                    }
                  }}
                />
              </CardContent>
            </Card>

            {/* Option B: Sample datasets */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 text-primary" />
                <h2 className="text-base font-semibold">
                  Option B — Or try a sample dataset
                </h2>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {SAMPLE_DATASETS.map((sample) => {
                  const isLoading = loadingSampleId === sample.id;
                  return (
                    <Card key={sample.id} className="flex flex-col justify-between">
                      <CardContent className="flex flex-1 flex-col justify-between gap-4 p-4">
                        <div className="space-y-1.5">
                          <span className="inline-block rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                            {sample.badge}
                          </span>
                          <h3 className="text-sm font-semibold text-foreground">
                            {sample.name}
                          </h3>
                          <p className="text-xs text-muted-foreground leading-relaxed">
                            {sample.description}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleLoadSample(sample.id)}
                          disabled={loadingSampleId !== null}
                          className="w-full gap-1.5 text-xs"
                        >
                          {isLoading ? (
                            <>
                              <Loader2 className="size-3.5 animate-spin" />
                              Reading columns...
                            </>
                          ) : (
                            <>
                              Open sample
                              <ArrowRight className="size-3.5" />
                            </>
                          )}
                        </Button>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
