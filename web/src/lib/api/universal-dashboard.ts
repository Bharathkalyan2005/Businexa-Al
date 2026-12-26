import type { UniversalDashboardResponse } from "@/lib/types/universal-dashboard";

export class UniversalDashboardError extends Error {
  constructor(
    public readonly status: number,
    public readonly detail: string,
  ) {
    super(detail);
    this.name = "UniversalDashboardError";
  }
}

export async function generateUniversalDashboard(
  file: File,
): Promise<UniversalDashboardResponse> {
  const form = new FormData();
  form.append("file", file);

  const res = await fetch("/api/universal/generate", {
    method: "POST",
    body: form,
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: string; detail?: string };
      if (body.error) detail = body.error;
      else if (body.detail) detail = body.detail;
    } catch {
      // ignore
    }
    throw new UniversalDashboardError(res.status, detail);
  }

  return res.json() as Promise<UniversalDashboardResponse>;
}
