import { auth } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";

import { getPythonApiConfig } from "@/lib/api/python-client";
import {
  getCurrentUser,
  getOwnedBusiness,
  getOwnedDataset,
} from "@/lib/auth/get-current-user";
import { db } from "@/lib/db";
import { chatMessages } from "@/lib/db/schema";
import { checkRateLimit } from "@/lib/security/rate-limit";

export async function POST(request: NextRequest) {
  const { isAuthenticated, userId } = await auth();
  if (!isAuthenticated || !userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rl = checkRateLimit(`chat:${user.id}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many messages. Please wait a moment before asking again." },
      {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSeconds) },
      },
    );
  }

  let body: { businessId?: string; datasetId?: string; question?: string } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const businessId = body.businessId;
  const datasetId = body.datasetId;
  const question = (body.question ?? "").trim();

  if (!businessId || !datasetId || !question) {
    return NextResponse.json(
      { error: "businessId, datasetId, and question are required." },
      { status: 400 },
    );
  }

  const business = await getOwnedBusiness(businessId, user.id);
  if (!business) {
    return NextResponse.json({ error: "Workspace not found." }, { status: 404 });
  }

  const dataset = await getOwnedDataset(datasetId, user.id);
  if (!dataset || dataset.businessId !== business.id) {
    return NextResponse.json({ error: "Dataset not found." }, { status: 404 });
  }

  try {
    const { baseUrl, apiKey } = getPythonApiConfig();
    const upstream = await fetch(`${baseUrl}/ai/chat/stream`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Internal-Key": apiKey,
        "X-Internal-Api-Key": apiKey,
      },
      body: JSON.stringify({
        business_id: business.id,
        dataset_id: dataset.id,
        question,
      }),
    });

    if (!upstream.ok || !upstream.body) {
      const errBody = await upstream.text().catch(() => "");
      return NextResponse.json(
        { error: errBody || "AI chat service is temporarily unavailable." },
        { status: upstream.status >= 400 ? upstream.status : 502 },
      );
    }

    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
      },
    });
  } catch (err) {
    console.error("[Chat Proxy] Error:", err);
    return NextResponse.json(
      { error: "Could not reach the analytics chat service. Please try again." },
      { status: 502 },
    );
  }
}

export async function DELETE(request: NextRequest) {
  const { isAuthenticated, userId } = await auth();
  if (!isAuthenticated || !userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const datasetId = request.nextUrl.searchParams.get("datasetId");
  if (!datasetId) {
    return NextResponse.json({ error: "datasetId is required." }, { status: 400 });
  }

  const dataset = await getOwnedDataset(datasetId, user.id);
  if (!dataset) {
    return NextResponse.json({ error: "Dataset not found." }, { status: 404 });
  }

  await db
    .delete(chatMessages)
    .where(
      and(
        eq(chatMessages.businessId, dataset.businessId),
        eq(chatMessages.datasetId, dataset.id),
      ),
    );

  return NextResponse.json({ cleared: true });
}
