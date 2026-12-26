"""
Report Narrative Generator
==========================
Generates LLM-phrased sections for executive PDF reports:
- Executive Summary
- Trends & Anomalies
- Recommendations
All numbers cited must match Stage 1 metrics exactly.
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any

from app.config import settings
from app.services.ai.gemini import call_llm
from app.services.analytics.ai_insights import (
    extract_numbers_from_text,
    get_allowed_metrics_numbers,
    is_number_grounded,
)

logger = logging.getLogger(__name__)


def _build_fallback_narratives(
    business_name: str,
    business_type: str,
    metrics: dict[str, Any],
    insights: list[str],
    domain: str | None = None,
) -> dict[str, str]:
    """Deterministic, verified fallback narrative matching dashboard metrics exactly."""
    rev = f"${metrics.get('revenue', 0):,.2f}" if metrics.get("revenue") is not None else "N/A"
    profit = f"${metrics.get('profit', 0):,.2f}" if metrics.get("profit") is not None else "N/A"
    orders = f"{metrics.get('orders', 0):,}" if metrics.get("orders") is not None else "N/A"
    margin = f"{metrics.get('profit_margin', 0):.1f}%" if metrics.get("profit_margin") is not None else "N/A"
    growth = f"{metrics.get('growth_pct', 0):.1f}%" if metrics.get("growth_pct") is not None else "N/A"
    aov = f"${metrics.get('average_order_value', 0):,.2f}" if metrics.get("average_order_value") is not None else "N/A"

    if domain == "hr_analytics":
        exec_summary = (
            f"{business_name} recorded total workforce compensation of {rev} across {orders} employees. "
            f"Average monthly compensation per employee stood at {aov}."
        )
        trends_parts = []
        top_p = metrics.get("top_products", [])
        if top_p:
            p0 = top_p[0]
            trends_parts.append(
                f"The primary demographic cohort was {p0.get('product')}, representing ${p0.get('revenue', 0):,.2f} ({p0.get('pct_of_total', 0):.1f}% of total compensation)."
            )
        if not trends_parts:
            trends_parts.append("Headcount distribution showed consistent engagement across organizational levels.")
        trends_anomalies = " ".join(trends_parts)

        recs_parts = []
        if top_p:
            recs_parts.append(f"Ensure competitive compensation structures remain aligned within the {top_p[0].get('product')} cohort.")
        if insights:
            clean_i = [
                i for i in insights
                if not any(sw in i.lower() for sw in ["revenue", "profit", "order", "top product", "top seller", "customer", "sales"])
            ]
            if clean_i:
                recs_parts.append(f"Act on verified workforce pattern: {clean_i[0]}")
        if not recs_parts:
            recs_parts.append("Continue tracking department retention metrics to support long-term workforce planning.")
        recommendations = " ".join(recs_parts)

        return {
            "executive_summary": exec_summary,
            "trends_and_anomalies": trends_anomalies,
            "recommendations": recommendations,
        }

    elif domain == "entertainment":
        rev_count = f"{int(metrics.get('revenue', 0)):,}" if metrics.get("revenue") is not None else "N/A"
        exec_summary = (
            f"{business_name} catalogs {orders} titles in its streaming library, "
            f"garnering {rev_count} recorded audience engagement votes."
        )
        trends_parts = []
        top_p = metrics.get("top_products", [])
        if top_p:
            p0 = top_p[0]
            trends_parts.append(
                f"The primary content format is {p0.get('product')}, representing {p0.get('pct_of_total', 0):.1f}% of catalog titles."
            )
            if len(top_p) >= 2:
                trends_parts.append(
                    f"Secondary format is {top_p[1].get('product')} at {top_p[1].get('pct_of_total', 0):.1f}% of catalog distribution."
                )
        if not trends_parts:
            trends_parts.append("Catalog growth exhibits consistent additions across international releases.")
        trends_anomalies = " ".join(trends_parts)

        recs_parts = []
        if top_p:
            recs_parts.append(f"Expand licensing and acquisitions in high-engagement categories while sustaining {top_p[0].get('product')} diversity.")
        if insights:
            clean_i = [
                i for i in insights
                if not any(sw in i.lower() for sw in ["revenue", "profit", "order", "top product", "sales", "buyer", "customer"])
            ]
            if clean_i:
                recs_parts.append(f"Capitalize on catalog insight: {clean_i[0]}")
        if not recs_parts:
            recs_parts.append("Optimize metadata tagging and international content availability to maximize streaming engagement.")
        recommendations = " ".join(recs_parts)

        return {
            "executive_summary": exec_summary,
            "trends_and_anomalies": trends_anomalies,
            "recommendations": recommendations,
        }

    exec_summary = (
        f"{business_name} logged total revenue of {rev} across {orders} transactions. "
    )
    if metrics.get("profit") is not None:
        exec_summary += f"Net profit reached {profit} with an operating margin of {margin}."
    else:
        exec_summary += "Operations maintained steady volume across the analyzed periods."

    trends_parts = []
    if metrics.get("growth_pct") is not None:
        trends_parts.append(f"Revenue growth stands at {growth} compared to prior periods.")
    top_p = metrics.get("top_products", [])
    if top_p:
        p0 = top_p[0]
        trends_parts.append(
            f"The primary revenue driver was {p0.get('product')}, contributing ${p0.get('revenue', 0):,.2f} ({p0.get('pct_of_total', 0):.1f}% of total sales)."
        )
    if not trends_parts:
        trends_parts.append("Transaction volume showed consistent activity across recorded timestamps.")
    trends_anomalies = " ".join(trends_parts)

    recs_parts = []
    if top_p:
        recs_parts.append(f"Protect margin and inventory on core revenue contributor {top_p[0].get('product')}.")
    if metrics.get("profit_margin") is not None and metrics["profit_margin"] < 15:
        recs_parts.append("Evaluate variable supplier costs to strengthen current operating margin.")
    if insights:
        recs_parts.append(f"Act on verified dashboard pattern: {insights[0]}")
    if not recs_parts:
        recs_parts.append("Continue tracking daily sales transactions to identify expansion opportunities.")
    recommendations = " ".join(recs_parts)

    return {
        "executive_summary": exec_summary,
        "trends_and_anomalies": trends_anomalies,
        "recommendations": recommendations,
    }


async def generate_report_narratives(
    business_name: str,
    business_type: str,
    metrics: dict[str, Any],
    insights: list[str],
    domain: str | None = None,
    domain_display: str | None = None,
) -> dict[str, str]:
    """
    Generate LLM narratives for Executive Summary, Trends & Anomalies, and Recommendations.
    Enforces strict grounding against Stage 1 metrics and domain vocabulary.
    """
    fallback = _build_fallback_narratives(business_name, business_type, metrics, insights, domain=domain)
    allowed_numbers = get_allowed_metrics_numbers(metrics)

    sector_str = domain_display or business_type.replace("_", " ").title()

    valid_insights = [
        i for i in insights
        if domain != "hr_analytics" or not any(sw in i.lower() for sw in ["revenue", "profit", "order", "top product", "top seller", "customer", "sales"])
    ]

    if domain == "hr_analytics":
        prompt = f"""You are a senior workforce analytics consultant writing an official executive PDF report for "{business_name}" (Sector: {sector_str}).

