"use server";

import { auth } from "@clerk/nextjs/server";
import { and, desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { generatePdfReport as apiGeneratePdfReport } from "@/lib/api/python-client";
import { getCurrentUser, getOwnedBusiness } from "@/lib/auth/get-current-user";
import { db } from "@/lib/db";
import { datasets, reports } from "@/lib/db/schema";
import { checkRateLimit } from "@/lib/security/rate-limit";

export async function getReportsForBusiness(businessId: string) {
  await auth.protect();
  const business = await getOwnedBusiness(businessId);
  if (!business) return [];

  const rows = await db.query.reports.findMany({
    where: eq(reports.businessId, business.id),
    orderBy: [desc(reports.generatedAt)],
    with: {
      dataset: true,
    },
  });

  return rows.map((r) => ({
    id: r.id,
    businessId: r.businessId,
    datasetId: r.datasetId,
    title: r.title,
    generatedAt: r.generatedAt,
    dataset: r.dataset
      ? {
          id: r.dataset.id,
          filename: r.dataset.filename,
          detectedDomain: r.dataset.detectedDomain,
        }
      : null,
  }));
}

export async function triggerReportGeneration(
  businessId: string,
  datasetId?: string,
) {
  await auth.protect();
  const user = await getCurrentUser();
  if (!user) return { error: "Unauthorized" };

  const business = await getOwnedBusiness(businessId, user.id);
  if (!business) return { error: "Business not found" };

  const rl = checkRateLimit(`reports:${user.id}`, 8, 60_000);
  if (!rl.allowed) {
    return { error: "Too many report requests. Please wait a minute and try again." };
  }

  const targetDataset = datasetId
    ? await db.query.datasets.findFirst({
        where: and(
          eq(datasets.id, datasetId),
          eq(datasets.businessId, business.id),
        ),
      })
    : await db.query.datasets.findFirst({
        where: and(
          eq(datasets.businessId, business.id),
          eq(datasets.status, "analyzed"),
        ),
        orderBy: [desc(datasets.uploadedAt)],
      });

  if (!targetDataset) {
    return { error: "No analyzed dataset found. Build a dashboard first." };
  }

  try {
    const res = await apiGeneratePdfReport(business.id, targetDataset.id);
    revalidatePath(`/dashboard/${business.id}/reports`);
    return { success: true, reportId: res.id, title: res.title };
  } catch (error) {
    console.error("Report generation error:", error);
    return { error: error instanceof Error ? error.message : "Failed to generate PDF report" };
  }
}
