"""Deterministic Dashboard Builder.

Takes the raw DataFrame + Step 1 profile + user-confirmed overrides
and computes EVERY number in Python:
  - KPIs (respecting unit, never summing IDs/years/ages/ratings, `$` only for currency)
  - Named period comparisons (never "vs previous period" without naming both periods)
  - 4 to 6 charts using real Pandas aggregations
  - Conditional Health Score (ONLY when is_business_performance=True, with explicit formula)
  - Grounded insights + preview rows + filter metadata
"""

from __future__ import annotations

import logging
import math
import re
from typing import Any

import numpy as np
import pandas as pd

from app.services.ai.llm_client import LLMUnavailableError, generate_json
from app.services.understanding.ai_understand import (
    DatasetUnderstanding,
    build_neutral_understanding,
)
from app.services.understanding.profiler import _coerce_numeric

logger = logging.getLogger(__name__)


def _apply_user_overrides(
    profile: dict[str, Any],
    understanding: dict[str, Any],
    overrides: dict[str, Any] | None,
) -> tuple[dict[str, dict[str, Any]], dict[str, Any]]:
    """Merge user-confirmed column meanings, domain, and entity_name."""
    col_meta: dict[str, dict[str, Any]] = {
        c["column_name"]: dict(c) for c in profile.get("columns", [])
    }

    # Apply AI-proposed labels/units where valid
    for cm in understanding.get("column_meanings", []):
        cname = cm.get("column_name")
        if cname in col_meta:
            col_meta[cname]["display_label"] = cm.get("display_label") or cname
            col_meta[cname]["description"] = cm.get("description") or ""
            # Only let AI change unit if it doesn't turn a non-currency column into currency
            # unless Step 1 also agrees or the user explicitly overrides it later
            if cm.get("unit") and cm["unit"] != "currency":
                col_meta[cname]["unit"] = cm["unit"]
                if cm["unit"] in ("id", "rating", "percent", "date", "category", "text"):
                    col_meta[cname]["summable"] = False

    effective_understanding = dict(understanding)

    if overrides:
        if overrides.get("domain_label"):
            effective_understanding["domain_label"] = str(overrides["domain_label"]).strip()
        if overrides.get("entity_name"):
            effective_understanding["entity_name"] = str(overrides["entity_name"]).strip()
        if overrides.get("entity_name_plural"):
            effective_understanding["entity_name_plural"] = str(overrides["entity_name_plural"]).strip()
        if "is_business_performance" in overrides and overrides["is_business_performance"] is not None:
            effective_understanding["is_business_performance"] = bool(overrides["is_business_performance"])

        for col_ov in overrides.get("columns", []):
            cname = col_ov.get("column_name")
            if cname not in col_meta:
                continue
            if col_ov.get("unit"):
                col_meta[cname]["unit"] = col_ov["unit"]
                col_meta[cname]["summable"] = col_ov["unit"] in ("currency", "count")
            if col_ov.get("role"):
                col_meta[cname]["role"] = col_ov["role"]
            if col_ov.get("display_label"):
                col_meta[cname]["display_label"] = col_ov["display_label"]

    return col_meta, effective_understanding


def _clean_number(val: Any) -> float | int | None:
    if val is None:
        return None
    try:
        f = float(val)
        if math.isnan(f) or math.isinf(f):
            return None
        if f.is_integer():
            return int(f)
        return round(f, 2)
    except (TypeError, ValueError):
        return None


def _compute_period_comparison(
    df: pd.DataFrame,
    date_col: str,
    measure_col: str | None,
    agg: str,
) -> tuple[float | None, str | None]:
    """Compare last two populated periods and name BOTH periods explicitly."""
    if date_col not in df.columns:
        return None, None

    import warnings
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", UserWarning)
        dt = pd.to_datetime(df[date_col], errors="coerce")

    valid_mask = dt.notna()
    if valid_mask.sum() < 2:
        return None, None

    work = df.loc[valid_mask].copy()
    work["_dt"] = dt.loc[valid_mask]
    span_days = int((work["_dt"].max() - work["_dt"].min()).days)

    if span_days > 730:
        work["_period"] = work["_dt"].dt.to_period("Y")
        fmt_fn = lambda p: str(p)
    else:
        work["_period"] = work["_dt"].dt.to_period("M")
        fmt_fn = lambda p: p.strftime("%b %Y")

    if agg == "row_count" or not measure_col or measure_col not in work.columns:
        grouped = work.groupby("_period").size().sort_index()
    else:
        work["_val"] = _coerce_numeric(work[measure_col])
        grouped = (
            work.groupby("_period")["_val"].mean()
            if agg == "mean"
            else work.groupby("_period")["_val"].sum()
        ).sort_index()

    grouped = grouped.dropna()
    if len(grouped) < 2:
        return None, None

    prev_period = grouped.index[-2]
    curr_period = grouped.index[-1]
    prev_val = float(grouped.iloc[-2])
    curr_val = float(grouped.iloc[-1])

    if prev_val == 0:
        return None, None

    delta_pct = round(((curr_val - prev_val) / abs(prev_val)) * 100.0, 2)
    label = f"{fmt_fn(curr_period)} vs {fmt_fn(prev_period)}"
    return delta_pct, label


