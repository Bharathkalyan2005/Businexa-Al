import { auth, currentUser } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";

import { db } from "@/lib/db";
import { businesses, datasets, reports, users, type Business, type User } from "@/lib/db/schema";

export async function getCurrentUser(): Promise<User | null> {
  const { isAuthenticated, userId } = await auth();
  if (!isAuthenticated || !userId) {
    return null;
  }

  const existing = await db.query.users.findFirst({
    where: eq(users.clerkId, userId),
  });

  const clerkUser = await currentUser();
  if (!clerkUser) {
    return existing ?? null;
  }

  const email =
    clerkUser.emailAddresses.find((e) => e.id === clerkUser.primaryEmailAddressId)
      ?.emailAddress ?? clerkUser.emailAddresses[0]?.emailAddress;
  if (!email) {
    return existing ?? null;
  }

  const name =
    [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ") ||
    clerkUser.username ||
    null;

  if (existing) {
    if (existing.email !== email || existing.name !== name) {
      const [updated] = await db
        .update(users)
        .set({ email, name })
        .where(eq(users.id, existing.id))
        .returning();
      return updated;
    }
    return existing;
  }

  const [upserted] = await db
    .insert(users)
    .values({
      clerkId: userId,
      email,
      name,
    })
    .onConflictDoUpdate({
      target: users.clerkId,
      set: { email, name },
    })
    .returning();

  return upserted;
}

export async function requireCurrentUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) {
    throw new Error("Unauthorized");
  }
  return user;
}

export async function getOwnedBusiness(
  businessId: string,
  userId?: string,
): Promise<Business | null> {
  const ownerId = userId ?? (await getCurrentUser())?.id;
  if (!ownerId) return null;

  const business = await db.query.businesses.findFirst({
    where: and(eq(businesses.id, businessId), eq(businesses.userId, ownerId)),
  });

  return business ?? null;
}

export async function getOwnedDataset(datasetId: string, userId?: string) {
  const ownerId = userId ?? (await getCurrentUser())?.id;
  if (!ownerId) return null;

  const dataset = await db.query.datasets.findFirst({
    where: eq(datasets.id, datasetId),
    with: {
      business: true,
    },
  });

  if (!dataset || dataset.business.userId !== ownerId) {
    return null;
  }

  return dataset;
}

export async function getOwnedReport(reportId: string, userId?: string) {
  const ownerId = userId ?? (await getCurrentUser())?.id;
  if (!ownerId) return null;

  const report = await db.query.reports.findFirst({
    where: eq(reports.id, reportId),
    with: {
      business: true,
      dataset: true,
    },
  });

  if (!report || report.business.userId !== ownerId) {
    return null;
  }

  return report;
}
