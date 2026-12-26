"use server";

import { auth } from "@clerk/nextjs/server";
import { desc, eq } from "drizzle-orm";

import { getOwnedBusiness } from "@/lib/auth/get-current-user";
import { db } from "@/lib/db";
import { datasets } from "@/lib/db/schema";

export type DatasetWithColumns = {
  id: string;
  businessId: string;
  filename: string;
  status: string;
  rowCount: number | null;
  detectedDomain: string | null;
  entityName: string | null;
  errorMessage: string | null;
  uploadedAt: Date;
  columns: {
    id: string;
    columnName: string;
    detectedType: string;
    missingCount: string | null;
    missingPct: string | null;
  }[];
};

export async function getDatasetsForBusiness(
  businessId: string,
): Promise<DatasetWithColumns[]> {
  await auth.protect();
  const business = await getOwnedBusiness(businessId);
  if (!business) return [];

  const allDatasets = await db.query.datasets.findMany({
    where: eq(datasets.businessId, business.id),
    orderBy: [desc(datasets.uploadedAt)],
    with: {
      columns: true,
    },
  });

  return allDatasets.map((d) => ({
    id: d.id,
    businessId: d.businessId,
    filename: d.filename,
    status: d.status,
    rowCount: d.rowCount != null ? Number(d.rowCount) : null,
    detectedDomain: d.detectedDomain ?? null,
    entityName: d.entityName ?? null,
    errorMessage: d.errorMessage ?? null,
    uploadedAt: d.uploadedAt,
    columns: d.columns.map((c) => ({
      id: c.id,
      columnName: c.columnName,
      detectedType: c.detectedType,
      missingCount: c.missingCount,
      missingPct: c.missingPct,
    })),
  }));
}

export async function getLatestDataset(
  businessId: string,
): Promise<DatasetWithColumns | null> {
  const results = await getDatasetsForBusiness(businessId);
  return results[0] ?? null;
}