def _find_cost_and_revenue_cols(col_meta: dict[str, dict[str, Any]]) -> tuple[str | None, str | None]:
    rev_col = None
    cost_col = None
    for cname, meta in col_meta.items():
        if meta["unit"] != "currency":
            continue
        low = cname.lower()
        if any(tok in low for tok in ("cost", "cogs", "expense")):
            if cost_col is None:
                cost_col = cname
        else:
            if rev_col is None:
                rev_col = cname
    return rev_col, cost_col


def _compute_health_score(
    df: pd.DataFrame,
    col_meta: dict[str, dict[str, Any]],
    date_col: str | None,
) -> dict[str, Any] | None:
    """Only called when is_business_performance=True. Computes verified score + explicit formula."""
    rev_col, cost_col = _find_cost_and_revenue_cols(col_meta)
    if not rev_col or rev_col not in df.columns:
        return None

    rev_series = _coerce_numeric(df[rev_col]).dropna()
    if len(rev_series) == 0 or float(rev_series.sum()) <= 0:
        return None

    factors: list[dict[str, Any]] = []

    # 1. Revenue Growth (if >= 2 periods)
    if date_col and date_col in df.columns:
        growth_pct, period_label = _compute_period_comparison(df, date_col, rev_col, "sum")
        if growth_pct is not None:
            g_score = (
                100 if growth_pct >= 20
                else 88 if growth_pct >= 10
                else 75 if growth_pct >= 0
                else 50 if growth_pct >= -10
                else 30
            )
            factors.append({
                "name": f"Revenue Growth ({period_label})",
                "score": g_score,
                "raw_value": f"{growth_pct:+.1f}%",
                "weight_raw": 40,
            })

    # 2. Profit Margin (ONLY if cost column actually exists)
    if cost_col and cost_col in df.columns:
        cost_series = _coerce_numeric(df[cost_col]).fillna(0.0)
        total_rev = float(_coerce_numeric(df[rev_col]).fillna(0.0).sum())
        total_profit = float((_coerce_numeric(df[rev_col]).fillna(0.0) - cost_series).sum())
        if total_rev > 0:
            margin = round((total_profit / total_rev) * 100.0, 1)
            p_score = (
                100 if margin >= 25
                else 85 if margin >= 15
                else 70 if margin >= 5
                else 45 if margin >= 0
                else 20
            )
            factors.append({
                "name": "Profit Margin",
                "score": p_score,
                "raw_value": f"{margin:.1f}%",
                "weight_raw": 40,
            })

    # 3. Transaction Volume
    n_rows = len(df)
    v_score = 95 if n_rows >= 100 else 82 if n_rows >= 25 else 68
    factors.append({
        "name": "Activity Volume",
        "score": v_score,
        "raw_value": f"{n_rows:,} records",
        "weight_raw": 20,
    })

    total_w = sum(f["weight_raw"] for f in factors)
    weighted_sum = sum(f["score"] * f["weight_raw"] for f in factors)
    final_score = int(round(weighted_sum / total_w)) if total_w > 0 else 0

    components = []
    formula_parts = []
    for f in factors:
        norm_w = round((f["weight_raw"] / total_w) * 100)
        components.append({
            "name": f["name"],
            "score": f["score"],
            "weight": f"{norm_w}%",
            "detail": f["raw_value"],
        })
        formula_parts.append(f"{f['name']} ({norm_w}%)")

    label = (
        "Strong" if final_score >= 85
        else "Good" if final_score >= 70
        else "Fair" if final_score >= 55
        else "Needs Attention"
    )

    return {
        "score": final_score,
        "label": label,
        "how_calculated": "Weighted average of " + ", ".join(formula_parts) + ".",
        "components": components,
    }


