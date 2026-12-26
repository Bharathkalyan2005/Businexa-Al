"""Dataset routers — profile, clean, analyze, status."""

from __future__ import annotations

import json
import logging
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from app.db.connection import DatabasePool
from app.db.repositories import DatasetRepository
from app.dependencies import get_db_pool
from app.models.requests import AnalyzeRequest, ProfileRequest
from app.models.responses import DatasetStatusResponse, ProfilingResult
from app.services.analytics.ai_insights import generate_ai_insights
from app.services.analytics.dashboard_spec import generate_dashboard_spec
from app.services.analytics.engine import run_full_analysis
from app.services.blob import download_and_parse
from app.services.cleaning import clean_dataframe
from app.services.profiling import profile_dataframe
from app.services.understanding.ai_understand import understand_dataset_with_ai
from app.services.understanding.dashboard_builder import (
    apply_dashboard_filters,
    build_dashboard_from_understanding,
)
from app.services.understanding.profiler import profile_for_understanding

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/datasets", tags=["datasets"])


@router.post("/{dataset_id}/profile", response_model=ProfilingResult)
async def profile_dataset(
    dataset_id: UUID,
    body: ProfileRequest,
    db: DatabasePool = Depends(get_db_pool),
) -> ProfilingResult:
    """Download the file from Blob storage, profile it, and store column metadata."""
    repo = DatasetRepository(db)

    dataset = await repo.get_dataset(dataset_id)
    if dataset is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Dataset {dataset_id} not found.",
        )

    await repo.update_status(dataset_id, "profiling")

    try:
        df = await download_and_parse(str(body.blob_url))
        result = profile_dataframe(df, business_type=body.business_type)
        await repo.insert_columns(dataset_id, result["columns"])
        await repo.update_status(dataset_id, "profiled")

        return ProfilingResult(
            dataset_id=str(dataset_id),
            row_count=result["row_count"],
            duplicate_count=result["duplicate_count"],
            columns=result["columns"],
            quality_score=result["quality_score"],
            role_mapping=result["role_mapping"],
            dashboard_viable=result["dashboard_viable"],
            dashboard_error=result["dashboard_error"],
            excluded_columns=result["excluded_columns"],
            pipeline_log=result["pipeline_log"],
            ui_confirmations=result.get("ui_confirmations", []),
        )

    except ValueError as exc:
        await repo.update_status(dataset_id, "failed")
        logger.warning("Profiling failed for dataset %s: %s", dataset_id, exc)
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        await repo.update_status(dataset_id, "failed")
        logger.exception("Unexpected error profiling dataset %s", dataset_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="An unexpected error occurred while profiling the dataset.",
        ) from exc


@router.post("/{dataset_id}/clean")
async def clean_dataset_endpoint(
    dataset_id: UUID,
    body: ProfileRequest,
    db: DatabasePool = Depends(get_db_pool),
):
    """Clean the dataset: remove duplicates, impute missing values, normalize numbers."""
    repo = DatasetRepository(db)
    dataset = await repo.get_dataset(dataset_id)
    if dataset is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Dataset {dataset_id} not found.",
        )

    await repo.update_status(dataset_id, "cleaning")

    try:
        df = await download_and_parse(str(body.blob_url))
        clean_result = clean_dataframe(df)
        await repo.update_status(dataset_id, "cleaned")

        return {
            "dataset_id": str(dataset_id),
            "status": "cleaned",
            "summary": clean_result["summary"],
        }
    except Exception as exc:
        await repo.update_status(dataset_id, "failed")
        logger.exception("Cleaning failed for dataset %s", dataset_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(exc),
        ) from exc


