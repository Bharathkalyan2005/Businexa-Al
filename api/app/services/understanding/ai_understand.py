"""Step 2 — AI Dataset Understanding & Neutral Statistical Fallback.

Receives ONLY the Step 1 deterministic profile (types, roles, units, stats,
masked sample values). Returns a strictly validated DatasetUnderstanding plan.
If AI is unavailable or fails validation twice, falls back to a neutral
statistical dashboard derived purely from Step 1 (never invents sales labels).
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError

from app.services.ai.llm_client import LLMUnavailableError, generate_json
from app.services.understanding.profiler import VALID_ROLES, VALID_UNITS

logger = logging.getLogger(__name__)


class ColumnMeaningPlan(BaseModel):
    column_name: str
    role: Literal["metric", "dimension", "date", "identifier", "text", "ignore"]
    unit: Literal["currency", "count", "percent", "rating", "date", "id", "category", "text"]
    display_label: str
    description: str = ""


class KpiPlan(BaseModel):
    id: str
    label: str
    column: str | None = None
    agg: Literal[
        "row_count",
        "unique_count",
        "sum",
        "mean",
        "median",
        "profit",
        "profit_margin",
        "growth_pct",
    ]
    unit: Literal["currency", "count", "percent", "rating", "date", "id", "category", "text"]
    icon: str = "bar-chart"


class ChartPlan(BaseModel):
    id: str
    title: str
    description: str = ""
    chart_type: Literal["bar", "horizontal_bar", "line", "area", "donut", "scatter"]
    x_column: str
    y_column: str | None = None
    agg: Literal["count", "sum", "mean"] = "count"
    sort: Literal["desc", "asc", "x_asc"] = "desc"
    limit: int = Field(default=8, ge=2, le=20)


class FilterPlan(BaseModel):
    date_column: str | None = None
    category_columns: list[str] = Field(default_factory=list)


class DatasetUnderstanding(BaseModel):
    domain: str
    domain_label: str
    entity_name: str
    entity_name_plural: str
    is_business_performance: bool
    summary_sentence: str
    report_title: str
    column_meanings: list[ColumnMeaningPlan]
    kpis: list[KpiPlan] = Field(min_length=1, max_length=4)
    charts: list[ChartPlan] = Field(min_length=1, max_length=6)
    filters: FilterPlan = Field(default_factory=FilterPlan)
    suggested_questions: list[str] = Field(default_factory=list)
    ai_unavailable: bool = False


def _clean_filename_title(filename: str) -> str:
    base = re.sub(r"\.[^/.]+$", "", filename or "Dataset")
    base = re.sub(r"[-_]\d{10,}$", "", base)
    base = re.sub(r"[_\-]+", " ", base).strip()
    return base.title() if base else "Dataset"


def _build_ai_prompt(profile: dict[str, Any]) -> str:
    compact_cols = []
    for c in profile.get("columns", []):
        compact_cols.append({
            "column_name": c["column_name"],
            "type": c["type"],
            "detected_role": c["role"],
            "detected_unit": c["unit"],
            "summable": c["summable"],
            "missing_pct": c["missing_pct"],
            "unique_count": c["unique_count"],
            "sample_values": c["sample_values"][:4],
            "stats": c["stats"],
        })

    payload = {
        "filename": profile.get("filename"),
        "row_count": profile.get("row_count"),
        "col_count": profile.get("col_count"),
        "columns": compact_cols,
        "masked_sample_rows": profile.get("masked_sample_rows", [])[:4],
    }

    return f"""Analyze this dataset profile and return a JSON dashboard specification.

PROFILE:
{json.dumps(payload, indent=2, default=str)}

OUTPUT JSON SCHEMA:
{{
  "domain": "snake_case_domain (e.g. movie_tv_catalog, hr_workforce, cafe_sales, retail_sales, salon_services, healthcare, general_tabular)",
  "domain_label": "Human Readable Domain (e.g. Movie / TV Catalog)",
  "entity_name": "singular noun for one row (e.g. title, employee, order, appointment, patient, record)",
  "entity_name_plural": "plural noun (e.g. titles, employees, orders, appointments, patients, records)",
  "is_business_performance": true/false,
  "summary_sentence": "One plain sentence like 'This looks like a movie/TV catalog.'",
  "report_title": "Short title derived from dataset (e.g. 'Netflix Catalog Report')",
  "column_meanings": [
    {{
      "column_name": "exact column name",
      "role": "metric|dimension|date|identifier|text|ignore",
      "unit": "currency|count|percent|rating|date|id|category|text",
      "display_label": "Clean human label",
      "description": "What this column represents"
    }}
  ],
  "kpis": [
    {{
      "id": "kpi_1",
      "label": "Human label (e.g. Total Titles, Avg Rating)",
      "column": "exact column name or null for row_count",
      "agg": "row_count|unique_count|sum|mean|median|profit|profit_margin|growth_pct",
      "unit": "currency|count|percent|rating|date|id|category|text",
      "icon": "dollar|users|film|star|hash|percent|trending-up|activity|shopping-cart|calendar|globe|tag"
    }}
  ],
  "charts": [
    {{
      "id": "chart_1",
      "title": "Descriptive chart title",
      "description": "One short sentence explaining what it shows",
      "chart_type": "bar|horizontal_bar|line|area|donut|scatter",
      "x_column": "exact column name",
      "y_column": "exact column name or null when agg is count",
      "agg": "count|sum|mean",
      "sort": "desc|asc|x_asc",
      "limit": 8
    }}
  ],
  "filters": {{
    "date_column": "exact date column name or null",
    "category_columns": ["up to 2 low-cardinality dimension columns"]
  }},
  "suggested_questions": [
    "3 to 5 specific questions grounded in the real columns above"
  ]
}}

