import { auth } from "@clerk/nextjs/server";
import { NextRequest, NextResponse } from "next/server";

import { getCurrentUser, getOwnedReport } from "@/lib/auth/get-current-user";
import { getPythonApiConfig } from "@/lib/api/python-client";

export async function GET(
  request: NextRequest,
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
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }

  const isDownload = request.nextUrl.searchParams.get("download") === "1";
  const safeBaseName = (report.title || report.dataset?.filename || `Businexa_Report_${report.id.slice(0, 8)}`)
    .replace(/\.[^/.]+$/, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_");
  const disposition = isDownload
    ? `attachment; filename="${safeBaseName}.pdf"`
    : `inline; filename="${safeBaseName}.pdf"`;

  const pdfUrl = report.pdfUrl;
  let pdfBytes: ArrayBuffer;

  if (pdfUrl.startsWith("data:application/pdf;base64,")) {
    const b64 = pdfUrl.split(",", 1)[1] ?? "";
    const buf = Buffer.from(b64, "base64");
    pdfBytes = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  } else {
    try {
      const upstream = await fetch(pdfUrl);
      if (upstream.ok) {
        pdfBytes = await upstream.arrayBuffer();
      } else {
        const { baseUrl, apiKey } = getPythonApiConfig();
        const fallback = await fetch(`${baseUrl}/reports/${report.id}/pdf`, {
          headers: {
            "X-Internal-Key": apiKey,
            "X-Internal-Api-Key": apiKey,
          },
        });
        if (!fallback.ok) {
          return NextResponse.json({ error: "PDF not available" }, { status: 404 });
        }
        pdfBytes = await fallback.arrayBuffer();
      }
    } catch {
      return NextResponse.json({ error: "Failed to load PDF" }, { status: 502 });
    }
  }

  return new NextResponse(pdfBytes, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": disposition,
      "Cache-Control": "private, no-store",
    },
  });
}
