"""PDF Report generation router."""

from __future__ import annotations

import json
import logging
import re
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from slowapi import Limiter
from slowapi.util import get_remote_address

from app.config import settings
from app.db.connection import DatabasePool
from app.dependencies import get_db_pool
from app.services.reports.pdf_builder import build_pdf_report, build_pdf_report_v2

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/reports", tags=["reports"])
limiter = Limiter(key_func=get_remote_address)


class GenerateReportRequest(BaseModel):
    business_id: UUID
    dataset_id: UUID


class ReportResponse(BaseModel):
    id: str
    business_id: str
    dataset_id: str
    title: str
    pdf_url: str
    generated_at: str


def _derive_report_title(filename: str | None, spec_v2: dict | None) -> str:
    if spec_v2 and spec_v2.get("report_title"):
        return str(spec_v2["report_title"]).strip()
    if filename:
        clean = re.sub(r"\.[^/.]+$", "", filename)
        clean = re.sub(r"[-_]\d{10,}$", "", clean)
        clean = re.sub(r"[_\-]+", " ", clean).strip().title()
        if clean:
            return f"{clean} Report"
    return "Dataset Analytics Report"


async def _upload_pdf_to_blob(pdf_bytes: bytes, filename: str) -> str:
    """Upload PDF bytes to Vercel Blob and return URL, falling back to data: URL."""
    token = settings.blob_read_write_token
    if not token or "dummy" in token.lower():
        import base64
        logger.info("Blob token not configured — using data URL for local dev.")
        b64 = base64.b64encode(pdf_bytes).decode("utf-8")
        return f"data:application/pdf;base64,{b64}"

    upload_url = f"https://blob.vercel-storage.com/{filename}"
    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.put(
            upload_url,
            content=pdf_bytes,
            headers={
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/pdf",
                "x-vercel-blob-content-type": "application/pdf",
            },
        )
        if resp.status_code not in (200, 201):
            logger.warning("Blob upload failed (%s): %s", resp.status_code, resp.text[:200])
            import base64
            b64 = base64.b64encode(pdf_bytes).decode("utf-8")
            return f"data:application/pdf;base64,{b64}"

        data = resp.json()
        return data.get("url", data.get("downloadUrl", ""))


