import { auth } from "@clerk/nextjs/server";
import { NextRequest, NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/get-current-user";
import { isBusinessType } from "@/lib/constants";
import { db } from "@/lib/db";
import { businesses } from "@/lib/db/schema";

export async function POST(request: NextRequest) {
  const { isAuthenticated, userId } = await auth();
  if (!isAuthenticated || !userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: { name?: string; businessType?: string } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const name = (body.name ?? "").trim();
  if (!name || name.length > 100) {
    return NextResponse.json(
      { error: "Workspace name must be between 1 and 100 characters." },
      { status: 400 },
    );
  }

  const businessType =
    body.businessType && isBusinessType(body.businessType)
      ? body.businessType
      : "other";

  const [created] = await db
    .insert(businesses)
    .values({
      userId: user.id,
      name,
      businessType,
    })
    .returning();

  return NextResponse.json({
    id: created.id,
    name: created.name,
    businessType: created.businessType,
  });
}
