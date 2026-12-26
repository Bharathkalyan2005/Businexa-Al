import { auth } from "@clerk/nextjs/server";
import { NextRequest, NextResponse } from "next/server";

import { filterDatasetDashboard } from "@/lib/api/python-client";
import { getCurrentUser, getOwnedDataset } from "@/lib/auth/get-current-user";
import { checkRateLimit } from "@/lib/security/rate-limit";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ datasetId: string }> },
) {
  const { isAuthenticated, userId } = await auth();
  if (!isAuthenticated || !userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rl = checkRateLimit(`filter:${user.id}`, 40, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many filter requests. Please slow down." },
      {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSeconds) },
      },
    );
  }

  const { datasetId } = await context.params;
  const dataset = await getOwnedDataset(datasetId, user.id);
  if (!dataset) {
    return NextResponse.json({ error: "Dataset not found." }, { status: 404 });
  }

  let body: {
    dateFrom?: string | null;
    dateTo?: string | null;
    categoryFilters?: Record<string, string> | null;
  } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }

  try {
    const res = await filterDatasetDashboard(dataset.id, dataset.storageUrl, {
      date_from: body.dateFrom ?? null,
      date_to: body.dateTo ?? null,
      category_filters: body.categoryFilters ?? null,
    });
    return NextResponse.json(res);
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Could not filter dataset.";
    return NextResponse.json({ error: msg }, { status: 422 });
  }
}