def _evaluate_kpi(
    kpi: dict[str, Any],
    df: pd.DataFrame,
    col_meta: dict[str, dict[str, Any]],
    date_col: str | None,
) -> dict[str, Any] | None:
    agg = kpi.get("agg", "row_count")
    col = kpi.get("column")
    meta = col_meta.get(col) if col else None

    # Safety: never use currency unit unless column truly has unit == currency
    unit = meta["unit"] if meta else kpi.get("unit", "count")
    if kpi.get("unit") == "currency" and (not meta or meta["unit"] != "currency"):
        unit = meta["unit"] if meta else "count"

    currency_symbol = meta.get("currency_symbol") if meta and unit == "currency" else None
    value: float | int | None = None
    delta_pct: float | None = None
    comparison_label: str | None = None

    if agg == "row_count":
        value = int(len(df))
        if date_col:
            delta_pct, comparison_label = _compute_period_comparison(df, date_col, None, "row_count")
    elif col and col in df.columns:
        if meta and meta.get("role") == "ignore":
            return None
        if agg == "unique_count":
            value = int(df[col].nunique(dropna=True))
        elif agg in ("sum", "mean", "median"):
            # Enforce non-summable protection
            effective_agg = agg
            if agg == "sum" and meta and not meta.get("summable", False):
                effective_agg = "mean"
            num_series = _coerce_numeric(df[col]).dropna()
            if len(num_series) == 0:
                return None
            if effective_agg == "sum":
                value = _clean_number(num_series.sum())
            elif effective_agg == "mean":
                value = _clean_number(num_series.mean())
            else:
                value = _clean_number(num_series.median())

            if date_col and effective_agg in ("sum", "mean"):
                delta_pct, comparison_label = _compute_period_comparison(
                    df, date_col, col, effective_agg
                )
        elif agg in ("profit", "profit_margin"):
            rev_col, cost_col = _find_cost_and_revenue_cols(col_meta)
            if not rev_col or not cost_col:
                return None
            rev_s = _coerce_numeric(df[rev_col]).fillna(0.0)
            cost_s = _coerce_numeric(df[cost_col]).fillna(0.0)
            total_profit = float((rev_s - cost_s).sum())
            total_rev = float(rev_s.sum())
            if agg == "profit":
                value = _clean_number(total_profit)
                unit = "currency"
                currency_symbol = col_meta[rev_col].get("currency_symbol") or "$"
            else:
                if total_rev <= 0:
                    return None
                value = round((total_profit / total_rev) * 100.0, 1)
                unit = "percent"
                currency_symbol = None
        elif agg == "growth_pct" and date_col:
            delta, comp_lbl = _compute_period_comparison(df, date_col, col, "sum")
            if delta is None:
                return None
            value = delta
            comparison_label = comp_lbl
            unit = "percent"
            currency_symbol = None

    if value is None:
        return None

    return {
        "id": kpi.get("id", f"kpi_{col or 'rows'}"),
        "label": kpi.get("label", col or "Total Records"),
        "column": col,
        "agg": agg,
        "value": value,
        "unit": unit,
        "currency_symbol": currency_symbol,
        "icon": kpi.get("icon", "bar-chart"),
        "delta_pct": delta_pct,
        "comparison_label": comparison_label,
    }


