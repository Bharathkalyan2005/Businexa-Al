import { auth } from "@clerk/nextjs/server";
import { del } from "@vercel/blob";
import { eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/get-current-user";
import { db } from "@/lib/db";
import { businesses, datasets, reports } from "@/lib/db/schema";

export async function DELETE() {
  const { isAuthenticated, userId } = await auth();
  if (!isAuthenticated || !userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const userBusinesses = await db.query.businesses.findMany({
    where: eq(businesses.userId, user.id),
  });

  const bizIds = userBusinesses.map((b) => b.id);
  if (bizIds.length > 0) {
    const [userDatasets, userReports] = await Promise.all([
      db.query.datasets.findMany({
        where: inArray(datasets.businessId, bizIds),
      }),
      db.query.reports.findMany({
        where: inArray(reports.businessId, bizIds),
      }),
    ]);

    const hasBlobToken =
      Boolean(process.env.BLOB_READ_WRITE_TOKEN) &&
      !process.env.BLOB_READ_WRITE_TOKEN!.includes("dummy");

    if (hasBlobToken) {
      const urls = [
        ...userDatasets.map((d) => d.storageUrl),
        ...userReports.map((r) => r.pdfUrl),
      ].filter((u) => u.startsWith("https://"));

      await Promise.allSettled(urls.map((u) => del(u)));
    }

    // Cascade deletes datasets, columns, snapshots, insights, chat_messages, reports
    await db.delete(businesses).where(eq(businesses.userId, user.id));
  }

  return NextResponse.json({ deleted: true });
}
