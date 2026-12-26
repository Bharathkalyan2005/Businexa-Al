"""
AI Insights Generator — Stage 2 Grounded Insights
=================================================
Calls LLM with Stage 1 profile output only (no raw rows).
Generates 2-4 plain-language insight cards citing real computed metrics.
Enforces strict number validation: if LLM references unverified numbers,
rejects and retries once before falling back to:
"No notable insights for this dataset yet."
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any

import httpx

from app.config import settings
from app.services.ai.gemini import call_llm

logger = logging.getLogger(__name__)

FALLBACK_INSIGHT = [
    {
        "text": "No notable insights for this dataset yet.",
        "category": "anomaly",
    }
]


def extract_numbers_from_text(text: str) -> list[float]:
    """Extract numeric values from plain text including currencies and percentages."""
    matches = re.finditer(
        r"(?:[\$€£])?\s*(-?\d{1,3}(?:,\d{3})*(?:\.\d+)?|-?\d+(?:\.\d+)?)\s*(%|[kKmMbB])?",
        text,
    )
    nums: list[float] = []
    for m in matches:
        raw_num = m.group(1).replace(",", "")
        try:
            val = float(raw_num)
        except ValueError:
            continue
        suffix = (m.group(2) or "").lower()
        if suffix == "%":
            nums.append(val)
        elif suffix == "k":
            nums.append(val * 1000.0)
            nums.append(val)
        elif suffix == "m":
            nums.append(val * 1_000_000.0)
            nums.append(val)
        elif suffix == "b":
            nums.append(val * 1_000_000_000.0)
            nums.append(val)
        else:
            nums.append(val)
    return nums


def get_allowed_metrics_numbers(metrics: dict[str, Any]) -> list[float]:
    """Collect all valid numbers from Stage 1 metrics."""
    allowed: list[float] = []

    scalar_keys = [
        "revenue",
        "profit",
        "orders",
        "average_order_value",
        "profit_margin",
        "growth_pct",
        "total_quantity",
        "customer_count",
        "repeat_customer_rate",
        "row_count",
    ]
    for k in scalar_keys:
        v = metrics.get(k)
        if isinstance(v, (int, float)):
            allowed.append(float(v))

    for idx, p in enumerate(metrics.get("top_products", []), 1):
        if "revenue" in p and isinstance(p["revenue"], (int, float)):
            allowed.append(float(p["revenue"]))
        if "pct_of_total" in p and isinstance(p["pct_of_total"], (int, float)):
            allowed.append(float(p["pct_of_total"]))
        allowed.append(float(idx))

    for item in metrics.get("revenue_by_month", []):
        if "revenue" in item and isinstance(item["revenue"], (int, float)):
            allowed.append(float(item["revenue"]))
    for item in metrics.get("revenue_by_day", []):
        if "revenue" in item and isinstance(item["revenue"], (int, float)):
            allowed.append(float(item["revenue"]))
    for item in metrics.get("profit_by_day", []):
        if "profit" in item and isinstance(item["profit"], (int, float)):
            allowed.append(float(item["profit"]))

    return allowed


def is_number_grounded(num: float, allowed: list[float]) -> bool:
    """Check if number matches any computed metric within strict precision tolerance."""
    for a in allowed:
        if abs(num - a) < 1e-3:
            return True
        # Allow small rounding for large metrics (e.g., 73.18M vs 73182165)
        if a != 0 and abs(num - a) / abs(a) < 0.005:
            return True
        # Allow percentage form (e.g., 0.15 vs 15.0 or 15.2 vs 15)
        if abs(num * 100.0 - a) < 0.5 or abs(num - a * 100.0) < 0.5:
            return True
        # Integer rounding match
        if abs(round(num) - round(a)) == 0 and abs(num - a) < 1.0:
            return True
    return False


def validate_insights(
    insights: list[dict[str, str]],
    allowed_numbers: list[float],
    domain: str | None = None,
) -> tuple[bool, str]:
    """
    Validate that:
    1. There are 2-4 insight cards.
    2. Every insight cites at least one number from Stage 1.
    3. No insight references numbers that do not exist in Stage 1 profile.
    4. For non-commerce domains (HR, entertainment), no sales vocabulary is used.
    """
    if not (2 <= len(insights) <= 4):
        return False, f"Expected 2-4 insights, got {len(insights)}"

    non_commerce_domains = {"hr_analytics", "entertainment", "healthcare"}
    forbidden_sales = ["revenue", "profit", "order", "orders", "top product", "top seller", "customer", "customers", "shopper", "shoppers", "transaction", "transactions"]

    for idx, item in enumerate(insights, 1):
        text = item.get("text", "").strip()
        if not text:
            return False, f"Insight {idx} text is empty"

        if domain in non_commerce_domains:
            lower = text.lower()
            found_words = [w for w in forbidden_sales if re.search(r'\b' + re.escape(w) + r'\b', lower)]
            if found_words:
                return False, f"Insight {idx} contained forbidden sales terms {found_words} for domain '{domain}'"

        nums = extract_numbers_from_text(text)
        if not nums:
            return False, f"Insight {idx} does not cite any numeric figure from Stage 1 metrics"

        # Check if at least one number matches
        has_valid_num = False
        for n in nums:
            if is_number_grounded(n, allowed_numbers):
                has_valid_num = True
            else:
                # Disallow ungrounded numbers (unless small ordinal 1-4 for top rank)
                if n in (1.0, 2.0, 3.0, 4.0):
                    continue
                return False, f"Insight {idx} references unverified number {n}"

        if not has_valid_num:
            return False, f"Insight {idx} cited numbers that do not match Stage 1 metrics"

    return True, "Valid"


def _format_stage1_summary(metrics: dict[str, Any], domain: str | None = None) -> str:
    """Format ONLY Stage 1 profile numbers for LLM prompt with domain vocabulary."""
    parts = []
    is_hr = (domain == "hr_analytics")
    is_media = (domain == "entertainment")

    if is_hr:
        if metrics.get("revenue") is not None:
            parts.append(f"- Total Workforce Compensation: ${metrics['revenue']:,.2f}")
        if metrics.get("orders") is not None:
            parts.append(f"- Total Headcount / Employees: {metrics['orders']:,}")
        if metrics.get("average_order_value") is not None:
            parts.append(f"- Average Monthly Salary: ${metrics['average_order_value']:,.2f}")
        if metrics.get("total_quantity") is not None:
            parts.append(f"- Total Recorded Staff: {metrics['total_quantity']:,}")
        if metrics.get("customer_count") is not None:
            parts.append(f"- Unique Personnel: {metrics['customer_count']:,}")
        if metrics.get("repeat_customer_rate") is not None:
            parts.append(f"- Staff Retention Rate: {metrics['repeat_customer_rate']:.1f}%")

        top_p = metrics.get("top_products", [])
        if top_p:
            parts.append("- Top Demographic / Department Segments by Compensation:")
            for idx, p in enumerate(top_p[:3], 1):
                parts.append(
                    f"  {idx}. {p.get('product')}: ${p.get('revenue', 0):,.2f} ({p.get('pct_of_total', 0):.1f}% of total compensation)"
                )
        return "\n".join(parts)

    if is_media:
        if metrics.get("orders") is not None:
            parts.append(f"- Total Titles / Catalog Size: {metrics['orders']:,}")
        if metrics.get("revenue") is not None:
            parts.append(f"- Total Audience Engagement / Votes: {int(metrics['revenue']):,}")
        if metrics.get("average_order_value") is not None:
            parts.append(f"- Average Votes per Title: {int(metrics['average_order_value']):,}")
        if metrics.get("customer_count") is not None:
            parts.append(f"- Unique Content Regions / Types: {metrics['customer_count']:,}")

        top_p = metrics.get("top_products", [])
        if top_p:
            parts.append("- Content Format Breakdown:")
            for idx, p in enumerate(top_p[:3], 1):
                parts.append(
                    f"  {idx}. {p.get('product')}: {int(p.get('revenue', 0)):,} votes ({p.get('pct_of_total', 0):.1f}% of catalog)"
                )
        return "\n".join(parts)

    # Standard Commerce Format
    if metrics.get("revenue") is not None:
        parts.append(f"- Total Revenue: ${metrics['revenue']:,.2f}")
    if metrics.get("profit") is not None:
        parts.append(f"- Net Profit: ${metrics['profit']:,.2f}")
    if metrics.get("orders") is not None:
        parts.append(f"- Total Orders/Transactions: {metrics['orders']:,}")
    if metrics.get("average_order_value") is not None:
        parts.append(f"- Average Order Value: ${metrics['average_order_value']:,.2f}")
    if metrics.get("profit_margin") is not None:
        parts.append(f"- Profit Margin: {metrics['profit_margin']:.1f}%")
    if metrics.get("growth_pct") is not None:
        parts.append(f"- Revenue Growth: {metrics['growth_pct']:.1f}%")
    if metrics.get("total_quantity") is not None:
        parts.append(f"- Total Quantity Sold/Logged: {metrics['total_quantity']:,}")
    if metrics.get("customer_count") is not None:
        parts.append(f"- Total Customers: {metrics['customer_count']:,}")
    if metrics.get("repeat_customer_rate") is not None:
        parts.append(f"- Repeat Customer Rate: {metrics['repeat_customer_rate']:.1f}%")

    top_p = metrics.get("top_products", [])
    if top_p:
        parts.append("- Top Performers:")
        for idx, p in enumerate(top_p[:3], 1):
            parts.append(
                f"  {idx}. {p.get('product')}: ${p.get('revenue', 0):,.2f} ({p.get('pct_of_total', 0):.1f}% of total)"
            )

    return "\n".join(parts)


def _build_insights_prompt(
    business_name: str,
    business_type: str,
    stage1_summary: str,
    domain: str | None = None,
    domain_display: str | None = None,
    retry_reason: str | None = None,
) -> str:
    domain_str = domain_display or business_type
    is_non_commerce = domain in ("hr_analytics", "healthcare", "entertainment", "finance")

    domain_rules = ""
    if is_non_commerce and domain == "hr_analytics":
        domain_rules = """
