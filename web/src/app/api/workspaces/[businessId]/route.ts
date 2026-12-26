import { auth } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";

import { getCurrentUser, getOwnedBusiness } from "@/lib/auth/get-current-user";
import { isBusinessType } from "@/lib/constants";
import { db } from "@/lib/db";
import { businesses } from "@/lib/db/schema";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ businessId: string }> },
) {
  const { isAuthenticated, userId } = await auth();
  if (!isAuthenticated || !userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { businessId } = await context.params;
  const business = await getOwnedBusiness(businessId, user.id);
  if (!business) {
    return NextResponse.json({ error: "Workspace not found." }, { status: 404 });
  }

  let body: { name?: string; businessType?: string } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const nextName = (body.name ?? business.name).trim();
  if (!nextName || nextName.length > 100) {
    return NextResponse.json(
      { error: "Workspace name must be between 1 and 100 characters." },
      { status: 400 },
    );
  }

  const nextType =
    body.businessType && isBusinessType(body.businessType)
      ? body.businessType
      : business.businessType;

  const [updated] = await db
    .update(businesses)
    .set({ name: nextName, businessType: nextType })
    .where(eq(businesses.id, business.id))
    .returning();

  return NextResponse.json({
    id: updated.id,
    name: updated.name,
    businessType: updated.businessType,
  });
}