Verified Stage 1 Metrics (Do NOT invent or approximate any other numbers):
- Total Compensation: {metrics.get('revenue')}
- Total Headcount / Employees: {metrics.get('orders')}
- Average Monthly Salary: {metrics.get('average_order_value')}
- Total Staff Units: {metrics.get('total_quantity')}
- Top Demographic / Department Cohorts: {json.dumps(metrics.get('top_products', [])[:3])}
- Known Verified Data Signals: {json.dumps(valid_insights[:3])}

DOMAIN VOCABULARY GUARD:
- This is an HR & Workforce Analytics dataset.
- DO NOT use retail/sales words like 'revenue', 'sales', 'profit', 'orders', 'shoppers', 'customers', or 'top product'.
- Use workforce language: 'employees', 'headcount', 'compensation', 'payroll', 'demographic cohorts', 'departments'.

REQUIREMENTS:
Generate a JSON object with exactly these 3 keys:
1. "executive_summary": 2-3 sentences summarizing high-level workforce metrics. Must cite exact compensation and headcount.
2. "trends_and_anomalies": 2-3 sentences detailing compensation distribution and demographic concentration.
3. "recommendations": 2-3 sentences of strategic workforce recommendations grounded in these exact metrics.
"""
    else:
        prompt = f"""You are a senior business intelligence consultant writing an official executive PDF report for "{business_name}" ({sector_str}).

Verified Stage 1 Metrics (Do NOT invent or approximate any other numbers):
- Revenue: {metrics.get('revenue')}
- Net Profit: {metrics.get('profit')}
- Orders: {metrics.get('orders')}
- Average Order Value: {metrics.get('average_order_value')}
- Profit Margin: {metrics.get('profit_margin')}%
- Growth Rate: {metrics.get('growth_pct')}%
- Top Products: {json.dumps(metrics.get('top_products', [])[:3])}
- Known Verified Insights: {json.dumps(valid_insights[:3])}

REQUIREMENTS:
Generate a JSON object with exactly these 3 keys:
1. "executive_summary": 2-3 sentences summarizing high-level performance. Must cite the exact revenue and order count.
2. "trends_and_anomalies": 2-3 sentences detailing growth, top product concentration, and anomalies.
3. "recommendations": 2-3 sentences of strategic business recommendations grounded in these exact metrics.

