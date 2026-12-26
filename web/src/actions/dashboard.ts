"use server";

import { auth } from "@clerk/nextjs/server";
import { and, desc, eq } from "drizzle-orm";

import { getOwnedBusiness } from "@/lib/auth/get-current-user";
import { db } from "@/lib/db";
import {
  chatMessages,
  datasets,
  insights,
  metricsSnapshots,
} from "@/lib/db/schema";

export async function getDashboardData(businessId: string, requestedDatasetId?: string) {
  await auth.protect();
  const business = await getOwnedBusiness(businessId);
  if (!business) return null;

  let targetDataset = null;
  if (requestedDatasetId) {
    targetDataset = await db.query.datasets.findFirst({
      where: and(
        eq(datasets.id, requestedDatasetId),
        eq(datasets.businessId, business.id),
      ),
    });
  }

  const latestDataset =
    targetDataset ??
    (await db.query.datasets.findFirst({
      where: eq(datasets.businessId, business.id),
      orderBy: [desc(datasets.uploadedAt)],
    }));

  if (!latestDataset) {
    return {
      business,
      dataset: null,
      snapshot: null,
      insightsList: [],
      chatHistory: [],
    };
  }

  let activeDataset = latestDataset;
  let snapshot = await db.query.metricsSnapshots.findFirst({
    where: eq(metricsSnapshots.datasetId, latestDataset.id),
    orderBy: [desc(metricsSnapshots.computedAt)],
  });

  if (!snapshot && !requestedDatasetId) {
    const latestAnalyzedDataset = await db.query.datasets.findFirst({
      where: and(eq(datasets.businessId, business.id), eq(datasets.status, "analyzed")),
      orderBy: [desc(datasets.uploadedAt)],
    });

    if (latestAnalyzedDataset) {
      const fallbackSnapshot = await db.query.metricsSnapshots.findFirst({
        where: eq(metricsSnapshots.datasetId, latestAnalyzedDataset.id),
        orderBy: [desc(metricsSnapshots.computedAt)],
      });
      if (fallbackSnapshot) {
        activeDataset = latestAnalyzedDataset;
        snapshot = fallbackSnapshot;
      }
    }
  }

  const insightsList = await db.query.insights.findMany({
    where: eq(insights.datasetId, activeDataset.id),
    orderBy: [desc(insights.createdAt)],
  });

  const chatHistory = await db.query.chatMessages.findMany({
    where: and(
      eq(chatMessages.businessId, business.id),
      eq(chatMessages.datasetId, activeDataset.id),
    ),
    orderBy: [chatMessages.createdAt],
  });

  return {
    business,
    dataset: activeDataset,
    snapshot: snapshot
      ? {
          ...snapshot,
          rawJson: snapshot.rawJson as Record<string, unknown>,
        }
      : null,
    insightsList,
    chatHistory,
  };
}
