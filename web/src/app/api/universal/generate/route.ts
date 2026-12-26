import { auth } from "@clerk/nextjs/server";
import { NextRequest, NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/get-current-user";
import { getPythonApiConfig } from "@/lib/api/python-client";
import { checkRateLimit } from "@/lib/security/rate-limit";

const ALLOWED_EXTENSIONS = new Set([".csv", ".xlsx"]);
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

export async function POST(request: NextRequest) {
  const { isAuthenticated, userId } = await auth();
  if (!isAuthenticated || !userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rl = checkRateLimit(`universal:${user.id}`, 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please wait a moment and try again." },
      {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSeconds) },
      },
    );
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file") as File | null;
    if (!file) {
      return NextResponse.json({ error: "File is required." }, { status: 400 });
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

    const { baseUrl, apiKey } = getPythonApiConfig();
    const upstreamForm = new FormData();
    upstreamForm.append("file", file);

    const res = await fetch(`${baseUrl}/universal/generate`, {
      method: "POST",
      headers: {
        "X-Internal-Key": apiKey,
        "X-Internal-Api-Key": apiKey,
      },
      body: upstreamForm,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        { error: (data as { detail?: string }).detail ?? `Upstream error (${res.status})` },
        { status: res.status },
      );
    }

    return NextResponse.json(data);
  } catch (error) {
    console.error("[Universal Proxy] Error:", error);
    return NextResponse.json(
      { error: "Could not analyze this file right now. Please try again." },
      { status: 500 },
    );
  }
}