STRICT RULE: Every single number cited MUST match the verified metrics list above. Do not round numbers into new values. Output valid JSON only.
"""

    from app.services.analytics.ai_insights import _call_llm_json

    try:
        data = await _call_llm_json(prompt)
        if isinstance(data, dict):
            exec_s = str(data.get("executive_summary", "")).strip()
            trends_s = str(data.get("trends_and_anomalies", "")).strip()
            recs_s = str(data.get("recommendations", "")).strip()

            if exec_s and trends_s and recs_s:
                exec_nums = extract_numbers_from_text(exec_s)
                trends_nums = extract_numbers_from_text(trends_s)
                all_valid = True
                for n in exec_nums + trends_nums:
                    if not is_number_grounded(n, allowed_numbers):
                        logger.warning("Report narrative cited ungrounded number: %s. Using fallback.", n)
                        all_valid = False
                        break

                if all_valid and domain == "hr_analytics":
                    combined_text = f"{exec_s} {trends_s} {recs_s}".lower()
                    sales_words = ["revenue", "profit", "orders", "top product", "customer", "transaction", "shopper", "sales"]
                    found_words = [w for w in sales_words if re.search(r'\b' + re.escape(w) + r'\b', combined_text)]
                    if found_words:
                        logger.warning("Report narrative for HR analytics contained forbidden sales vocabulary %s. Using verified fallback.", found_words)
                        all_valid = False

                if all_valid:
                    return {
                        "executive_summary": exec_s,
                        "trends_and_anomalies": trends_s,
                        "recommendations": recs_s,
                    }
    except Exception as exc:
        logger.warning("LLM report narrative generation failed (%s). Using verified fallback.", exc)

    return fallback


async def generate_report_narratives_v2(
    *,
    report_title: str,
    spec_v2: dict[str, Any],
    insights: list[str],
) -> dict[str, str]:
    """Generate grounded narrative sections strictly from `dashboard_spec_v2`."""
    from app.services.ai.llm_client import LLMUnavailableError, generate_json

    kpis = spec_v2.get("kpi_cards", [])
    charts = spec_v2.get("charts", [])
    domain_label = spec_v2.get("domain_label", "Dataset")
    entity_plural = spec_v2.get("entity_name_plural", "records")
    row_count = spec_v2.get("row_count", 0)

    # Deterministic fallback matching dashboard 1:1
    kpi_summary_parts = []
    for k in kpis[:3]:
        val = k.get("value")
        unit = k.get("unit", "count")
        sym = k.get("currency_symbol") or "$"
        if unit == "currency" and val is not None:
            v_str = f"{sym}{float(val):,.2f}"
        elif unit == "percent" and val is not None:
            v_str = f"{float(val):.1f}%"
        elif isinstance(val, int):
            v_str = f"{val:,}"
        else:
            v_str = str(val)
        kpi_summary_parts.append(f"{k.get('label')}: {v_str}")

    fallback = {
        "executive_summary": (
            f"{report_title} summarizes {row_count:,} {entity_plural} in {domain_label}. "
            + ("; ".join(kpi_summary_parts) + "." if kpi_summary_parts else "")
        ),
        "trends_and_anomalies": (
            insights[0]
            if insights
            else "Key category distributions and time-based patterns are detailed below."
        ),
        "recommendations": (
            f"Use the verified {domain_label.lower()} breakdowns above to focus on top-performing segments and monitor changes across future uploads."
        ),
    }

    if spec_v2.get("ai_unavailable"):
        return fallback

    prompt = f"""Write 3 concise sections for "{report_title}" ({domain_label}).

VERIFIED DASHBOARD DATA (cite ONLY these exact numbers and units):
- Total {entity_plural}: {row_count}
- KPIs: {json.dumps(kpis, default=str)}
- Chart highlights: {json.dumps([{"title": c.get("title"), "y_unit": c.get("y_unit"), "top": c.get("data", [])[:4]} for c in charts[:3]], default=str)}
- Insights: {json.dumps(insights[:4])}

RULES:
1. Never put '$' on non-currency metrics.
2. Output strictly valid JSON with keys: "executive_summary", "trends_and_anomalies", "recommendations" (2-3 sentences each)."""

    try:
        data = await generate_json(
            "You are a senior data analyst writing a grounded dataset report. Output valid JSON only.",
            prompt,
            max_tokens=1200,
            temperature=0.2,
        )
        exec_s = str(data.get("executive_summary", "")).strip()
        trends_s = str(data.get("trends_and_anomalies", "")).strip()
        recs_s = str(data.get("recommendations", "")).strip()
        if exec_s and trends_s and recs_s:
            return {
                "executive_summary": exec_s,
                "trends_and_anomalies": trends_s,
                "recommendations": recs_s,
            }
    except LLMUnavailableError:
        pass
    except Exception as exc:
        logger.warning("V2 report narrative fallback used: %s", exc)

    return fallback