DOMAIN VOCABULARY GUARD:
- This is an HR & Workforce Analytics dataset.
- DO NOT use words like "products", "sales", "revenue", "orders", "shoppers", or "customers".
- Use workforce language: "employees", "headcount", "payroll", "compensation", "demographic segments", "departments".
"""
    elif is_non_commerce and domain == "entertainment":
        domain_rules = """
DOMAIN VOCABULARY GUARD:
- This is a Media & Entertainment Catalog dataset (e.g. streaming titles).
- DO NOT use words like "products", "sales", "revenue", "orders", "shoppers", "profit", or "customers".
- Use entertainment catalog language: "titles", "catalog", "movies", "TV shows", "audience votes", "viewer engagement", "content formats".
"""

    prompt = f"""You are a senior business intelligence analyst.
Generate 2 to 4 plain-language insight cards for the dashboard of "{business_name}" (Domain: {domain_str}).

STRICT RULES:
1. Every insight MUST cite at least one real number from the Stage 1 profile summary below.
2. NEVER cite or invent any number that is not listed in the Stage 1 summary. If you invent or round numbers inaccurately, the system will reject your response.
3. Plain-language callouts only: focus on notable patterns, cohort comparisons, top segments, and key totals.
4. Output MUST be valid JSON in this exact structure:
{{
  "insights": [
    {{
      "text": "Total compensation reached $12,450.00 across 150 employees this period.",
      "category": "growth"
    }},
    {{
      "text": "The Engineering cohort represents the highest allocation at $4,500.00 (36.1% of total compensation).",
      "category": "product"
    }}
  ]
}}
Categories must be one of: "growth", "profitability", "anomaly", "product".
Exactly 2, 3, or 4 insight items.
{domain_rules}

