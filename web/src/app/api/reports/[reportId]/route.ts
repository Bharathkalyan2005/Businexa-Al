import { auth } from "@clerk/nextjs/server";
import { del } from "@vercel/blob";
import { desc, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";

import { getCurrentUser, getOwnedReport } from "@/lib/auth/get-current-user";
import { db } from "@/lib/db";
import { insights, metricsSnapshots, reports } from "@/lib/db/schema";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ reportId: string }> },
) {
  const { isAuthenticated, userId } = await auth();
  if (!isAuthenticated || !userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { reportId } = await context.params;
  const report = await getOwnedReport(reportId, user.id);
  if (!report) {
    return NextResponse.json({ error: "Report not found." }, { status: 404 });
  }

  const [snapshot, insightsList] = await Promise.all([
    db.query.metricsSnapshots.findFirst({
      where: eq(metricsSnapshots.datasetId, report.datasetId),
      orderBy: [desc(metricsSnapshots.computedAt)],
    }),
    db.query.insights.findMany({
      where: eq(insights.datasetId, report.datasetId),
      orderBy: [desc(insights.createdAt)],
    }),
  ]);

  const rawJson = (snapshot?.rawJson ?? {}) as Record<string, unknown>;
  const specV2 = rawJson.dashboard_spec_v2 ?? null;

  const displayTitle =
    report.title ||
    (report.dataset?.filename
      ? `${report.dataset.filename.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " ")} Report`
      : "Dataset Report");

  return NextResponse.json({
    id: report.id,
    title: displayTitle,
    generatedAt: report.generatedAt,
    filename: report.dataset?.filename ?? "dataset.csv",
    pdfUrl: `/api/reports/${report.id}/pdf`,
    downloadUrl: `/api/reports/${report.id}/pdf?download=1`,
    specV2,
    insights: insightsList.map((i) => ({
      id: i.id,
      text: i.insightText,
      category: i.category,
    })),
  });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ reportId: string }> },
) {
  const { isAuthenticated, userId } = await auth();
  if (!isAuthenticated || !userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { reportId } = await context.params;
  const report = await getOwnedReport(reportId, user.id);
  if (!report) {
    return NextResponse.json({ error: "Report not found." }, { status: 404 });
  }

  if (
    report.pdfUrl.startsWith("https://") &&
    process.env.BLOB_READ_WRITE_TOKEN &&
    !process.env.BLOB_READ_WRITE_TOKEN.includes("dummy")
  ) {
    try {
      await del(report.pdfUrl);
    } catch (err) {
      console.warn("Blob cleanup skipped for report", report.id, err);
    }
  }

  await db.delete(reports).where(eq(reports.id, report.id));

  return NextResponse.json({ deleted: true, id: report.id });
}