@router.post("/generate", response_model=ReportResponse)
@limiter.limit(f"{settings.rate_limit_reports}/minute")
async def generate_report_endpoint(
    request: Request,
    body: GenerateReportRequest,
    db: DatabasePool = Depends(get_db_pool),
) -> ReportResponse:
    """Generate a PDF report matching the dataset's dashboard numbers 1:1."""
    b_row = await db.fetch_one(
        "SELECT name, business_type FROM businesses WHERE id = $1",
        body.business_id,
    )
    if not b_row:
        raise HTTPException(status_code=404, detail="Business not found.")

    d_row = await db.fetch_one(
        "SELECT filename FROM datasets WHERE id = $1 AND business_id = $2",
        body.dataset_id,
        body.business_id,
    )
    if not d_row:
        raise HTTPException(status_code=404, detail="Dataset not found for this business.")
    raw_filename = d_row.get("filename")

    s_row = await db.fetch_one(
        "SELECT raw_json FROM metrics_snapshots WHERE dataset_id = $1 ORDER BY computed_at DESC LIMIT 1",
        body.dataset_id,
    )
    raw_val = s_row["raw_json"] if s_row and s_row["raw_json"] else {}
    if isinstance(raw_val, str):
        try:
            metrics = json.loads(raw_val)
        except Exception:
            metrics = {}
    elif isinstance(raw_val, dict):
        metrics = raw_val
    else:
        metrics = {}

    i_rows = await db.fetch_all(
        "SELECT insight_text FROM insights WHERE dataset_id = $1",
        body.dataset_id,
    )
    insights = [r["insight_text"] for r in i_rows]

    spec_v2 = metrics.get("dashboard_spec_v2")
    report_title = _derive_report_title(raw_filename, spec_v2 if isinstance(spec_v2, dict) else None)

    if isinstance(spec_v2, dict) and spec_v2.get("kpi_cards"):
        from app.services.reports.report_narrative import generate_report_narratives_v2

        narrative_sections = await generate_report_narratives_v2(
            report_title=report_title,
            spec_v2=spec_v2,
            insights=insights,
        )
        pdf_bytes = build_pdf_report_v2(
            report_title=report_title,
            workspace_name=b_row["name"],
            filename=raw_filename or "dataset.csv",
            spec_v2=spec_v2,
            insights=insights,
            narrative_sections=narrative_sections,
        )
    else:
        col_rows = await db.fetch_all(
            "SELECT column_name FROM dataset_columns WHERE dataset_id = $1",
            body.dataset_id,
        )
        col_names = [r["column_name"] for r in col_rows] if col_rows else []

        from app.services.analytics.dashboard_spec import (
            _DOMAIN_DISPLAY,
            _resolve_effective_name,
            detect_dataset_domain,
        )
        from app.services.reports.report_narrative import generate_report_narratives

        spec = metrics.get("dashboard_spec") or {}
        domain = spec.get("domain") or metrics.get("domain")
        if not domain:
            domain = detect_dataset_domain(b_row["business_type"], raw_filename, col_names)
        domain_display = _DOMAIN_DISPLAY.get(domain) or domain.replace("_", " ").title()
        effective_name = _resolve_effective_name(
            business_name=b_row["name"],
            business_type=b_row["business_type"],
            domain=domain,
            filename=raw_filename,
        )
        narrative_sections = await generate_report_narratives(
            business_name=effective_name,
            business_type=b_row["business_type"],
            metrics=metrics,
            insights=insights,
            domain=domain,
            domain_display=domain_display,
        )
        pdf_bytes = build_pdf_report(
            business_name=effective_name,
            business_type=domain_display,
            metrics=metrics,
            insights=insights,
            narrative_sections=narrative_sections,
            domain=domain,
            domain_display=domain_display,
            kpi_cards=spec.get("kpi_cards", []),
            report_title=report_title,
        )

    slug = re.sub(r"[^a-z0-9]+", "-", report_title.lower()).strip("-") or "dataset-report"
    pdf_filename = f"reports/{body.business_id}/{slug}-{str(body.dataset_id)[:8]}.pdf"
    pdf_url = await _upload_pdf_to_blob(pdf_bytes, pdf_filename)

    row = await db.fetch_one(
        "INSERT INTO reports (business_id, dataset_id, title, pdf_url) VALUES ($1, $2, $3, $4) "
        "RETURNING id, generated_at",
        body.business_id,
        body.dataset_id,
        report_title,
        pdf_url,
    )

    return ReportResponse(
        id=str(row["id"]),
        business_id=str(body.business_id),
        dataset_id=str(body.dataset_id),
        title=report_title,
        pdf_url=pdf_url,
        generated_at=str(row["generated_at"]),
    )


@router.get("", response_model=list[ReportResponse])
async def list_reports(
    business_id: UUID,
    db: DatabasePool = Depends(get_db_pool),
) -> list[ReportResponse]:
    """List past generated reports for a business."""
    rows = await db.fetch_all(
        "SELECT id, business_id, dataset_id, title, pdf_url, generated_at "
        "FROM reports WHERE business_id = $1 ORDER BY generated_at DESC",
        business_id,
    )
    return [
        ReportResponse(
            id=str(r["id"]),
            business_id=str(r["business_id"]),
            dataset_id=str(r["dataset_id"]),
            title=r.get("title") or "Dataset Analytics Report",
            pdf_url=r["pdf_url"],
            generated_at=str(r["generated_at"]),
        )
        for r in rows
    ]


@router.get("/{report_id}/pdf")
async def get_report_pdf(
    report_id: UUID,
    db: DatabasePool = Depends(get_db_pool),
):
    """Retrieve raw PDF bytes for a report."""
    import base64
    from fastapi import Response
    from fastapi.responses import RedirectResponse

    row = await db.fetch_one("SELECT pdf_url FROM reports WHERE id = $1", report_id)
    if not row:
        raise HTTPException(status_code=404, detail="Report not found.")

    pdf_url = row["pdf_url"]
    if pdf_url.startswith("data:application/pdf;base64,"):
        b64_data = pdf_url.split(",", 1)[1]
        pdf_bytes = base64.b64decode(b64_data)
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f"inline; filename=report-{report_id}.pdf"},
        )

    return RedirectResponse(url=pdf_url)