STRICT RULES:
1. EVERY column_name, x_column, y_column, date_column MUST match an exact column in PROFILE.
2. NEVER sum columns with summable=false (never sum IDs, years, ages, ratings, or percentages).
3. ONLY set unit="currency" when the column actually represents money (detected_unit="currency"). Votes, counts, ratings, ages, years are NOT money.
4. Set is_business_performance=true ONLY if the dataset is business revenue/sales/orders/financial performance data. For Netflix catalogs, HR directories, clinical tables, surveys, set is_business_performance=false.
5. Return 4 kpis and 4 to 6 charts (use at least 3 distinct chart_type values when possible).
6. Output ONLY valid JSON."""


def _validate_understanding(
    spec: DatasetUnderstanding,
    profile: dict[str, Any],
) -> list[str]:
    errors: list[str] = []
    col_map = {c["column_name"]: c for c in profile.get("columns", [])}
    has_currency = any(c["unit"] == "currency" for c in profile.get("columns", []))

    # Enforce is_business_performance guard
    if spec.is_business_performance and not has_currency:
        spec.is_business_performance = False

    for cm in spec.column_meanings:
        if cm.column_name not in col_map:
            errors.append(f"column_meanings references unknown column '{cm.column_name}'")

    for kpi in spec.kpis:
        if kpi.agg != "row_count":
            if not kpi.column or kpi.column not in col_map:
                errors.append(f"KPI '{kpi.label}' references unknown column '{kpi.column}'")
                continue
            col_prof = col_map[kpi.column]
            if kpi.agg == "sum" and not col_prof.get("summable", False):
                errors.append(
                    f"KPI '{kpi.label}' attempts to sum non-summable column '{kpi.column}' (unit={col_prof['unit']})"
                )
            if kpi.unit == "currency" and col_prof["unit"] != "currency":
                errors.append(
                    f"KPI '{kpi.label}' sets unit='currency' on non-currency column '{kpi.column}' (unit={col_prof['unit']})"
                )

    for ch in spec.charts:
        if ch.x_column not in col_map:
            errors.append(f"Chart '{ch.title}' references unknown x_column '{ch.x_column}'")
        if ch.y_column is not None:
            if ch.y_column not in col_map:
                errors.append(f"Chart '{ch.title}' references unknown y_column '{ch.y_column}'")
            elif ch.agg == "sum" and not col_map[ch.y_column].get("summable", False):
                errors.append(
                    f"Chart '{ch.title}' sums non-summable column '{ch.y_column}'"
                )

    if spec.filters.date_column and spec.filters.date_column not in col_map:
        spec.filters.date_column = None
    spec.filters.category_columns = [
        c for c in spec.filters.category_columns if c in col_map
    ][:2]

    return errors


def build_neutral_understanding(
    profile: dict[str, Any],
    *,
    ai_unavailable: bool = False,
) -> DatasetUnderstanding:
    """Deterministic fallback built purely from Step 1 profile — never invents sales labels."""
    cols = profile.get("columns", [])
    filename = profile.get("filename", "dataset.csv")
    clean_title = _clean_filename_title(filename)

    currency_cols = [c for c in cols if c["unit"] == "currency"]
    count_cols = [c for c in cols if c["unit"] == "count"]
    rating_cols = [c for c in cols if c["unit"] == "rating"]
    percent_cols = [c for c in cols if c["unit"] == "percent"]
    date_cols = [c for c in cols if c["type"] == "datetime"]
    year_cols = [c for c in cols if c["type"] == "numeric" and c["unit"] == "date"]
    dim_cols = [c for c in cols if c["role"] == "dimension" and c["type"] in ("categorical", "boolean")]

    column_meanings = [
        ColumnMeaningPlan(
            column_name=c["column_name"],
            role=c["role"] if c["role"] in VALID_ROLES else "dimension",
            unit=c["unit"] if c["unit"] in VALID_UNITS else "text",
            display_label=c["column_name"].replace("_", " ").title(),
            description=f"Detected {c['type']} field ({c['unit']}).",
        )
        for c in cols
    ]

    kpis: list[KpiPlan] = [
        KpiPlan(
            id="kpi_rows",
            label="Total Records",
            column=None,
            agg="row_count",
            unit="count",
            icon="hash",
        )
    ]

    if currency_cols:
        c0 = currency_cols[0]
        kpis.append(KpiPlan(
            id="kpi_curr_sum",
            label=f"Total {c0['column_name'].replace('_', ' ').title()}",
            column=c0["column_name"],
            agg="sum",
            unit="currency",
            icon="dollar",
        ))
        kpis.append(KpiPlan(
            id="kpi_curr_avg",
            label=f"Avg {c0['column_name'].replace('_', ' ').title()}",
            column=c0["column_name"],
            agg="mean",
            unit="currency",
            icon="trending-up",
        ))
    elif count_cols:
        m0 = count_cols[0]
        agg = "sum" if m0.get("summable") else "mean"
        prefix = "Total" if agg == "sum" else "Avg"
        kpis.append(KpiPlan(
            id="kpi_count_metric",
            label=f"{prefix} {m0['column_name'].replace('_', ' ').title()}",
            column=m0["column_name"],
            agg=agg,
            unit="count",
            icon="activity",
        ))
        kpis.append(KpiPlan(
            id="kpi_count_avg",
            label=f"Avg {m0['column_name'].replace('_', ' ').title()}",
            column=m0["column_name"],
            agg="mean",
            unit="count",
            icon="bar-chart",
        ))

    if rating_cols and len(kpis) < 4:
        r0 = rating_cols[0]
        kpis.append(KpiPlan(
            id="kpi_rating",
            label=f"Avg {r0['column_name'].replace('_', ' ').title()}",
            column=r0["column_name"],
            agg="mean",
            unit="rating",
            icon="star",
        ))
    elif percent_cols and len(kpis) < 4:
        p0 = percent_cols[0]
        kpis.append(KpiPlan(
            id="kpi_pct",
            label=f"Avg {p0['column_name'].replace('_', ' ').title()}",
            column=p0["column_name"],
            agg="mean",
            unit="percent",
            icon="percent",
        ))

    if dim_cols and len(kpis) < 4:
        d0 = dim_cols[0]
        kpis.append(KpiPlan(
            id="kpi_dim_unique",
            label=f"Unique {d0['column_name'].replace('_', ' ').title()}",
            column=d0["column_name"],
            agg="unique_count",
            unit="count",
            icon="tag",
        ))

    while len(kpis) < 4 and len(cols) > len(kpis):
        idx = len(kpis)
        col = cols[idx]
        kpis.append(KpiPlan(
            id=f"kpi_u_{idx}",
            label=f"Unique {col['column_name'].replace('_', ' ').title()}",
            column=col["column_name"],
            agg="unique_count",
            unit="count",
            icon="hash",
        ))

    primary_measure = currency_cols[0] if currency_cols else (
        next((c for c in count_cols if c.get("summable")), None)
    )
    charts: list[ChartPlan] = []

    if date_cols and primary_measure:
        charts.append(ChartPlan(
            id="ch_trend",
            title=f"{primary_measure['column_name'].replace('_', ' ').title()} Over Time",
            description="Deterministic time-series aggregation.",
            chart_type="area",
            x_column=date_cols[0]["column_name"],
            y_column=primary_measure["column_name"],
            agg="sum",
            sort="x_asc",
            limit=12,
        ))
    elif date_cols:
        charts.append(ChartPlan(
            id="ch_date_count",
            title="Records Over Time",
            description="Record count grouped by time period.",
            chart_type="area",
            x_column=date_cols[0]["column_name"],
            y_column=None,
            agg="count",
            sort="x_asc",
            limit=12,
        ))
    elif year_cols:
        charts.append(ChartPlan(
            id="ch_year_count",
            title=f"Distribution by {year_cols[0]['column_name'].replace('_', ' ').title()}",
            description="Record count across years.",
            chart_type="line",
            x_column=year_cols[0]["column_name"],
            y_column=None,
            agg="count",
            sort="x_asc",
            limit=15,
        ))

    if dim_cols:
        d0 = dim_cols[0]
        charts.append(ChartPlan(
            id="ch_dim_donut",
            title=f"Share by {d0['column_name'].replace('_', ' ').title()}",
            description="Share of records across top categories.",
            chart_type="donut",
            x_column=d0["column_name"],
            y_column=None,
            agg="count",
            sort="desc",
            limit=6,
        ))
        if primary_measure:
            charts.append(ChartPlan(
                id="ch_dim_bar",
                title=f"{primary_measure['column_name'].replace('_', ' ').title()} by {d0['column_name'].replace('_', ' ').title()}",
                description=f"Total {primary_measure['column_name']} grouped by {d0['column_name']}.",
                chart_type="horizontal_bar",
                x_column=d0["column_name"],
                y_column=primary_measure["column_name"],
                agg="sum",
                sort="desc",
                limit=8,
            ))

    if len(dim_cols) >= 2:
        d1 = dim_cols[1]
        charts.append(ChartPlan(
            id="ch_dim2_bar",
            title=f"Records by {d1['column_name'].replace('_', ' ').title()}",
            description=f"Distribution across {d1['column_name']}.",
            chart_type="bar",
            x_column=d1["column_name"],
            y_column=None,
            agg="count",
            sort="desc",
            limit=8,
        ))

    numeric_scatter = currency_cols + count_cols + rating_cols
    if len(numeric_scatter) >= 2 and len(charts) < 5:
        charts.append(ChartPlan(
            id="ch_scatter",
            title=f"{numeric_scatter[0]['column_name'].replace('_', ' ').title()} vs {numeric_scatter[1]['column_name'].replace('_', ' ').title()}",
            description="Correlation between two numeric measurements.",
            chart_type="scatter",
            x_column=numeric_scatter[0]["column_name"],
            y_column=numeric_scatter[1]["column_name"],
            agg="mean",
            sort="desc",
            limit=12,
        ))

    if not charts and cols:
        charts.append(ChartPlan(
            id="ch_fallback",
            title=f"Top Values in {cols[0]['column_name'].replace('_', ' ').title()}",
            description="Frequency distribution of values.",
            chart_type="bar",
            x_column=cols[0]["column_name"],
            y_column=None,
            agg="count",
            sort="desc",
            limit=8,
        ))

    questions = [
        f"How many total records are in this dataset?",
    ]
    if dim_cols:
        questions.append(f"What are the top categories in {dim_cols[0]['column_name']}?")
    if primary_measure:
        questions.append(
            f"What is the total and average {primary_measure['column_name']}?"
        )
    if date_cols:
        questions.append(f"How do values change over time in {date_cols[0]['column_name']}?")

    return DatasetUnderstanding(
        domain="general_tabular",
        domain_label="Tabular Dataset",
        entity_name="record",
        entity_name_plural="records",
        is_business_performance=bool(currency_cols),
        summary_sentence=f"This dataset ({clean_title}) contains {profile.get('row_count', 0):,} rows across {profile.get('col_count', 0)} columns.",
        report_title=f"{clean_title} Report",
        column_meanings=column_meanings,
        kpis=kpis[:4],
        charts=charts[:6],
        filters=FilterPlan(
            date_column=date_cols[0]["column_name"] if date_cols else None,
            category_columns=[d["column_name"] for d in dim_cols[:2]],
        ),
        suggested_questions=questions,
        ai_unavailable=ai_unavailable,
    )


async def understand_dataset_with_ai(profile: dict[str, Any]) -> DatasetUnderstanding:
    """Step 2: Ask AI (Groq <-> Gemini failover) to classify domain & dashboard plan."""
    prompt = _build_ai_prompt(profile)
    system_prompt = (
        "You are a senior data analyst. Output strictly valid JSON describing "
        "this dataset without ever inventing numbers or mislabeling non-money columns as currency."
    )

    for attempt in (1, 2):
        try:
            raw_dict = await generate_json(
                system_prompt,
                prompt,
                max_tokens=2200,
                temperature=0.15,
            )
            spec = DatasetUnderstanding.model_validate(raw_dict)
        except LLMUnavailableError as exc:
            logger.warning("AI unavailable during dataset understanding: %s", exc)
            return build_neutral_understanding(profile, ai_unavailable=True)
        except (ValidationError, Exception) as exc:
            logger.warning("AI understanding validation failed (attempt %d): %s", attempt, exc)
            if attempt == 1:
                prompt += f"\n\nPrevious JSON failed validation: {exc}. Fix and return valid JSON."
                continue
            return build_neutral_understanding(profile, ai_unavailable=True)

        errors = _validate_understanding(spec, profile)
        if not errors:
            return spec

        logger.warning("AI understanding column/unit check failed (attempt %d): %s", attempt, errors)
        if attempt == 1:
            prompt += f"\n\nFix these errors in your JSON: {'; '.join(errors)}"
            continue

    return build_neutral_understanding(profile, ai_unavailable=True)
