"""Tests for Phase 4 Data Understanding Engine across 5 domains + PII + AI fallback."""

from __future__ import annotations

import pandas as pd
import pytest

from app.services.ai.llm_client import LLMUnavailableError
from app.services.understanding import ai_understand, dashboard_builder
from app.services.understanding.ai_understand import (
    build_neutral_understanding,
    understand_dataset_with_ai,
)
from app.services.understanding.dashboard_builder import build_dashboard_from_understanding
from app.services.understanding.profiler import profile_for_understanding


def _netflix_df() -> pd.DataFrame:
    return pd.DataFrame({
        "show_id": [f"s{i}" for i in range(1, 21)],
        "type": ["Movie" if i % 3 else "TV Show" for i in range(1, 21)],
        "title": [f"Title {i}" for i in range(1, 21)],
        "release_year": [2018 + (i % 6) for i in range(1, 21)],
        "imdb_rating": [6.5 + (i % 3) * 0.8 for i in range(1, 21)],
        "votes": [10000 * i for i in range(1, 21)],
        "country": ["United States" if i % 2 == 0 else "India" for i in range(1, 21)],
    })


def _hr_df() -> pd.DataFrame:
    return pd.DataFrame({
        "emp_id": [100 + i for i in range(1, 13)],
        "employee_name": [f"Alice Smith{i}" for i in range(1, 13)],
        "email": [f"alice{i}@acme.org" for i in range(1, 13)],
        "department": ["Engineering", "Sales", "Support", "HR"] * 3,
        "age": [25 + i for i in range(1, 13)],
        "salary": [70000 + i * 2500 for i in range(1, 13)],
    })


def _retail_df() -> pd.DataFrame:
    return pd.DataFrame({
        "order_date": [
            "2025-01-05", "2025-01-14", "2025-01-22",
            "2025-02-04", "2025-02-15", "2025-02-26",
        ],
        "category": ["Coffee", "Tea", "Pastry", "Coffee", "Tea", "Coffee"],
        "revenue": ["$120.00", "$80.00", "$50.00", "$180.00", "$100.00", "$140.00"],
        "cost": ["$40.00", "$25.00", "$20.00", "$60.00", "$30.00", "$45.00"],
        "units": [10, 8, 5, 15, 10, 12],
    })


def test_netflix_units_never_currency_and_never_sum_ratings_or_years() -> None:
    prof = profile_for_understanding(_netflix_df(), filename="netflix_titles.csv")
    cols = {c["column_name"]: c for c in prof["columns"]}

    assert cols["votes"]["unit"] == "count"
    assert cols["votes"]["summable"] is True
    assert cols["imdb_rating"]["unit"] == "rating"
    assert cols["imdb_rating"]["summable"] is False
    assert "sum" not in cols["imdb_rating"]["stats"]
    assert cols["release_year"]["unit"] == "date"
    assert cols["release_year"]["summable"] is False
    assert cols["show_id"]["unit"] == "id"
    assert cols["show_id"]["summable"] is False


def test_hr_masks_pii_and_never_sums_age() -> None:
    prof = profile_for_understanding(_hr_df(), filename="hr_employees.csv")
    cols = {c["column_name"]: c for c in prof["columns"]}

    assert cols["age"]["summable"] is False
    assert "sum" not in cols["age"]["stats"]
    assert cols["salary"]["unit"] == "currency"
    assert cols["salary"]["summable"] is True

    # Verify PII masking on sample rows and column samples
    row0 = prof["masked_sample_rows"][0]
    assert "alice1@acme.org" not in str(row0["email"])
    assert "***@acme.org" in str(row0["email"])
    assert "Alice Smith1" not in str(row0["employee_name"])


@pytest.mark.asyncio
async def test_netflix_neutral_dashboard_has_no_health_score_and_no_dollar_sign() -> None:
    df = _netflix_df()
    prof = profile_for_understanding(df, filename="netflix_titles.csv")
    understanding = build_neutral_understanding(prof, ai_unavailable=True).model_dump()
    understanding["is_business_performance"] = False

    built = await build_dashboard_from_understanding(df, prof, understanding)
    spec = built["dashboard_spec_v2"]

    assert spec["health_score"] is None
    assert spec["ai_unavailable"] is True
    for kpi in spec["kpi_cards"]:
        assert kpi["unit"] != "currency"
        assert kpi["currency_symbol"] is None


@pytest.mark.asyncio
async def test_retail_named_periods_and_health_score_formula(monkeypatch: pytest.MonkeyPatch) -> None:
    async def no_ai(*args, **kwargs):
        raise LLMUnavailableError("offline")

    monkeypatch.setattr(dashboard_builder, "generate_json", no_ai)

    df = _retail_df()
    prof = profile_for_understanding(df, filename="cafe_sales.csv")
    understanding = build_neutral_understanding(prof, ai_unavailable=False).model_dump()
    understanding["is_business_performance"] = True

    built = await build_dashboard_from_understanding(df, prof, understanding)
    spec = built["dashboard_spec_v2"]

    assert spec["health_score"] is not None
    assert "Weighted average of" in spec["health_score"]["how_calculated"]

    rev_kpi = next(k for k in spec["kpi_cards"] if k["column"] == "revenue" and k["agg"] == "sum")
    assert rev_kpi["unit"] == "currency"
    assert rev_kpi["value"] == 670
    assert rev_kpi["comparison_label"] == "Feb 2025 vs Jan 2025"
    assert rev_kpi["delta_pct"] == 68.0


@pytest.mark.asyncio
async def test_ai_unavailable_falls_back_to_neutral_without_sales_labels(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fail_ai(*args, **kwargs):
        raise LLMUnavailableError("quota exhausted")

    monkeypatch.setattr(ai_understand, "generate_json", fail_ai)

    df = _netflix_df()
    prof = profile_for_understanding(df, filename="netflix_titles.csv")
    understanding = await understand_dataset_with_ai(prof)

    assert understanding.ai_unavailable is True
    assert understanding.is_business_performance is False
    labels = " ".join(k.label.lower() for k in understanding.kpis)
    assert "revenue" not in labels
    assert "profit" not in labels


@pytest.mark.asyncio
async def test_user_column_override_ignores_column_and_updates_unit(monkeypatch: pytest.MonkeyPatch) -> None:
    async def no_ai(*args, **kwargs):
        raise LLMUnavailableError("offline")

    monkeypatch.setattr(dashboard_builder, "generate_json", no_ai)

    df = _retail_df()
    prof = profile_for_understanding(df, filename="retail.csv")
    understanding = build_neutral_understanding(prof, ai_unavailable=True).model_dump()

    overrides = {
        "domain_label": "Cafe Sales",
        "entity_name": "ticket",
        "is_business_performance": False,
        "columns": [
            {"column_name": "units", "role": "ignore", "unit": "count", "display_label": "Units"},
            {"column_name": "revenue", "role": "metric", "unit": "count", "display_label": "Points"},
        ],
    }

    built = await build_dashboard_from_understanding(df, prof, understanding, overrides=overrides)
    spec = built["dashboard_spec_v2"]

    assert spec["domain_label"] == "Cafe Sales"
    assert spec["health_score"] is None
    rev_kpi = next(k for k in spec["kpi_cards"] if k["column"] == "revenue")
    assert rev_kpi["unit"] == "count"
    assert rev_kpi["currency_symbol"] is None
