"""Ask-Your-Data Chat Engine (Domain-Agnostic + Streaming).

Computes verified facts from Stage 1 KPIs/charts and targeted Pandas queries
against the active dataset's real columns (supporting any domain: catalogs,
HR, retail, cafe, salon, clinical, etc.), then streams grounded explanations
using Groq <-> Gemini automatic failover.
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any, AsyncIterator

import pandas as pd

from app.services.ai.llm_client import LLMUnavailableError, generate_text, stream_text
from app.services.understanding.profiler import _coerce_numeric

logger = logging.getLogger(__name__)


def _extract_column_stats_for_question(
    question: str,
    df: pd.DataFrame | None,
    metrics: dict[str, Any],
) -> dict[str, Any]:
    """Run targeted deterministic Pandas calculations on columns mentioned or implied by question."""
    if df is None or df.empty:
        return {}

    q = question.lower()
    spec_v2 = metrics.get("dashboard_spec_v2") or {}
    cols_meta = {
        c["column_name"]: c for c in spec_v2.get("columns", [])
    }

    facts: dict[str, Any] = {}
    mentioned_cols: list[str] = []
    for col in df.columns:
        col_str = str(col)
        norm = col_str.lower().replace("_", " ")
        if col_str.lower() in q or norm in q:
            mentioned_cols.append(col_str)

    # Compute rich deterministic stats on mentioned columns (or top numeric/categorical cols)
    target_cols = mentioned_cols[:4] if mentioned_cols else [str(c) for c in df.columns[:6]]

    for col in target_cols:
        meta = cols_meta.get(col, {})
        unit = meta.get("unit", "count" if pd.api.types.is_numeric_dtype(df[col]) else "category")
        summable = meta.get("summable", unit in ("currency", "count"))
        sym = meta.get("currency_symbol") if unit == "currency" else None

        if unit in ("currency", "count", "rating", "percent") or pd.api.types.is_numeric_dtype(df[col]):
            nums = _coerce_numeric(df[col]).dropna()
            if len(nums) > 0:
                entry: dict[str, Any] = {
                    "unit": unit,
                    "currency_symbol": sym,
                    "non_null_count": int(len(nums)),
                    "mean": round(float(nums.mean()), 2),
                    "median": round(float(nums.median()), 2),
                    "min": round(float(nums.min()), 2),
                    "max": round(float(nums.max()), 2),
                }
                if summable:
                    entry["sum"] = round(float(nums.sum()), 2)
                facts[col] = entry
        elif unit in ("category", "dimension") or df[col].nunique(dropna=True) <= 50:
            vc = df[col].dropna().astype(str).str.strip().value_counts()
            facts[col] = {
                "unit": unit,
                "unique_count": int(df[col].nunique(dropna=True)),
                "top_5": [
                    {"value": str(k), "count": int(v)}
                    for k, v in vc.head(5).items()
                ],
                "bottom_5": [
                    {"value": str(k), "count": int(v)}
                    for k, v in vc.tail(5).items()
                ],
            }

    # If question asks for "top" / "highest" / "lowest" across a dimension and a metric
    dim_cols = [
        c["column_name"]
        for c in spec_v2.get("columns", [])
        if c.get("role") == "dimension" and c.get("column_name") in df.columns
    ]
    metric_cols = [
        c["column_name"]
        for c in spec_v2.get("columns", [])
        if c.get("role") == "metric" and c.get("column_name") in df.columns
    ]
    if dim_cols and metric_cols and any(
        w in q for w in ("top", "highest", "most", "lowest", "least", "best", "worst", "by ")
    ):
        d_col = next((c for c in mentioned_cols if c in dim_cols), dim_cols[0])
        m_col = next((c for c in mentioned_cols if c in metric_cols), metric_cols[0])
        m_meta = cols_meta.get(m_col, {})
        use_mean = not m_meta.get("summable", True) or "avg" in q or "average" in q
        try:
            work = df[[d_col]].copy()
            work["_m"] = _coerce_numeric(df[m_col])
            grouped = (
                work.groupby(d_col)["_m"].mean()
                if use_mean
                else work.groupby(d_col)["_m"].sum()
            ).dropna().sort_values(ascending=("lowest" in q or "least" in q or "worst" in q))
            facts[f"{m_col}_by_{d_col}"] = {
                "aggregation": "mean" if use_mean else "sum",
                "unit": m_meta.get("unit", "count"),
                "top_5": [
                    {"group": str(k), "value": round(float(v), 2)}
                    for k, v in grouped.head(5).items()
                ],
            }
        except Exception as exc:
            logger.debug("Grouped chat calc skipped: %s", exc)

    # Row-level top/bottom entity if dataset has a title/name text column
    text_cols = [
        c["column_name"]
        for c in spec_v2.get("columns", [])
        if c.get("type") == "text" and c.get("column_name") in df.columns
    ]
    if text_cols and metric_cols and any(w in q for w in ("highest", "most", "top", "largest", "biggest", "lowest")):
        t_col = text_cols[0]
        m_col = next((c for c in mentioned_cols if c in metric_cols), metric_cols[0])
        try:
            work = df[[t_col]].copy()
            work["_m"] = _coerce_numeric(df[m_col])
            work = work.dropna(subset=["_m"]).sort_values(
                "_m", ascending=("lowest" in q or "least" in q)
            )
            facts[f"records_ranked_by_{m_col}"] = [
                {t_col: str(r[t_col]), m_col: round(float(r["_m"]), 2)}
                for _, r in work.head(5).iterrows()
            ]
        except Exception:
            pass

    return facts


def _build_chat_prompts(
    business_name: str,
    business_type: str,
    question: str,
    metrics: dict[str, Any],
    df: pd.DataFrame | None,
    history: list[dict[str, str]] | None,
) -> tuple[str, str]:
    spec_v2 = metrics.get("dashboard_spec_v2") or {}

    if spec_v2:
        context_data = {
            "workspace": business_name,
            "dataset_title": spec_v2.get("title"),
            "domain_label": spec_v2.get("domain_label"),
            "entity_name": spec_v2.get("entity_name"),
            "row_count": spec_v2.get("row_count"),
            "kpis": spec_v2.get("kpi_cards", []),
            "charts_summary": [
                {
                    "title": c.get("title"),
                    "y_unit": c.get("y_unit"),
                    "currency_symbol": c.get("currency_symbol"),
                    "top_points": c.get("data", [])[:8],
                }
                for c in spec_v2.get("charts", [])
            ],
            "columns": [
                {
                    "name": c.get("column_name"),
                    "label": c.get("display_label"),
                    "unit": c.get("unit"),
                    "role": c.get("role"),
                    "missing_pct": c.get("missing_pct"),
                }
                for c in spec_v2.get("columns", [])
            ],
            "targeted_calculations": _extract_column_stats_for_question(question, df, metrics),
        }
    else:
        context_data = {
            "workspace": business_name,
            "business_type": business_type,
            "available_metrics": {
                k: metrics.get(k)
                for k in (
                    "domain",
                    "row_count",
                    "revenue",
                    "profit",
                    "orders",
                    "average_order_value",
                    "profit_margin",
                    "growth_pct",
                    "top_products",
                    "customer_count",
                    "repeat_customer_rate",
                )
                if metrics.get(k) is not None
            },
            "columns": [str(c) for c in df.columns] if df is not None else metrics.get("all_columns", []),
            "targeted_calculations": _extract_column_stats_for_question(question, df, metrics),
        }

    history_lines = []
    for msg in (history or [])[-8:]:
        role_lbl = "User" if msg.get("role") == "user" else "Assistant"
        history_lines.append(f"{role_lbl}: {msg.get('content', '')}")
    history_block = "\n".join(history_lines)

    system_prompt = """You are Businexa AI, an accurate data analyst answering questions about the user's currently selected dataset.