def _evaluate_chart(
    chart: dict[str, Any],
    df: pd.DataFrame,
    col_meta: dict[str, dict[str, Any]],
) -> dict[str, Any] | None:
    x_col = chart.get("x_column")
    y_col = chart.get("y_column")
    chart_type = chart.get("chart_type", "bar")
    agg = chart.get("agg", "count")
    sort_mode = chart.get("sort", "desc")
    limit = int(chart.get("limit", 8))

    if not x_col or x_col not in df.columns:
        return None

    x_meta = col_meta.get(x_col, {})
    y_meta = col_meta.get(y_col, {}) if y_col else {}
    if x_meta.get("role") == "ignore" or (y_col and y_meta.get("role") == "ignore"):
        return None

    # Scatter plot
    if chart_type == "scatter" and y_col and y_col in df.columns:
        x_num = _coerce_numeric(df[x_col])
        y_num = _coerce_numeric(df[y_col])
        valid = pd.DataFrame({"x": x_num, "y": y_num}).dropna()
        if len(valid) < 2:
            return None
        if len(valid) > 150:
            valid = valid.sample(150, random_state=42)
        rows = [
            {"x": _clean_number(r["x"]), "y": _clean_number(r["y"])}
            for _, r in valid.iterrows()
        ]
        return {
            "id": chart.get("id", f"ch_{x_col}"),
            "title": chart.get("title", f"{x_col} vs {y_col}"),
            "description": chart.get("description", ""),
            "chart_type": "scatter",
            "x_key": "x",
            "y_key": "y",
            "x_label": x_meta.get("display_label", x_col),
            "y_label": y_meta.get("display_label", y_col),
            "y_unit": y_meta.get("unit", "count"),
            "currency_symbol": y_meta.get("currency_symbol") if y_meta.get("unit") == "currency" else None,
            "data": rows,
        }

    # Time series (datetime or numeric year)
    is_datetime = x_meta.get("type") == "datetime"
    is_year_dim = x_meta.get("type") == "numeric" and x_meta.get("unit") == "date"

    if is_datetime:
        import warnings
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            dt = pd.to_datetime(df[x_col], errors="coerce")
        valid = df.loc[dt.notna()].copy()
        if len(valid) < 2:
            return None
        valid["_dt"] = dt.loc[dt.notna()]
        span_days = int((valid["_dt"].max() - valid["_dt"].min()).days)
        if span_days > 730:
            valid["_bucket"] = valid["_dt"].dt.to_period("Y").astype(str)
        elif span_days > 45:
            valid["_bucket"] = valid["_dt"].dt.to_period("M").astype(str)
        else:
            valid["_bucket"] = valid["_dt"].dt.strftime("%Y-%m-%d")

        if y_col and y_col in valid.columns and agg in ("sum", "mean"):
            effective_agg = "mean" if (agg == "sum" and not y_meta.get("summable", False)) else agg
            valid["_y"] = _coerce_numeric(valid[y_col])
            grouped = (
                valid.groupby("_bucket")["_y"].mean()
                if effective_agg == "mean"
                else valid.groupby("_bucket")["_y"].sum()
            ).sort_index()
            y_unit = y_meta.get("unit", "count")
            y_sym = y_meta.get("currency_symbol") if y_unit == "currency" else None
        else:
            grouped = valid.groupby("_bucket").size().sort_index()
            y_unit = "count"
            y_sym = None

        grouped = grouped.dropna()
        if len(grouped) < 2:
            return None
        rows = [{"label": str(k), "value": _clean_number(v)} for k, v in grouped.tail(24).items()]
        return {
            "id": chart.get("id", f"ch_{x_col}"),
            "title": chart.get("title", f"{y_col or 'Records'} Over Time"),
            "description": chart.get("description", ""),
            "chart_type": chart_type if chart_type in ("line", "area", "bar") else "area",
            "x_key": "label",
            "y_key": "value",
            "x_label": x_meta.get("display_label", x_col),
            "y_label": y_meta.get("display_label", y_col or "Count"),
            "y_unit": y_unit,
            "currency_symbol": y_sym,
            "data": rows,
        }

    # Categorical or Year grouping
    work = df.dropna(subset=[x_col]).copy()
    if work.empty:
        return None
    work["_x"] = work[x_col].astype(str).str.strip()
    work = work[work["_x"] != ""]
    if work.empty:
        return None

    if y_col and y_col in work.columns and agg in ("sum", "mean"):
        effective_agg = "mean" if (agg == "sum" and not y_meta.get("summable", False)) else agg
        work["_y"] = _coerce_numeric(work[y_col])
        grouped = (
            work.groupby("_x")["_y"].mean()
            if effective_agg == "mean"
            else work.groupby("_x")["_y"].sum()
        )
        y_unit = y_meta.get("unit", "count")
        y_sym = y_meta.get("currency_symbol") if y_unit == "currency" else None
    else:
        grouped = work.groupby("_x").size()
        y_unit = "count"
        y_sym = None

    grouped = grouped.dropna()
    if len(grouped) == 0:
        return None

    if sort_mode == "x_asc" or is_year_dim:
        grouped = grouped.sort_index(ascending=True)
        if is_year_dim and len(grouped) > 20:
            grouped = grouped.tail(20)
    elif sort_mode == "asc":
        grouped = grouped.sort_values(ascending=True).head(limit)
    else:
        grouped = grouped.sort_values(ascending=False).head(limit)

    total_val = float(grouped.sum()) if float(grouped.sum()) > 0 else 0.0
    rows = []
    for k, v in grouped.items():
        val = _clean_number(v)
        if val is None:
            continue
        pct = round((float(val) / total_val) * 100.0, 1) if total_val > 0 else 0.0
        rows.append({"label": str(k), "value": val, "pct": pct})

    if not rows or (chart_type in ("line", "area") and len(rows) < 2):
        return None

    return {
        "id": chart.get("id", f"ch_{x_col}"),
        "title": chart.get("title", f"{x_col}"),
        "description": chart.get("description", ""),
        "chart_type": chart_type,
        "x_key": "label",
        "y_key": "value",
        "x_label": x_meta.get("display_label", x_col),
        "y_label": y_meta.get("display_label", y_col or "Count"),
        "y_unit": y_unit,
        "currency_symbol": y_sym,
        "data": rows,
    }


