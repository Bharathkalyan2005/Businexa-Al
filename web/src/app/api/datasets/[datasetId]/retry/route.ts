import { auth } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";

import { buildDatasetDashboard, understandDataset } from "@/lib/api/python-client";
import { getCurrentUser, getOwnedDataset } from "@/lib/auth/get-current-user";
import { db } from "@/lib/db";
import { datasets } from "@/lib/db/schema";
import { checkRateLimit } from "@/lib/security/rate-limit";

export async function POST(
  _request: NextRequest,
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

  const rl = checkRateLimit(`retry:${user.id}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many retry requests. Please wait a moment." },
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

  try {
    const understood = await understandDataset(dataset.id, dataset.storageUrl);

    if (dataset.columnOverridesJson) {
      const built = await buildDatasetDashboard(
        dataset.id,
        dataset.storageUrl,
        dataset.columnOverridesJson as Record<string, unknown>,
      );
      return NextResponse.json({
        id: dataset.id,
        status: built.status,
      });
    }

    return NextResponse.json({
      id: dataset.id,
      status: understood.status,
    });
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : "Retry failed.";
    await db
      .update(datasets)
      .set({ status: "failed", errorMessage: errorMsg })
      .where(eq(datasets.id, dataset.id));

    return NextResponse.json({ error: errorMsg }, { status: 422 });
  }
}