@router.post("/{dataset_id}/analyze")
async def analyze_dataset_endpoint(
    dataset_id: UUID,
    body: AnalyzeRequest,
    db: DatabasePool = Depends(get_db_pool),
):
    """Clean and analyze the dataset: computes KPIs and deterministic insights."""
    repo = DatasetRepository(db)
    dataset = await repo.get_dataset(dataset_id)
    if dataset is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Dataset {dataset_id} not found.",
        )

    await repo.update_status(dataset_id, "analyzing")

    try:
        df = await download_and_parse(str(body.blob_url))

        # Profile first to get auto-detected role mapping
        profile_result = profile_dataframe(df, business_type=body.business_type)
        auto_role_mapping = profile_result["role_mapping"]

        # Clean using the detected (or user-confirmed) role mapping so that
        # date and numeric columns are correctly parsed/coerced by role.
        effective_mapping = dict(auto_role_mapping)
        if body.column_mapping:
            from app.services.column_roles import merge_role_mapping
            effective_mapping = merge_role_mapping(auto_role_mapping, body.column_mapping)

        clean_result = clean_dataframe(df, role_mapping=effective_mapping)
        cleaned_df = clean_result["cleaned_df"]

        raw_filename = dataset.get("filename") if isinstance(dataset, dict) else getattr(dataset, "filename", None)
        all_cols = list(cleaned_df.columns)
        from app.services.analytics.dashboard_spec import detect_dataset_domain
        pre_domain = detect_dataset_domain(body.business_type, raw_filename, all_cols)

        analysis = run_full_analysis(
            cleaned_df,
            body.business_type,
            role_mapping=body.column_mapping,
            auto_role_mapping=auto_role_mapping,
            domain=pre_domain,
        )
        metrics = analysis["metrics"]
        insights = analysis["insights"]

        # ── Generate adaptive per-dataset dashboard spec (LLM → fallback) ──
        biz_name = "Business"
        biz_type = body.business_type
        dashboard_spec = None
        try:
            business_row = await db.fetch_one(
                "SELECT name, business_type FROM businesses WHERE id = ("
                "SELECT business_id FROM datasets WHERE id = $1)",
                dataset_id,
            )
            if business_row:
                biz_name = business_row["name"]
                biz_type = business_row["business_type"] or body.business_type

            raw_filename = dataset.get("filename") if isinstance(dataset, dict) else getattr(dataset, "filename", None)
            all_cols = list(cleaned_df.columns)

            dashboard_spec = await generate_dashboard_spec(
                biz_name,
                biz_type,
                metrics,
                filename=raw_filename,
                columns=all_cols,
            )
            metrics["dashboard_spec"] = dashboard_spec
            if dashboard_spec and "domain" in dashboard_spec:
                metrics["domain"] = dashboard_spec["domain"]
        except Exception as spec_exc:
            logger.warning("Dashboard spec generation failed: %s", spec_exc)
            metrics["dashboard_spec"] = None

        # ── Generate grounded Stage 2 AI insights (LLM citing Stage 1 verified metrics only) ──
        try:
            import re
            from app.services.analytics.dashboard_spec import _DOMAIN_DISPLAY, COMMERCE_DOMAINS
            spec_domain = dashboard_spec.get("domain") if isinstance(dashboard_spec, dict) else None
            spec_display = _DOMAIN_DISPLAY.get(spec_domain) if spec_domain else None

            # Resolve effective business/entity name so non-commerce data doesn't inherit a mismatched coffee shop name
            effective_biz_name = biz_name
            if spec_domain and spec_domain not in COMMERCE_DOMAINS and biz_type in COMMERCE_DOMAINS:
                if raw_filename:
                    clean_name = re.sub(r"[-_]\d+(\.\w+)?$", "", raw_filename)
                    clean_name = re.sub(r"\.\w+$", "", clean_name).replace("_", " ").strip()
                    effective_biz_name = clean_name if len(clean_name) >= 3 else (spec_display or "Organization")
                else:
                    effective_biz_name = spec_display or "Organization"

            ai_insights = await generate_ai_insights(
                effective_biz_name,
                biz_type,
                metrics,
                domain=spec_domain,
                domain_display=spec_display,
            )
            if ai_insights:
                insights = ai_insights
        except Exception as ins_exc:
            logger.warning("AI Insights generation failed (%s), keeping deterministic insights", ins_exc)

        snapshot_id = await repo.insert_metrics_snapshot(dataset_id, metrics)
        await repo.insert_insights(dataset_id, insights)
        await repo.update_status(dataset_id, "analyzed")

        return {
            "dataset_id": str(dataset_id),
            "snapshot_id": str(snapshot_id),
            "status": "analyzed",
            "metrics": metrics,
            "insights": insights,
            "cleaning_summary": clean_result["summary"],
            "role_mapping": effective_mapping,
        }
    except Exception as exc:
        await repo.update_status(dataset_id, "failed")
        logger.exception("Analysis failed for dataset %s", dataset_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=str(exc),
        ) from exc