def _collect_verified_numbers(kpis: list[dict[str, Any]], charts: list[dict[str, Any]]) -> list[float]:
    nums: list[float] = []
    for k in kpis:
        if isinstance(k.get("value"), (int, float)):
            nums.append(float(k["value"]))
        if isinstance(k.get("delta_pct"), (int, float)):
            nums.append(float(k["delta_pct"]))
            nums.append(abs(float(k["delta_pct"])))
    for ch in charts:
        for d in ch.get("data", [])[:10]:
            for key in ("value", "pct"):
                if isinstance(d.get(key), (int, float)):
                    nums.append(float(d[key]))
    return nums


def _build_neutral_insights(
    kpis: list[dict[str, Any]],
    charts: list[dict[str, Any]],
    entity_plural: str,
) -> list[dict[str, str]]:
    insights: list[dict[str, str]] = []
    for k in kpis[:2]:
        val = k["value"]
        sym = k.get("currency_symbol") or ""
        unit = k.get("unit")
        if unit == "currency":
            fmt = f"{sym}{val:,.2f}"
        elif unit == "percent":
            fmt = f"{val:.1f}%"
        elif isinstance(val, int):
            fmt = f"{val:,}"
        else:
            fmt = f"{val:,.2f}" if isinstance(val, float) else str(val)
        extra = f" ({k['comparison_label']}: {k['delta_pct']:+.1f}%)" if k.get("comparison_label") and k.get("delta_pct") is not None else ""
        insights.append({
            "text": f"{k['label']} is {fmt}{extra}.",
            "category": "growth",
        })

    if charts and charts[0].get("data"):
        ch = charts[0]
        top_row = ch["data"][0]
        if "label" in top_row and "value" in top_row:
            pct_str = f" ({top_row['pct']}%)" if "pct" in top_row else ""
            insights.append({
                "text": f"In '{ch['title']}', '{top_row['label']}' leads with {top_row['value']:,}{pct_str} across {entity_plural}.",
                "category": "product",
            })

    return insights[:3] or [{"text": "Dataset metrics computed successfully.", "category": "growth"}]


async def _generate_grounded_insights(
    understanding: dict[str, Any],
    kpis: list[dict[str, Any]],
    charts: list[dict[str, Any]],
) -> tuple[list[dict[str, str]], bool]:
    if understanding.get("ai_unavailable"):
        return _build_neutral_insights(
            kpis, charts, understanding.get("entity_name_plural", "records")
        ), True

    summary_payload = {
        "domain_label": understanding.get("domain_label"),
        "entity_name": understanding.get("entity_name"),
        "is_business_performance": understanding.get("is_business_performance"),
        "kpis": [
            {
                "label": k["label"],
                "value": k["value"],
                "unit": k["unit"],
                "currency_symbol": k.get("currency_symbol"),
                "delta_pct": k.get("delta_pct"),
                "comparison_label": k.get("comparison_label"),
            }
            for k in kpis
        ],
        "chart_highlights": [
            {"title": c["title"], "y_unit": c.get("y_unit"), "top_items": c["data"][:4]}
            for c in charts[:4]
        ],
    }

    prompt = f"""Write 3 concise plain-language insight cards for this dashboard.

COMPUTED FACTS (cite ONLY these exact numbers and units):
{json_dumps_safe(summary_payload)}

RULES:
1. Never put '$' or money terms on non-currency values.
2. When mentioning a period change, name both periods from comparison_label.
3. Return valid JSON:
{{"insights": [{{"text": "...", "category": "growth|profitability|anomaly|product"}}]}}"""

    try:
        resp = await generate_json(
            "You are a data analyst explaining verified numbers in plain language. Output valid JSON only.",
            prompt,
            max_tokens=900,
            temperature=0.2,
        )
        items = resp.get("insights", [])
        if isinstance(items, list) and len(items) >= 2:
            cleaned = []
            for it in items[:4]:
                if isinstance(it, dict) and it.get("text"):
                    cat = str(it.get("category", "growth")).lower()
                    if cat not in ("growth", "profitability", "anomaly", "product"):
                        cat = "growth"
                    cleaned.append({"text": str(it["text"]).strip(), "category": cat})
            if cleaned:
                return cleaned, False
    except LLMUnavailableError:
        return _build_neutral_insights(
            kpis, charts, understanding.get("entity_name_plural", "records")
        ), True
    except Exception as exc:
        logger.warning("Insight phrasing fallback triggered: %s", exc)

    return _build_neutral_insights(
        kpis, charts, understanding.get("entity_name_plural", "records")
    ), False


