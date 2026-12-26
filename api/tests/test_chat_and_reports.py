"""Tests for Phase 6 dataset-scoped chat Q&A and 1:1 PDF report parity."""

from __future__ import annotations

import pandas as pd
import pytest

from app.services.ai.ask_data import _extract_column_stats_for_question
from app.services.reports.pdf_builder import build_pdf_report_v2
from app.services.understanding.ai_understand import build_neutral_understanding
from app.services.understanding.dashboard_builder import build_dashboard_from_understanding
from app.services.understanding.profiler import profile_for_understanding


def _netflix_df() -> pd.DataFrame:
    return pd.DataFrame({
        "type": ["Movie", "Movie", "TV Show", "Movie", "TV Show"],
        "title": ["Film A", "Film B", "Show C", "Film D", "Show E"],
        "votes": [1000, 2500, 5000, 1200, 3000],
        "imdb_rating": [7.2, 8.1, 8.9, 6.8, 8.4],
    })


@pytest.mark.asyncio
async def test_chat_column_stats_respects_units_on_netflix() -> None:
    df = _netflix_df()
    prof = profile_for_understanding(df, filename="netflix_catalog.csv")
    understanding = build_neutral_understanding(prof, ai_unavailable=True).model_dump()
    built = await build_dashboard_from_understanding(
        df, prof, understanding, skip_ai_insights=True
    )

    facts = _extract_column_stats_for_question(
        "Which type has the most votes?",
        df,
        built["metrics"],
    )
    assert "votes" in facts
    assert facts["votes"]["unit"] == "count"
    assert facts["votes"]["currency_symbol"] is None
    assert "votes_by_type" in facts
    assert facts["votes_by_type"]["top_5"][0]["group"] == "TV Show"


@pytest.mark.asyncio
async def test_pdf_report_v2_builds_valid_pdf_with_dataset_title() -> None:
    df = _netflix_df()
    prof = profile_for_understanding(df, filename="netflix_catalog.csv")
    understanding = build_neutral_understanding(prof, ai_unavailable=True).model_dump()
    understanding["report_title"] = "Netflix Catalog Report"
    understanding["is_business_performance"] = False

    built = await build_dashboard_from_understanding(
        df, prof, understanding, skip_ai_insights=True
    )
    spec_v2 = built["dashboard_spec_v2"]

    pdf_bytes = build_pdf_report_v2(
        report_title="Netflix Catalog Report",
        workspace_name="Media Team",
        filename="netflix_catalog.csv",
        spec_v2=spec_v2,
        insights=[i["text"] for i in built["insights"]],
        narrative_sections={
            "executive_summary": "Netflix Catalog Report covers 5 titles and 12,700 votes.",
            "trends_and_anomalies": "TV Shows lead engagement with 8,000 total votes.",
            "recommendations": "Track viewer engagement across new releases.",
        },
    )

    assert pdf_bytes.startswith(b"%PDF")
    assert len(pdf_bytes) > 1000