STRICT RULES:
1. Ground every number in the Verified Dataset Facts JSON provided. Never invent or guess numbers.
2. Respect units strictly: only use '$' or currency formatting for columns whose unit is 'currency'. Never put '$' on votes, counts, ratings, ages, or years.
3. If the dataset lacks the columns needed to answer (for example, asking about profit when no cost/price column exists), clearly explain which column is missing and what the dataset DOES contain.
4. Give complete, clear, well-structured answers (never cut off mid-sentence). Use bullet points when listing multiple items."""

    user_prompt = f"""Dataset Context & Verified Calculations:
{json.dumps(context_data, indent=2, default=str)}

{f"Recent Conversation for This Dataset:{chr(10)}{history_block}{chr(10)}" if history_block else ""}Current Question:
"{question}"
"""
    return system_prompt, user_prompt


async def generate_chat_answer(
    business_name: str,
    business_type: str,
    question: str,
    metrics: dict[str, Any],
    df: pd.DataFrame | None = None,
    history: list[dict[str, str]] | None = None,
) -> str:
    """Non-streaming chat answer using verified computations + Groq/Gemini failover."""
    system_prompt, user_prompt = _build_chat_prompts(
        business_name, business_type, question, metrics, df, history
    )
    try:
        answer = await generate_text(system_prompt, user_prompt, max_tokens=2048)
        return answer.strip()
    except LLMUnavailableError:
        return (
            "The AI assistant is temporarily busy right now. "
            "Your dataset metrics are unaffected — please click Retry in a moment."
        )


async def stream_chat_answer(
    business_name: str,
    business_type: str,
    question: str,
    metrics: dict[str, Any],
    df: pd.DataFrame | None = None,
    history: list[dict[str, str]] | None = None,
) -> AsyncIterator[str]:
    """Stream verified chat answer chunks from Groq <-> Gemini failover."""
    system_prompt, user_prompt = _build_chat_prompts(
        business_name, business_type, question, metrics, df, history
    )
    async for chunk in stream_text(system_prompt, user_prompt, max_tokens=2048):
        yield chunk