STAGE 1 VERIFIED PROFILE SUMMARY:
{stage1_summary}
"""
    if retry_reason:
        prompt += f"\n\nIMPORTANT PREVIOUS ATTEMPT FAILED: {retry_reason}. Fix this immediately and use only the numbers above."

    return prompt


async def generate_ai_insights(
    business_name: str,
    business_type: str,
    metrics: dict[str, Any],
    domain: str | None = None,
    domain_display: str | None = None,
) -> list[dict[str, str]]:
    """
    Generate 2-4 grounded insight cards from Stage 1 profile.
    Retries once on invalid number citation, then falls back to default.
    """
    allowed_numbers = get_allowed_metrics_numbers(metrics)
    if not allowed_numbers:
        logger.info("No numeric metrics available in Stage 1 profile for insights.")
        return FALLBACK_INSIGHT

    summary = _format_stage1_summary(metrics, domain=domain)
    if not summary:
        return FALLBACK_INSIGHT

    # Attempt 1: Call LLM
    first_prompt = _build_insights_prompt(
        business_name, business_type, summary, domain=domain, domain_display=domain_display
    )
    raw_response = await _call_llm_json(first_prompt)
    insights = _parse_insights(raw_response)

    valid, reason = validate_insights(insights, allowed_numbers, domain=domain)
    if valid:
        logger.info("Generated %d verified AI insights on attempt 1", len(insights))
        return insights

    logger.warning("AI Insights attempt 1 rejected (%s). Retrying once...", reason)

    # Attempt 2: Retry once with feedback
    retry_prompt = _build_insights_prompt(
        business_name, business_type, summary, domain=domain, domain_display=domain_display, retry_reason=reason
    )
    raw_response_retry = await _call_llm_json(retry_prompt)
    insights_retry = _parse_insights(raw_response_retry)

    valid_retry, reason_retry = validate_insights(insights_retry, allowed_numbers, domain=domain)
    if valid_retry:
        logger.info("Generated %d verified AI insights on retry", len(insights_retry))
        return insights_retry

    logger.warning(
        "AI Insights attempt 2 rejected (%s). Falling back to standard message.",
        reason_retry,
    )
    return FALLBACK_INSIGHT


def _parse_insights(data: Any) -> list[dict[str, str]]:
    """Extract list of {text, category} from parsed JSON response."""
    if not isinstance(data, dict):
        return []
    items = data.get("insights", [])
    if not isinstance(items, list):
        return []
    result: list[dict[str, str]] = []
    for it in items:
        if isinstance(it, dict) and "text" in it:
            cat = str(it.get("category", "growth")).lower()
            if cat not in ("growth", "profitability", "anomaly", "product"):
                cat = "growth"
            result.append({
                "text": str(it["text"]).strip(),
                "category": cat,
            })
    return result


async def _call_llm_json(prompt: str) -> dict[str, Any] | None:
    """Call unified Groq <-> Gemini JSON client with automatic failover."""
    from app.services.ai.llm_client import LLMUnavailableError, generate_json

    try:
        return await generate_json(
            "You are a business intelligence assistant that outputs strict JSON.",
            prompt,
            max_tokens=1200,
            temperature=0.2,
        )
    except LLMUnavailableError as exc:
        logger.warning("All AI providers failed for JSON insight call: %s", exc)
        return None
    except Exception as exc:
        logger.warning("Unexpected JSON insight call error: %s", exc)
        return None
