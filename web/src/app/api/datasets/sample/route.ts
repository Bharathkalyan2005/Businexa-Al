import { auth } from "@clerk/nextjs/server";
import { put } from "@vercel/blob";
import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";

import { understandDataset } from "@/lib/api/python-client";
import { getCurrentUser, getOwnedBusiness } from "@/lib/auth/get-current-user";
import { db } from "@/lib/db";
import { datasets } from "@/lib/db/schema";
import { getSampleDatasetById } from "@/lib/samples/datasets";
import { checkRateLimit } from "@/lib/security/rate-limit";

export async function POST(request: NextRequest) {
  const { isAuthenticated, userId } = await auth();
  if (!isAuthenticated || !userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rl = checkRateLimit(`sample:${user.id}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many sample requests. Please wait a minute." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } },
    );
  }

  let body: { businessId?: string; sampleId?: string } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (!body.businessId || !body.sampleId) {
    return NextResponse.json(
      { error: "businessId and sampleId are required." },
      { status: 400 },
    );
  }

  const business = await getOwnedBusiness(body.businessId, user.id);
  if (!business) {
    return NextResponse.json({ error: "Workspace not found." }, { status: 404 });
  }

  const sample = getSampleDatasetById(body.sampleId);
  if (!sample) {
    return NextResponse.json({ error: "Sample dataset not found." }, { status: 404 });
  }

  let fileUrl = `data:text/csv;base64,${Buffer.from(sample.csv, "utf-8").toString("base64")}`;
  try {
    if (
      process.env.BLOB_READ_WRITE_TOKEN &&
      !process.env.BLOB_READ_WRITE_TOKEN.includes("dummy")
    ) {
      const blob = await put(
        `datasets/${business.id}/${Date.now()}-${sample.filename}`,
        sample.csv,
        { access: "public", contentType: "text/csv" },
      );
      fileUrl = blob.url;
    }
  } catch {
    // Keep data: fallback
  }

  const [dataset] = await db
    .insert(datasets)
    .values({
      businessId: business.id,
      filename: sample.filename,
      storageUrl: fileUrl,
      status: "uploaded",
    })
    .returning();

  try {
    const understood = await understandDataset(dataset.id, fileUrl);
    return NextResponse.json({
      datasetId: dataset.id,
      status: understood.status,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to profile sample dataset.";
    await db
      .update(datasets)
      .set({ status: "failed", errorMessage: msg })
      .where(eq(datasets.id, dataset.id));
    return NextResponse.json({ error: msg }, { status: 422 });
  }
}