@router.get("/{dataset_id}/status", response_model=DatasetStatusResponse)
async def get_dataset_status(
    dataset_id: UUID,
    db: DatabasePool = Depends(get_db_pool),
) -> DatasetStatusResponse:
    """Poll the current status of a dataset."""
    repo = DatasetRepository(db)
    dataset = await repo.get_dataset(dataset_id)

    if dataset is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Dataset {dataset_id} not found.",
        )

    return DatasetStatusResponse(
        dataset_id=str(dataset_id),
        status=dataset["status"],
    )


class UnderstandRequest(BaseModel):
    blob_url: str


class BuildDashboardRequest(BaseModel):
    blob_url: str
    overrides: dict[str, Any] | None = None


class FilterDashboardRequest(BaseModel):
    blob_url: str
    date_from: str | None = None
    date_to: str | None = None
    category_filters: dict[str, str] | None = None


def _map_unit_to_db_column_type(unit: str, col_type: str) -> str:
    if unit == "currency":
        return "currency"
    if unit == "date" or col_type == "datetime":
        return "date"
    if unit in ("count", "percent", "rating"):
        return "numeric"
    if unit == "category" or col_type in ("categorical", "boolean"):
        return "categorical"
    if unit in ("text", "id"):
        return "text"
    return "unknown"


@router.post("/{dataset_id}/understand")
async def understand_dataset_endpoint(
    dataset_id: UUID,
    body: UnderstandRequest,
    db: DatabasePool = Depends(get_db_pool),
):
    """Step 1 + Step 2: Profile columns/units with PII masking, then propose AI understanding."""
    repo = DatasetRepository(db)
    dataset = await repo.get_dataset(dataset_id)
    if dataset is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Dataset {dataset_id} not found.",
        )

    await repo.update_status(dataset_id, "profiling")
    try:
        df = await download_and_parse(str(body.blob_url))
        filename = str(dataset.get("filename") or "dataset.csv")
        profile = profile_for_understanding(df, filename=filename)
        understanding = (await understand_dataset_with_ai(profile)).model_dump()

        db_cols = [
            {
                "column_name": c["column_name"],
                "detected_type": _map_unit_to_db_column_type(c["unit"], c["type"]),
                "missing_count": c["missing_count"],
                "missing_pct": c["missing_pct"],
            }
            for c in profile["columns"]
        ]
        await repo.insert_columns(dataset_id, db_cols)
        await repo.save_understanding(
            dataset_id,
            row_count=profile["row_count"],
            detected_domain=understanding["domain_label"],
            entity_name=understanding["entity_name"],
            profile_json={"profile": profile, "understanding": understanding},
        )
        await repo.update_status(dataset_id, "profiled")

        return {
            "dataset_id": str(dataset_id),
            "status": "profiled",
            "profile": profile,
            "understanding": understanding,
        }
    except ValueError as exc:
        await repo.update_status(dataset_id, "failed", error_message=str(exc))
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    except Exception as exc:
        await repo.update_status(dataset_id, "failed", error_message="Could not inspect this file.")
        logger.exception("Understanding failed for dataset %s", dataset_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to analyze file structure.",
        ) from exc


