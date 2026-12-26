"""Tests for Phase 5 deterministic filtering of dashboards."""

from __future__ import annotations

import pandas as pd
import pytest

from app.services.understanding.ai_understand import build_neutral_understanding
from app.services.understanding.dashboard_builder import (
    apply_dashboard_filters,
    build_dashboard_from_understanding,
)
from app.services.understanding.profiler import profile_for_understanding


def _sample_df() -> pd.DataFrame:
    return pd.DataFrame({
        "date": [
            "2025-01-10", "2025-01-20",
            "2025-02-05", "2025-02-18",
            "2025-03-02", "2025-03-15",
        ],
        "category": ["Coffee", "Tea", "Coffee", "Pastry", "Coffee", "Tea"],
        "revenue": ["$100", "$50", "$200", "$40", "$300", "$60"],
    })


def test_apply_dashboard_filters_date_and_category() -> None:
    df = _sample_df()
    filtered = apply_dashboard_filters(
        df,
        date_column="date",
        date_from="2025-02-01",
        date_to="2025-03-31",
        category_filters={"category": "Coffee"},
    )
    assert len(filtered) == 2
    assert list(filtered["date"]) == ["2025-02-05", "2025-03-02"]


@pytest.mark.asyncio
async def test_filtered_dashboard_recomputes_kpis_and_periods() -> None:
    df = _sample_df()
    prof = profile_for_understanding(df, filename="cafe.csv")
    understanding = build_neutral_understanding(prof, ai_unavailable=True).model_dump()

    filtered = apply_dashboard_filters(
        df,
        date_column="date",
        date_from="2025-02-01",
        date_to="2025-03-31",
    )
    built = await build_dashboard_from_understanding(
        filtered, prof, understanding, skip_ai_insights=True
    )
    spec = built["dashboard_spec_v2"]

    assert spec["row_count"] == 4
    rev_kpi = next(k for k in spec["kpi_cards"] if k["column"] == "revenue" and k["agg"] == "sum")
    assert rev_kpi["value"] == 600
    assert rev_kpi["comparison_label"] == "Mar 2025 vs Feb 2025"
