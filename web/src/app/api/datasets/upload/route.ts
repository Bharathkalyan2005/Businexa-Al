/**
 * API Route: POST /api/datasets/upload
 *
 * Step 1 of Upload Flow:
 * Validates file & business ownership, stores file, creates dataset row,
 * and calls Python /understand to detect column types/roles/units + AI domain proposal.
 * Returns status "profiled" for user confirmation before building the dashboard.
 */

import { auth } from "@clerk/nextjs/server";
import { put } from "@vercel/blob";
import { and, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";

import { understandDataset } from "@/lib/api/python-client";
import { getCurrentUser } from "@/lib/auth/get-current-user";
import { db } from "@/lib/db";
import { businesses, datasets } from "@/lib/db/schema";
import { checkRateLimit } from "@/lib/security/rate-limit";

const ALLOWED_EXTENSIONS = new Set([".csv", ".xlsx"]);
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

export async function POST(request: NextRequest) {
  try {
    const { isAuthenticated, userId } = await auth();
    if (!isAuthenticated || !userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rl = checkRateLimit(`upload:${user.id}`, 15, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many uploads. Please wait a minute and try again." },
        {
          status: 429,
          headers: { "Retry-After": String(rl.retryAfterSeconds) },
        },
      );
    }

    const formData = await request.formData();
    const file = formData.get("file") as File | null;
    const businessId = formData.get("businessId") as string | null;

    if (!file || !businessId) {
      return NextResponse.json(
        { error: "File and businessId are required." },
        { status: 400 },
      );
    }

    const business = await db.query.businesses.findFirst({
      where: and(eq(businesses.id, businessId), eq(businesses.userId, user.id)),
    });

    if (!business) {
      return NextResponse.json(
        { error: "Workspace not found." },
        { status: 404 },
      );
    }

    const fileName = file.name.toLowerCase();
    const dotIndex = fileName.lastIndexOf(".");
    const extension = dotIndex >= 0 ? fileName.substring(dotIndex) : "";

    if (!ALLOWED_EXTENSIONS.has(extension)) {
      return NextResponse.json(
        { error: "Only .csv and .xlsx files are supported." },
        { status: 400 },
      );
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: "File size exceeds the 10 MB limit." },
        { status: 400 },
      );
    }

    let fileUrl = "";
    try {
      if (
        process.env.BLOB_READ_WRITE_TOKEN &&
        !process.env.BLOB_READ_WRITE_TOKEN.includes("dummy")
      ) {
        const blob = await put(`datasets/${businessId}/${Date.now()}-${file.name}`, file, {
          access: "public",
        });
        fileUrl = blob.url;
      } else {
        const buffer = await file.arrayBuffer();
        const base64 = Buffer.from(buffer).toString("base64");
        fileUrl = `data:${file.type || "text/csv"};base64,${base64}`;
      }
    } catch {
      const buffer = await file.arrayBuffer();
      const base64 = Buffer.from(buffer).toString("base64");
      fileUrl = `data:${file.type || "text/csv"};base64,${base64}`;
    }

    const [dataset] = await db
      .insert(datasets)
      .values({
        businessId,
        filename: file.name,
        storageUrl: fileUrl,
        status: "uploaded",
      })
      .returning();

    try {
      const understood = await understandDataset(dataset.id, fileUrl);

      return NextResponse.json({
        dataset: {
          id: dataset.id,
          filename: dataset.filename,
          status: understood.status,
        },
        profile: understood.profile,
        understanding: understood.understanding,
      });
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : "Could not read file.";
      console.error(`[Upload Flow] Understanding error for dataset ${dataset.id}:`, error);

      await db
        .update(datasets)
        .set({ status: "failed", errorMessage: errorMsg })
        .where(eq(datasets.id, dataset.id));

      return NextResponse.json(
        {
          error: errorMsg,
          dataset: {
            id: dataset.id,
            filename: dataset.filename,
            status: "failed",
          },
        },
        { status: 422 },
      );
    }
  } catch (error) {
    console.error("[Upload Flow] Upload error:", error);
    return NextResponse.json(
      { error: "An unexpected error occurred during upload." },
      { status: 500 },
    );
  }
}