@router.post("/{dataset_id}/build")
async def build_dataset_dashboard_endpoint(
    dataset_id: UUID,
    body: BuildDashboardRequest,
    db: DatabasePool = Depends(get_db_pool),
):
    """Build deterministic dashboard after user confirms/edits understanding."""
    repo = DatasetRepository(db)
    dataset = await repo.get_dataset(dataset_id)
    if dataset is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Dataset {dataset_id} not found.",
        )

    await repo.update_status(dataset_id, "analyzing")
    try:
        df = await download_and_parse(str(body.blob_url))
        filename = str(dataset.get("filename") or "dataset.csv")

        stored_raw = dataset.get("profile_json")
        if isinstance(stored_raw, str):
            stored_json = json.loads(stored_raw)
        elif isinstance(stored_raw, dict):
            stored_json = stored_raw
        else:
            stored_json = {}

        profile = stored_json.get("profile")
        understanding = stored_json.get("understanding")

        if not profile or not understanding:
            profile = profile_for_understanding(df, filename=filename)
            understanding = (await understand_dataset_with_ai(profile)).model_dump()

        built = await build_dashboard_from_understanding(
            df,
            profile,
            understanding,
            overrides=body.overrides,
        )

        # Clean prior snapshots/insights on rebuild/retry
        await db.execute("DELETE FROM metrics_snapshots WHERE dataset_id = $1", dataset_id)
        await db.execute("DELETE FROM insights WHERE dataset_id = $1", dataset_id)

        snapshot_id = await repo.insert_metrics_snapshot(dataset_id, built["metrics"])
        await repo.insert_insights(dataset_id, built["insights"])

        spec_v2 = built["dashboard_spec_v2"]
        await repo.save_build_metadata(
            dataset_id,
            detected_domain=spec_v2["domain_label"],
            entity_name=spec_v2["entity_name"],
            overrides=body.overrides,
        )
        await repo.update_status(dataset_id, "analyzed")

        return {
            "dataset_id": str(dataset_id),
            "snapshot_id": str(snapshot_id),
            "status": "analyzed",
            "dashboard_spec_v2": spec_v2,
            "insights": built["insights"],
        }
    except ValueError as exc:
        await repo.update_status(dataset_id, "failed", error_message=str(exc))
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    except Exception as exc:
        await repo.update_status(dataset_id, "failed", error_message="Could not build dashboard.")
        logger.exception("Dashboard build failed for dataset %s", dataset_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to build dashboard from dataset.",
        ) from exc


@router.post("/{dataset_id}/filter")
async def filter_dataset_dashboard_endpoint(
    dataset_id: UUID,
    body: FilterDashboardRequest,
    db: DatabasePool = Depends(get_db_pool),
):
    """Apply date/category filters deterministically in Python and return updated dashboard."""
    repo = DatasetRepository(db)
    dataset = await repo.get_dataset(dataset_id)
    if dataset is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Dataset {dataset_id} not found.",
        )

    try:
        df = await download_and_parse(str(body.blob_url))
        filename = str(dataset.get("filename") or "dataset.csv")

        stored_raw = dataset.get("profile_json")
        stored_json = json.loads(stored_raw) if isinstance(stored_raw, str) else (stored_raw or {})
        overrides_raw = dataset.get("column_overrides_json")
        overrides = json.loads(overrides_raw) if isinstance(overrides_raw, str) else overrides_raw

        profile = stored_json.get("profile") or profile_for_understanding(df, filename=filename)
        understanding = stored_json.get("understanding") or (await understand_dataset_with_ai(profile)).model_dump()

        # Preserve full-dataset filter options so dropdowns don't shrink when filtered
        full_built = await build_dashboard_from_understanding(
            df, profile, understanding, overrides=overrides, skip_ai_insights=True
        )
        full_filter_opts = full_built["dashboard_spec_v2"]["filters"]
        date_col = full_filter_opts.get("date_column")

        filtered_df = apply_dashboard_filters(
            df,
            date_column=date_col,
            date_from=body.date_from,
            date_to=body.date_to,
            category_filters=body.category_filters,
        )

        if filtered_df.empty:
            empty_spec = dict(full_built["dashboard_spec_v2"])
            empty_spec["row_count"] = 0
            empty_spec["kpi_cards"] = []
            empty_spec["charts"] = []
            empty_spec["health_score"] = None
            empty_spec["preview_rows"] = []
            return {
                "dataset_id": str(dataset_id),
                "dashboard_spec_v2": empty_spec,
                "insights": [],
                "empty_filtered": True,
            }

        filtered_built = await build_dashboard_from_understanding(
            filtered_df,
            profile,
            understanding,
            overrides=overrides,
            skip_ai_insights=True,
            full_filter_options=full_filter_opts,
        )

        return {
            "dataset_id": str(dataset_id),
            "dashboard_spec_v2": filtered_built["dashboard_spec_v2"],
            "insights": filtered_built["insights"],
            "empty_filtered": False,
        }
    except Exception as exc:
        logger.exception("Filtering failed for dataset %s", dataset_id)
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Could not apply filters: {exc}",
        ) from exc