def json_dumps_safe(obj: Any) -> str:
    import json
    return json.dumps(obj, indent=2, default=str)


async def build_dashboard_from_understanding(
    df: pd.DataFrame,
    profile: dict[str, Any],
    understanding: dict[str, Any],
    overrides: dict[str, Any] | None = None,
    *,
    skip_ai_insights: bool = False,
    full_filter_options: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Build the full deterministic dashboard payload ready for storage & UI rendering."""
    col_meta, eff = _apply_user_overrides(profile, understanding, overrides)

    # Deduplicate exact rows safely while keeping original row semantics intact
    work_df = df.copy()
    filters_cfg = eff.get("filters") or {}
    date_col = filters_cfg.get("date_column")
    if date_col and date_col not in work_df.columns:
        date_col = None

    # Evaluate KPIs
    kpi_cards: list[dict[str, Any]] = []
    for kp in eff.get("kpis", []):
        evaluated = _evaluate_kpi(kp, work_df, col_meta, date_col)
        if evaluated:
            kpi_cards.append(evaluated)

    # Evaluate Charts
    charts: list[dict[str, Any]] = []
    for cp in eff.get("charts", []):
        evaluated = _evaluate_chart(cp, work_df, col_meta)
        if evaluated:
            charts.append(evaluated)

    # If fewer than 2 charts resolved, supplement with neutral Step 1 charts
    if len(charts) < 2:
        neutral = build_neutral_understanding(profile, ai_unavailable=eff.get("ai_unavailable", False)).model_dump()
        existing_ids = {c["id"] for c in charts}
        for cp in neutral["charts"]:
            if cp["id"] not in existing_ids:
                ev = _evaluate_chart(cp, work_df, col_meta)
                if ev:
                    charts.append(ev)

    # Conditional Health Score (ONLY when is_business_performance == True)
    health_score = None
    if eff.get("is_business_performance"):
        health_score = _compute_health_score(work_df, col_meta, date_col)

    if full_filter_options is not None:
        filter_options = full_filter_options
    else:
        filter_options = {
            "date_column": date_col,
            "date_min": None,
            "date_max": None,
            "categories": [],
        }
        if date_col and date_col in work_df.columns:
            import warnings
            with warnings.catch_warnings():
                warnings.simplefilter("ignore", UserWarning)
                dt = pd.to_datetime(work_df[date_col], errors="coerce").dropna()
            if len(dt) > 0:
                filter_options["date_min"] = dt.min().strftime("%Y-%m-%d")
                filter_options["date_max"] = dt.max().strftime("%Y-%m-%d")

        for cat_col in filters_cfg.get("category_columns", [])[:2]:
            if cat_col in work_df.columns:
                uniq_vals = (
                    work_df[cat_col]
                    .dropna()
                    .astype(str)
                    .str.strip()
                    .loc[lambda s: s != ""]
                    .value_counts()
                    .head(25)
                    .index.tolist()
                )
                if uniq_vals:
                    filter_options["categories"].append({
                        "column": cat_col,
                        "label": col_meta.get(cat_col, {}).get("display_label", cat_col),
                        "values": uniq_vals,
                    })

    if skip_ai_insights:
        insights = _build_neutral_insights(
            kpi_cards, charts, eff.get("entity_name_plural", "records")
        )
        ai_unavailable_insights = False
    else:
        insights, ai_unavailable_insights = await _generate_grounded_insights(eff, kpi_cards, charts)
    ai_unavailable = bool(eff.get("ai_unavailable") or ai_unavailable_insights)

    # Preview rows for View Data tab (up to 250 rows)
    preview_rows: list[dict[str, Any]] = []
    for _, row in work_df.head(250).iterrows():
        rec: dict[str, Any] = {}
        for col, val in row.items():
            try:
                is_na = pd.isna(val)
            except (TypeError, ValueError):
                is_na = False
            if is_na:
                rec[str(col)] = None
            elif isinstance(val, (np.integer,)):
                rec[str(col)] = int(val)
            elif isinstance(val, (np.floating,)):
                f = float(val)
                rec[str(col)] = None if math.isnan(f) else round(f, 4)
            elif isinstance(val, pd.Timestamp):
                rec[str(col)] = val.strftime("%Y-%m-%d")
            else:
                rec[str(col)] = str(val)
        preview_rows.append(rec)

    dashboard_spec_v2 = {
        "version": 2,
        "domain": eff.get("domain", "general_tabular"),
        "domain_label": eff.get("domain_label", "Tabular Dataset"),
        "entity_name": eff.get("entity_name", "record"),
        "entity_name_plural": eff.get("entity_name_plural", "records"),
        "is_business_performance": bool(eff.get("is_business_performance")),
        "summary_sentence": eff.get("summary_sentence", ""),
        "title": eff.get("report_title", profile.get("filename", "Dashboard")),
        "report_title": eff.get("report_title", "Dataset Report"),
        "ai_unavailable": ai_unavailable,
        "row_count": len(work_df),
        "col_count": len(work_df.columns),
        "quality_score": profile.get("quality_score", 100),
        "kpi_cards": kpi_cards,
        "charts": charts[:6],
        "health_score": health_score,
        "filters": filter_options,
        "suggested_questions": eff.get("suggested_questions", []),
        "columns": list(col_meta.values()),
        "preview_rows": preview_rows,
    }

    # Also populate legacy summary columns in metrics_snapshots cleanly without mislabeling non-money as revenue
    rev_col, cost_col = _find_cost_and_revenue_cols(col_meta)
    total_rev = None
    total_profit = None
    if eff.get("is_business_performance") and rev_col and rev_col in work_df.columns:
        total_rev = _clean_number(_coerce_numeric(work_df[rev_col]).sum())
        if cost_col and cost_col in work_df.columns:
            total_profit = _clean_number(
                (_coerce_numeric(work_df[rev_col]).fillna(0) - _coerce_numeric(work_df[cost_col]).fillna(0)).sum()
            )

    metrics_payload = {
        "version": 2,
        "domain": dashboard_spec_v2["domain"],
        "domain_label": dashboard_spec_v2["domain_label"],
        "row_count": len(work_df),
        "orders": len(work_df),
        "revenue": total_rev,
        "profit": total_profit,
        "growth_pct": kpi_cards[0].get("delta_pct") if kpi_cards else None,
        "top_product": None,
        "all_columns": [str(c) for c in work_df.columns],
        "dashboard_spec_v2": dashboard_spec_v2,
    }

    return {
        "metrics": metrics_payload,
        "insights": insights,
        "dashboard_spec_v2": dashboard_spec_v2,
    }


def apply_dashboard_filters(
    df: pd.DataFrame,
    *,
    date_column: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    category_filters: dict[str, str] | None = None,
) -> pd.DataFrame:
    """Filter a DataFrame by optional date bounds and exact category matches."""
    filtered = df.copy()

    if date_column and date_column in filtered.columns and (date_from or date_to):
        import warnings
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            dt = pd.to_datetime(filtered[date_column], errors="coerce")

        mask = dt.notna()
        if date_from:
            start_dt = pd.to_datetime(date_from, errors="coerce")
            if pd.notna(start_dt):
                mask &= dt >= start_dt
        if date_to:
            end_dt = pd.to_datetime(date_to, errors="coerce")
            if pd.notna(end_dt):
                mask &= dt <= end_dt + pd.Timedelta(days=1) - pd.Timedelta(seconds=1)
        filtered = filtered.loc[mask]

    if category_filters:
        for col, val in category_filters.items():
            if not val or val == "__all__" or col not in filtered.columns:
                continue
            filtered = filtered.loc[
                filtered[col].astype(str).str.strip() == str(val).strip()
            ]

    return filtered

