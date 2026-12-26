import { auth } from "@clerk/nextjs/server";
import { del } from "@vercel/blob";
import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";

import { getCurrentUser, getOwnedDataset } from "@/lib/auth/get-current-user";
import { db } from "@/lib/db";
import { datasets } from "@/lib/db/schema";

export async function PATCH(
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

  const { datasetId } = await context.params;
  const dataset = await getOwnedDataset(datasetId, user.id);
  if (!dataset) {
    return NextResponse.json({ error: "Dataset not found." }, { status: 404 });
  }

  let body: { filename?: string } = {};
  try {
    body = (await request.json()) as { filename?: string };
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const nextName = (body.filename ?? "").trim();
  if (!nextName || nextName.length > 160) {
    return NextResponse.json(
      { error: "Dataset name must be between 1 and 160 characters." },
      { status: 400 },
    );
  }

  const [updated] = await db
    .update(datasets)
    .set({ filename: nextName })
    .where(eq(datasets.id, dataset.id))
    .returning();

  return NextResponse.json({
    id: updated.id,
    filename: updated.filename,
  });
}

export async function DELETE(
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

  const { datasetId } = await context.params;
  const dataset = await getOwnedDataset(datasetId, user.id);
  if (!dataset) {
    return NextResponse.json({ error: "Dataset not found." }, { status: 404 });
  }

  if (
    dataset.storageUrl.startsWith("https://") &&
    process.env.BLOB_READ_WRITE_TOKEN &&
    !process.env.BLOB_READ_WRITE_TOKEN.includes("dummy")
  ) {
    try {
      await del(dataset.storageUrl);
    } catch (err) {
      console.warn("Blob cleanup skipped/failed for dataset", dataset.id, err);
    }
  }

  await db.delete(datasets).where(eq(datasets.id, dataset.id));

  return NextResponse.json({ deleted: true, id: dataset.id });
}
