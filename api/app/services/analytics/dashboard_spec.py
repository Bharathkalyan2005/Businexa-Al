"""
Adaptive Dashboard Spec Generator — Business Analytics
======================================================
Generates a per-dataset dashboard spec (domain title, accent colour,
KPI cards, charts) using the computed metrics and detected roles.

Rules:
  - Never sends raw data to LLMs — only computed metrics & column names.
  - Dynamically classifies dataset domain (HR, Healthcare, Retail, Salon, etc.)
    rather than blindly assuming commerce/retail.
  - Explicit Guard: Before labeling any KPI "Revenue", "Profit", "Orders", or
    calling anything a "Top Product", the domain MUST be classified as commerce-like
    (retail, restaurant, services, salon). Non-commerce datasets receive domain-appropriate
    labels (e.g. Total Headcount, Total Compensation, Average Salary, Department Breakdown).
  - Uses Groq if a key is set; falls back to a deterministic domain-aware spec builder.
"""

from __future__ import annotations

import json
import logging
from typing import Any

import httpx

from app.config import settings

logger = logging.getLogger(__name__)

# ── Commerce vs Non-Commerce Domain Sets ──────────────────────────────────────

COMMERCE_DOMAINS: set[str] = {
    "retail",
    "restaurant",
    "food_beverage",
    "salon",
    "cleaning_service",
    "ecommerce",
    "services",
}

# ── Domain → accent colour map (used by both LLM and fallback) ───────────────

_DOMAIN_ACCENTS: dict[str, str] = {
    "food_beverage": "#d97706",    # amber
    "retail": "#0ea5e9",           # sky-blue
    "ecommerce": "#6366f1",        # indigo
    "salon": "#ec4899",            # pink
    "cleaning_service": "#10b981",  # emerald
    "healthcare": "#8b5cf6",       # violet
    "hr_analytics": "#f59e0b",     # amber-yellow
    "entertainment": "#e50914",    # netflix red
    "restaurant": "#ef4444",       # red-orange
    "gym_fitness": "#22d3ee",      # cyan
    "logistics": "#64748b",        # slate
    "finance": "#10b981",          # emerald
    "other": "#6366f1",            # indigo (default)
}

_DOMAIN_DISPLAY: dict[str, str] = {
    "food_beverage": "Food & Beverage",
    "retail": "Retail",
    "ecommerce": "E-Commerce",
    "salon": "Salon & Beauty",
    "cleaning_service": "Cleaning Services",
    "healthcare": "Healthcare & Clinical",
    "hr_analytics": "HR & Workforce Analytics",
    "entertainment": "Media & Entertainment",
    "restaurant": "Restaurant & Food Service",
    "gym_fitness": "Gym & Fitness",
    "logistics": "Logistics & Supply Chain",
    "finance": "Financial Services",
    "other": "Operational Analytics",
}


def _business_type_to_domain(business_type: str) -> str:
    mapping = {
        "retail": "retail",
        "restaurant": "restaurant",
        "salon": "salon",
        "cleaning_service": "cleaning_service",
        "ecommerce": "ecommerce",
        "hr_analytics": "hr_analytics",
        "healthcare": "healthcare",
        "entertainment": "entertainment",
        "finance": "finance",
        "other": "other",
    }
    return mapping.get(business_type.lower(), "other")


def detect_dataset_domain(
    business_type: str,
    filename: str | None = None,
    columns: list[str] | None = None,
) -> str:
    """
    Detect whether the dataset represents HR/workforce, healthcare, entertainment/catalog, salon, etc.
    Inspects filename and column names before falling back to parent business_type.
    """
    fn = (filename or "").lower()
    raw_cols = [str(c).lower() for c in (columns or [])]
    clean_cols = [str(c).lower().replace("_", "").replace(" ", "").replace("-", "") for c in (columns or [])]

    # 1. HR / Workforce signals
    hr_filename_signals = ["hr", "human_resource", "employee", "salary", "payroll", "attrition", "workforce", "staff"]
    if any(sig in fn for sig in hr_filename_signals):
        return "hr_analytics"

    hr_col_signals = [
        "empid", "attrition", "jobrole", "department", "employeecount", "employeenumber",
        "monthlyincome", "dailyrate", "hourlyrate", "yearsatcompany", "joblevel",
        "maritalstatus", "overtime", "salaryslab", "educationfield", "performancerating",
    ]
    if sum(1 for sig in hr_col_signals if any(sig in c for c in clean_cols)) >= 2:
        return "hr_analytics"

    # 2. Healthcare / Clinical signals
    health_filename_signals = ["clinical", "patient", "medical", "hospital", "diagnosis", "health"]
    if any(sig in fn for sig in health_filename_signals):
        return "healthcare"
    health_col_signals = ["patient", "diagnosis", "admission", "medication", "dosage", "symptoms", "hospital"]
    if sum(1 for sig in health_col_signals if any(sig in c for c in clean_cols)) >= 2:
        return "healthcare"

    # 3. Entertainment / Media & Streaming Catalog signals
    media_fn_signals = [
        "netflix", "movie", "movies", "film", "films", "cinema", "imdb",
        "streaming", "stream", "tv", "shows", "series", "spotify", "music",
        "song", "songs", "album", "artist", "track", "tracks", "video", "videos",
        "media", "entertainment", "anime", "podcast", "catalog"
    ]
    if any(sig in fn for sig in media_fn_signals):
        return "entertainment"

    media_col_signals = [
        "director", "cast", "actors", "actress", "duration", "releaseyear",
        "imdb", "votes", "genre", "genres", "showid", "episodes", "seasons",
        "track", "artist", "album", "rating", "lyrics"
    ]
    if sum(1 for sig in media_col_signals if any(sig in c for c in clean_cols)) >= 2:
        return "entertainment"

    # 4. Salon / Beauty signals
    if any(sig in fn for sig in ["salon", "spa", "beauty", "haircut", "treatment", "no_cost"]):
        return "salon"
    if any(sig in business_type.lower() for sig in ["salon", "spa", "beauty"]):
        return "salon"

    # 5. Restaurant / Food & Beverage signals
    food_signals = ["restaurant", "cafe", "coffee", "menu", "dish", "dining", "bar", "food", "beverage"]
    if any(sig in fn for sig in food_signals) or any(sig in business_type.lower() for sig in food_signals):
        if "cafe" in fn or "coffee" in fn or "beverage" in fn:
            return "food_beverage"
        return "restaurant"

    # 6. E-Commerce / Retail signals (require real retail signals in filename or columns)
    if any(sig in fn for sig in ["retail", "shopping", "store", "sale", "order", "sales"]):
        return "retail"
    if "ecommerce" in business_type.lower() or "cart" in fn:
        return "ecommerce"

    # Only fall back to commerce business_type if columns actually contain commerce hints
    bt = business_type.lower()
    if bt in ("retail", "ecommerce"):
        commerce_col_hints = ["price", "amount", "revenue", "sales", "order", "cost", "total", "subtotal", "qty", "quantity"]
        if any(any(hint in c for hint in commerce_col_hints) for c in clean_cols):
            return bt
        # No commerce columns — classify as other
        return "other"

    if bt in _DOMAIN_DISPLAY:
        return bt
    return _business_type_to_domain(business_type)


def _resolve_effective_name(
    business_name: str,
    business_type: str,
    domain: str,
    filename: str | None = None,
) -> str:
    """
    If dataset domain is non-commerce (e.g. HR / Healthcare) while the business account
    was created under a commerce business (e.g. Apex Coffee Roasters / retail), do NOT
    brand the report/dashboard with the coffee shop name. Derive from clean filename or domain.
    """
    import re
    if domain not in COMMERCE_DOMAINS and business_type in COMMERCE_DOMAINS:
        if filename:
            clean_name = re.sub(r"[-_]\d+(\.\w+)?$", "", filename)
            clean_name = re.sub(r"\.\w+$", "", clean_name).replace("_", " ").strip()
            if len(clean_name) >= 3:
                return clean_name
        return _DOMAIN_DISPLAY.get(domain, "Organization")
    return business_name


def _build_llm_prompt(
    business_name: str,
    business_type: str,
    metrics: dict[str, Any],
    filename: str | None = None,
    columns: list[str] | None = None,
    detected_domain: str | None = None,
) -> str:
    """Build a compact prompt describing what's actually in this dataset."""
    available = metrics.get("available_sections", [])
    resolved = metrics.get("resolved_columns", {})
    row_count = metrics.get("row_count", 0)
    revenue = metrics.get("revenue")
    profit = metrics.get("profit")
    profit_margin = metrics.get("profit_margin")
    orders = metrics.get("orders")
    aov = metrics.get("average_order_value")
    growth_pct = metrics.get("growth_pct")
    total_qty = metrics.get("total_quantity")
    customer_count = metrics.get("customer_count")
    repeat_rate = metrics.get("repeat_customer_rate")
    top_products = metrics.get("top_products", [])
    has_revenue_trend = "revenue_trend" in available
    has_profit_trend = "profit_trend" in available
    has_top_products = "top_products" in available
    has_customers = "customers" in available
    has_quantity = "quantity" in available

    col_date = resolved.get("date", "None")
    col_revenue = resolved.get("revenue", "None")
    col_product = resolved.get("product", "None")
    col_cost = resolved.get("cost", "None")
    col_customer = resolved.get("customer", "None")
    col_qty = resolved.get("quantity", "None")

    top_prod_str = ", ".join(p.get("product", "") for p in (top_products or [])[:3]) or "None"
    all_cols_str = ", ".join(columns[:20]) if columns else "N/A"
    domain_guess = detected_domain or "other"
    is_commerce = domain_guess in COMMERCE_DOMAINS

    effective_name = _resolve_effective_name(business_name, business_type, domain_guess, filename)

    if domain_guess == "hr_analytics":
        metrics_block = f"""Key computed workforce metrics:
- Total Workforce Compensation: ${revenue:,.2f} if revenue is not None else "N/A"
- Total Headcount / Employees: {orders:,} if orders is not None else "N/A"
- Average Monthly Salary: ${aov:,.2f} if aov is not None else "N/A"
- Unique Personnel: {customer_count}
- Staff Retention Rate: {repeat_rate}%
- Top Demographic / Department Cohorts: {top_prod_str}
- Has category grouping: {has_top_products}"""
        domain_rules = """
CRITICAL NON-NEGOTIABLE DOMAIN VOCABULARY RULES:
1. This is an HR & Workforce Analytics dataset.
2. ZERO commerce terms allowed: You MUST NOT use words like "Revenue", "Profit", "Net Profit", "Margin", "Orders", "Top Product", "Sales", "Customer", "Shopper", "Buyer".
3. For HR / Workforce Analytics:
   - Card 1: label "Total Employees" (value_key: "orders" or "total_quantity", format: "integer", icon: "users")
   - Card 2: label "Total Compensation" (value_key: "revenue", format: "currency", icon: "dollar")
   - Card 3: label "Average Salary" (value_key: "average_order_value", format: "currency", icon: "activity")
   - Card 4: label "Unique Personnel" (value_key: "customer_count", format: "integer", icon: "users")
   - DO NOT include cards for 'profit' or 'profit_margin' — in HR data, subtracting DailyRate from MonthlyIncome is meaningless.
   - Chart 1: title "Headcount & Compensation by Cohort" (data_key: "top_products", chart_type: "donut")
   - Chart 2: title "Compensation Ranking by Category" (data_key: "top_products", chart_type: "horizontal_bar")
"""
    elif domain_guess == "entertainment":
        rev_val = f"{int(revenue):,}" if revenue is not None else "N/A"
        aov_val = f"{int(aov):,}" if aov is not None else "N/A"
        metrics_block = f"""Key computed media/entertainment catalog metrics:
- Total Titles in Catalog: {orders:,} if orders is not None else "N/A"
- Total Audience Votes / Engagement: {rev_val}
- Average Votes per Title: {aov_val}
- Unique Content Types / Regions: {customer_count}
- Content Formats / Breakdown: {top_prod_str}
- Has category grouping: {has_top_products}"""
        domain_rules = """
CRITICAL NON-NEGOTIABLE DOMAIN VOCABULARY RULES:
1. This is a Media & Entertainment Catalog dataset (e.g. Netflix streaming titles).
2. ZERO commerce terms allowed: You MUST NOT use words like "Revenue", "Profit", "Net Profit", "Margin", "Orders", "Top Product", "Sales", "Customer", "Shopper", "Buyer".
3. For Entertainment Catalog Analytics:
   - Card 1: label "Total Titles" (value_key: "orders", format: "integer", icon: "film")
   - Card 2: label "Audience Votes" (value_key: "revenue", format: "integer", icon: "activity")
   - Card 3: label "Avg Votes / Title" (value_key: "average_order_value", format: "integer", icon: "star")
   - Card 4: label "Unique Regions / Types" (value_key: "customer_count", format: "integer", icon: "globe")
   - DO NOT include cards for 'profit', 'profit_margin', or 'growth_pct'.
   - Chart 1: title "Catalog Composition by Format" (data_key: "top_products", chart_type: "donut", x_key: "product", y_key: "revenue")
   - Chart 2: title "Audience Reach by Format" (data_key: "top_products", chart_type: "horizontal_bar", x_key: "revenue", y_key: "product")
   - Chart 3: title "Catalog Additions Over Time" (data_key: "revenue_by_month", chart_type: "area", x_key: "month", y_key: "revenue")
"""
    else:
        metrics_block = f"""Key computed metrics:
- Metric Sum (amount): {revenue}
- Metric Margin / Balance: {profit}
- Ratio / Margin %: {profit_margin}%
- Record Count (rows): {orders}
- Mean / Avg Value: {aov}
- Growth %: {growth_pct}
- Total quantity / units: {total_qty}
- Unique IDs: {customer_count}
- Recurring ID rate: {repeat_rate}%
- Top categories/groups: {top_prod_str}
- Has time-series trend: {has_revenue_trend}
- Has secondary trend: {has_profit_trend}
- Has category grouping: {has_top_products}"""
        domain_rules = """CRITICAL DOMAIN VOCABULARY RULES:
Use standard business terms: "Revenue", "Net Profit", "Total Orders", "Average Order Value", "Top Products"."""

    return f"""
You are designing an analytics dashboard.

Dataset File: "{filename or 'data.csv'}"
Entity/Organization: "{effective_name}" (Domain: {domain_guess})
Dataset: {row_count} rows
All Columns: {all_cols_str}
Detected Domain: {domain_guess} ({_DOMAIN_DISPLAY.get(domain_guess, 'General Analytics')})
Detected Column Roles: date={col_date}, amount/metric={col_revenue}, category={col_product}, cost={col_cost}, id={col_customer}, quantity={col_qty}
Available data sections: {', '.join(available) or 'none'}

{metrics_block}

{domain_rules}

Output a JSON object with EXACTLY this schema:
{{
  "domain": "{domain_guess}",
  "title": "<short descriptive dashboard title for this specific dataset and entity>",
  "accent_color": "<hex color appropriate for domain>",
  "kpi_cards": [
    {{
      "label": "<domain-appropriate metric label>",
      "value_key": "<one of: revenue|profit|orders|average_order_value|growth_pct|profit_margin|total_quantity|customer_count|repeat_customer_rate>",
      "format": "<one of: currency|percent|number|integer>",
      "icon": "<one of: dollar|trending-up|shopping-cart|users|package|percent|activity|star|zap|bar-chart>"
    }}
  ],
  "charts": [
    {{
      "title": "<domain-appropriate chart title>",
      "chart_type": "<one of: area|bar|line|donut|horizontal_bar|scatter>",
      "data_key": "<one of: revenue_by_day|revenue_by_month|profit_by_day|top_products>",
      "x_key": "<key name in data array>",
      "y_key": "<value key name in data array>",
      "description": "<one sentence describing this chart>"
    }}
  ]
}}

Rules:
1. Include 3–5 KPI cards. Only include cards where the value_key maps to a NON-NULL metric above.
2. Include 2–4 charts. Only use data_keys where the corresponding section IS in available data sections.
3. Obey the domain vocabulary rules strictly.
4. Output ONLY valid JSON. No markdown.
""".strip()


async def generate_dashboard_spec(
    business_name: str,
    business_type: str,
    metrics: dict[str, Any],
    filename: str | None = None,
    columns: list[str] | None = None,
) -> dict[str, Any]:
    """
    Try Groq LLM first, fall back to deterministic domain-aware spec on any failure.
    Returns a dict matching the dashboard spec schema.
    """
    detected_domain = detect_dataset_domain(business_type, filename=filename, columns=columns)
    effective_name = _resolve_effective_name(business_name, business_type, detected_domain, filename)

    if settings.groq_api_key or settings.gemini_api_key:
        try:
            prompt = _build_llm_prompt(
                business_name=effective_name,
                business_type=business_type,
                metrics=metrics,
                filename=filename,
                columns=columns,
                detected_domain=detected_domain,
            )
            spec = await _call_groq(settings.groq_api_key or settings.gemini_api_key, prompt)
            if spec:
                return _enrich_spec(spec, metrics, detected_domain=detected_domain, effective_name=effective_name, filename=filename)
        except Exception as exc:
            logger.warning("LLM spec generation failed (%s), using fallback", exc)

    return _fallback_spec(
        business_name=effective_name,
        business_type=business_type,
        metrics=metrics,
        filename=filename,
        columns=columns,
        detected_domain=detected_domain,
    )


async def _call_groq(api_key: str, prompt: str) -> dict[str, Any] | None:
    """Call unified Groq <-> Gemini JSON client."""
    from app.services.ai.llm_client import generate_json

    return await generate_json(
        "You are a senior data analyst and dashboard designer. Output valid JSON only.",
        prompt,
        max_tokens=2048,
        temperature=0.2,
    )


def _enrich_spec(
    spec: dict[str, Any],
    metrics: dict[str, Any],
    detected_domain: str = "other",
    effective_name: str | None = None,
    filename: str | None = None,
) -> dict[str, Any]:
    """
    Fill in actual numeric values from metrics into the spec.
    Enforces the MANDATORY GUARD:
    Before labeling any KPI 'Revenue', 'Profit', 'Orders', or calling anything 'Top Product',
    the sector/domain must have actually been classified as commerce-like.
    For any other domain, replace invalid sales vocabulary with domain-appropriate labels.
    """
    domain = spec.get("domain") or detected_domain
    is_commerce = domain in COMMERCE_DOMAINS

    # Guard: if domain is non-commerce but LLM returned commerce, force detected_domain
    if detected_domain not in COMMERCE_DOMAINS and domain in COMMERCE_DOMAINS:
        domain = detected_domain
        spec["domain"] = domain
        is_commerce = False

    spec["accent_color"] = _DOMAIN_ACCENTS.get(domain, _DOMAIN_ACCENTS["other"])

    # Clean title: never allow retail/commerce terms or coffee shop names in non-commerce title
    org_title = effective_name or _DOMAIN_DISPLAY.get(domain, "Organization")
    if not is_commerce:
        t = spec.get("title", "").replace("\ufffd", "—")
        if any(w in t.lower() for w in ["sales", "coffee", "retail", "shop", "roaster"]) or not t:
            spec["title"] = f"{org_title} — {_DOMAIN_DISPLAY.get(domain, 'Performance Dashboard')}"
        elif org_title not in t and "Dashboard" not in t:
            spec["title"] = f"{org_title} — {t}"
        else:
            spec["title"] = t

    value_map: dict[str, Any] = {
        "revenue": metrics.get("revenue"),
        "profit": metrics.get("profit"),
        "orders": metrics.get("orders"),
        "average_order_value": metrics.get("average_order_value"),
        "growth_pct": metrics.get("growth_pct"),
        "profit_margin": metrics.get("profit_margin"),
        "total_quantity": metrics.get("total_quantity"),
        "customer_count": metrics.get("customer_count"),
        "repeat_customer_rate": metrics.get("repeat_customer_rate"),
    }

    # Explicit Guard on KPI Cards
    cleaned_cards: list[dict[str, Any]] = []
    forbidden_terms = ["revenue", "profit", "order", "orders", "top product", "aov", "customer", "customers", "shopper", "sale", "sales", "buyer", "ticket"]

    for card in spec.get("kpi_cards", []):
        vk = card.get("value_key", "")
        raw_label = card.get("label", "")

        if not is_commerce:
            if domain == "hr_analytics":
                # Profit/profit margin cards are meaningless in HR data
                if vk in ("profit", "profit_margin"):
                    continue
                hr_map = {
                    "orders": "Total Employees",
                    "revenue": "Total Compensation",
                    "average_order_value": "Average Salary",
                    "customer_count": "Unique Personnel",
                    "total_quantity": "Total Employees",
                    "repeat_customer_rate": "Staff Retention Rate",
                }
                card["label"] = hr_map.get(vk, raw_label)
                # Purge any remaining commerce terms
                if any(w in card["label"].lower() for w in forbidden_terms):
                    card["label"] = hr_map.get(vk, "Total Count")
            elif domain == "entertainment":
                # Profit/margin/growth cards are meaningless in entertainment catalog
                if vk in ("profit", "profit_margin", "growth_pct"):
                    continue
                media_map = {
                    "orders": "Total Titles",
                    "revenue": "Audience Votes",
                    "average_order_value": "Avg Votes / Title",
                    "customer_count": "Unique Regions / Types",
                    "total_quantity": "Total Titles",
                }
                card["label"] = media_map.get(vk, raw_label)
                if vk == "revenue":
                    card["format"] = "integer"
                    card["icon"] = "activity"
                elif vk == "average_order_value":
                    card["format"] = "integer"
                    card["icon"] = "star"
                elif vk == "orders":
                    card["format"] = "integer"
                    card["icon"] = "film"
                if any(w in card["label"].lower() for w in forbidden_terms):
                    card["label"] = media_map.get(vk, "Total Titles")
            elif domain == "healthcare":
                health_map = {
                    "orders": "Total Patients",
                    "revenue": "Total Healthcare Costs",
                    "average_order_value": "Avg Cost per Patient",
                    "customer_count": "Patient Count",
                    "profit_margin": "Discharge Rate",
                }
                card["label"] = health_map.get(vk, raw_label)
                if any(w in card["label"].lower() for w in forbidden_terms):
                    card["label"] = health_map.get(vk, "Total Records")
            else:
                card["label"] = vk.replace("_", " ").title()

        card["value"] = value_map.get(vk)
        if card["value"] is not None:
            cleaned_cards.append(card)

    # Ensure HR has standard cards if LLM filtered too many
    if domain == "hr_analytics" and len(cleaned_cards) < 3:
        needed = [
            ("Total Employees", "orders", "integer", "users"),
            ("Total Compensation", "revenue", "currency", "dollar"),
            ("Average Salary", "average_order_value", "currency", "activity"),
            ("Unique Personnel", "customer_count", "integer", "users"),
        ]
        existing_vks = {c.get("value_key") for c in cleaned_cards}
        for lbl, vk, fmt, icon in needed:
            if vk not in existing_vks and value_map.get(vk) is not None:
                cleaned_cards.append({
                    "label": lbl,
                    "value_key": vk,
                    "format": fmt,
                    "icon": icon,
                    "value": value_map.get(vk),
                })

    # Ensure Entertainment has standard cards if LLM filtered too many
    if domain == "entertainment" and len(cleaned_cards) < 3:
        needed = [
            ("Total Titles", "orders", "integer", "film"),
            ("Audience Votes", "revenue", "integer", "activity"),
            ("Avg Votes / Title", "average_order_value", "integer", "star"),
            ("Unique Regions / Types", "customer_count", "integer", "globe"),
        ]
        existing_vks = {c.get("value_key") for c in cleaned_cards}
        for lbl, vk, fmt, icon in needed:
            if vk not in existing_vks and value_map.get(vk) is not None:
                cleaned_cards.append({
                    "label": lbl,
                    "value_key": vk,
                    "format": fmt,
                    "icon": icon,
                    "value": value_map.get(vk),
                })

    spec["kpi_cards"] = cleaned_cards[:4]

    # Explicit Guard on Charts
    chart_data_map: dict[str, Any] = {
        "revenue_by_day": metrics.get("revenue_by_day", []),
        "revenue_by_month": metrics.get("revenue_by_month", []),
        "profit_by_day": metrics.get("profit_by_day", []),
        "top_products": metrics.get("top_products", []),
    }
    cleaned_charts: list[dict[str, Any]] = []
    for chart in spec.get("charts", []):
        dk = chart.get("data_key")
        chart["data"] = chart_data_map.get(dk, [])

        # Fix x_key and y_key to ensure matching the actual data object keys
        if dk == "top_products":
            if chart.get("chart_type") in ("bar", "donut"):
                chart["x_key"] = "product"
                chart["y_key"] = "revenue"
            elif chart.get("chart_type") == "horizontal_bar":
                chart["x_key"] = "revenue"
                chart["y_key"] = "product"

        if not is_commerce:
            t = chart.get("title", "")
            d = chart.get("description", "")
            if domain == "hr_analytics":
                if dk in ("profit_by_day", "profit"):
                    continue  # Skip profit charts in HR
                chart["title"] = (
                    t.replace("Top Product", "Department / Cohort")
                    .replace("Top Products", "Department / Cohort")
                    .replace("Product", "Cohort")
                    .replace("Sales", "Compensation")
                    .replace("Revenue", "Compensation")
                    .replace("Profit", "Distribution")
                )
                chart["description"] = (
                    d.replace("top product", "demographic cohort")
                    .replace("product", "department")
                    .replace("sales", "compensation")
                    .replace("revenue", "compensation")
                    .replace("profit", "distribution")
                )
            elif domain == "entertainment":
                if dk in ("profit_by_day", "profit"):
                    continue  # Skip profit charts in entertainment
                chart["title"] = (
                    t.replace("Top Products by Revenue", "Content by Format")
                    .replace("Top Products", "Content by Format")
                    .replace("Top Product", "Content by Format")
                    .replace("Product", "Format")
                    .replace("Sales", "Audience Reach")
                    .replace("Revenue Over Time", "Catalog Additions Trend")
                    .replace("Monthly Revenue Trend", "Monthly Content Additions")
                    .replace("Daily Profit Trend", "Audience Reach")
                    .replace("Revenue", "Engagement")
                    .replace("Profit", "Audience")
                )
                chart["description"] = (
                    d.replace("products generating the highest revenue", "content formats by audience engagement")
                    .replace("revenue changes month over month", "content additions month over month")
                    .replace("revenue", "engagement")
                    .replace("sales", "catalog")
                    .replace("profit", "distribution")
                )
        cleaned_charts.append(chart)

    spec["charts"] = cleaned_charts
    return spec


def _fallback_spec(
    business_name: str,
    business_type: str,
    metrics: dict[str, Any],
    filename: str | None = None,
    columns: list[str] | None = None,
    detected_domain: str | None = None,
) -> dict[str, Any]:
    """Deterministic fallback — produces domain-appropriate spec without LLM."""
    domain = detected_domain or detect_dataset_domain(business_type, filename=filename, columns=columns)
    accent = _DOMAIN_ACCENTS.get(domain, _DOMAIN_ACCENTS["other"])
    display = _DOMAIN_DISPLAY.get(domain, "Business Analytics")
    is_commerce = domain in COMMERCE_DOMAINS
    effective_name = _resolve_effective_name(business_name, business_type, domain, filename)

    available = set(metrics.get("available_sections", []))
    kpi_cards: list[dict[str, Any]] = []

    if domain == "hr_analytics":
        # ── HR / Workforce Analytics Fallback Spec ──
        if metrics.get("orders") is not None:
            kpi_cards.append({
                "label": "Total Employees",
                "value_key": "orders",
                "value": metrics["orders"],
                "format": "integer",
                "icon": "users",
            })
        if metrics.get("revenue") is not None:
            kpi_cards.append({
                "label": "Total Compensation",
                "value_key": "revenue",
                "value": metrics["revenue"],
                "format": "currency",
                "icon": "dollar",
            })
        if metrics.get("average_order_value") is not None:
            kpi_cards.append({
                "label": "Average Salary",
                "value_key": "average_order_value",
                "value": metrics["average_order_value"],
                "format": "currency",
                "icon": "activity",
            })
        if metrics.get("customer_count") is not None:
            kpi_cards.append({
                "label": "Unique Personnel",
                "value_key": "customer_count",
                "value": metrics["customer_count"],
                "format": "integer",
                "icon": "users",
            })

        charts: list[dict[str, Any]] = []
        tp = metrics.get("top_products", [])
        if tp:
            charts.append({
                "title": "Headcount & Compensation by Cohort",
                "chart_type": "donut",
                "data_key": "top_products",
                "x_key": "product",
                "y_key": "revenue",
                "data": tp,
                "description": "Compensation distribution by demographic cohort or department.",
            })
            charts.append({
                "title": "Compensation Ranking by Category",
                "chart_type": "horizontal_bar",
                "data_key": "top_products",
                "x_key": "revenue",
                "y_key": "product",
                "data": tp,
                "description": "Ranking of compensation totals across employee cohorts.",
            })

        return {
            "domain": domain,
            "title": f"{effective_name} — Workforce Performance Dashboard",
            "accent_color": accent,
            "kpi_cards": kpi_cards,
            "charts": charts,
        }

    if domain == "entertainment":
        # ── Media & Entertainment Fallback Spec ──
        if metrics.get("orders") is not None:
            kpi_cards.append({
                "label": "Total Titles",
                "value_key": "orders",
                "value": metrics["orders"],
                "format": "integer",
                "icon": "film",
            })
        if metrics.get("revenue") is not None:
            kpi_cards.append({
                "label": "Audience Votes",
                "value_key": "revenue",
                "value": metrics["revenue"],
                "format": "integer",
                "icon": "activity",
            })
        if metrics.get("average_order_value") is not None:
            kpi_cards.append({
                "label": "Avg Votes / Title",
                "value_key": "average_order_value",
                "value": metrics["average_order_value"],
                "format": "integer",
                "icon": "star",
            })
        if metrics.get("customer_count") is not None:
            kpi_cards.append({
                "label": "Unique Regions / Types",
                "value_key": "customer_count",
                "value": metrics["customer_count"],
                "format": "integer",
                "icon": "globe",
            })

        charts: list[dict[str, Any]] = []
        tp = metrics.get("top_products", [])
        if tp:
            charts.append({
                "title": "Catalog Composition by Format",
                "chart_type": "donut",
                "data_key": "top_products",
                "x_key": "product",
                "y_key": "revenue",
                "data": tp,
                "description": "Distribution of catalog between movies and TV shows.",
            })
            charts.append({
                "title": "Audience Reach by Format",
                "chart_type": "horizontal_bar",
                "data_key": "top_products",
                "x_key": "revenue",
                "y_key": "product",
                "data": tp,
                "description": "Total audience engagement votes across content formats.",
            })

        rm = metrics.get("revenue_by_month", [])
        if len(rm) >= 2:
            charts.append({
                "title": "Catalog Additions Over Time",
                "chart_type": "area",
                "data_key": "revenue_by_month",
                "x_key": "month",
                "y_key": "revenue",
                "data": rm,
                "description": "Timeline of content additions to the library.",
            })

        return {
            "domain": domain,
            "title": f"{effective_name} — Media & Entertainment Dashboard",
            "accent_color": accent,
            "kpi_cards": kpi_cards,
            "charts": charts,
        }

    # ── Commerce (Retail, Restaurant, Salon, Services) Fallback Spec ──
    if metrics.get("revenue") is not None:
        kpi_cards.append({
            "label": "Total Revenue",
            "value_key": "revenue",
            "value": metrics["revenue"],
            "format": "currency",
            "icon": "dollar",
        })

    if metrics.get("profit") is not None:
        kpi_cards.append({
            "label": "Net Profit",
            "value_key": "profit",
            "value": metrics["profit"],
            "format": "currency",
            "icon": "trending-up",
        })
    elif metrics.get("total_quantity") is not None:
        kpi_cards.append({
            "label": "Total Units",
            "value_key": "total_quantity",
            "value": metrics["total_quantity"],
            "format": "number",
            "icon": "package",
        })

    kpi_cards.append({
        "label": "Total Orders",
        "value_key": "orders",
        "value": metrics.get("orders"),
        "format": "integer",
        "icon": "bar-chart",
    })

    if metrics.get("profit_margin") is not None:
        kpi_cards.append({
            "label": "Profit Margin",
            "value_key": "profit_margin",
            "value": metrics["profit_margin"],
            "format": "percent",
            "icon": "percent",
        })
    elif metrics.get("average_order_value") is not None:
        kpi_cards.append({
            "label": "Avg Order Value",
            "value_key": "average_order_value",
            "value": metrics["average_order_value"],
            "format": "currency",
            "icon": "activity",
        })

    if metrics.get("customer_count") is not None:
        kpi_cards.append({
            "label": "Customers",
            "value_key": "customer_count",
            "value": metrics["customer_count"],
            "format": "integer",
            "icon": "users",
        })

    charts: list[dict[str, Any]] = []

    if "revenue_trend" in available:
        rd = metrics.get("revenue_by_day", [])
        rm = metrics.get("revenue_by_month", [])
        if len(rd) >= 2:
            charts.append({
                "title": "Revenue Over Time",
                "chart_type": "area",
                "data_key": "revenue_by_day",
                "x_key": "date",
                "y_key": "revenue",
                "data": rd,
                "description": "Daily revenue trend across the dataset period.",
            })
        elif len(rm) >= 2:
            charts.append({
                "title": "Monthly Revenue",
                "chart_type": "line",
                "data_key": "revenue_by_month",
                "x_key": "month",
                "y_key": "revenue",
                "data": rm,
                "description": "Month-by-month revenue performance.",
            })

    if "profit_trend" in available:
        pd_data = metrics.get("profit_by_day", [])
        if pd_data:
            charts.append({
                "title": "Daily Profit",
                "chart_type": "bar",
                "data_key": "profit_by_day",
                "x_key": "date",
                "y_key": "profit",
                "data": pd_data,
                "description": "Day-by-day net profit breakdown.",
            })

    if "top_products" in available:
        tp = metrics.get("top_products", [])
        if tp:
            charts.append({
                "title": "Top Products by Revenue",
                "chart_type": "donut" if len(tp) >= 3 else "horizontal_bar",
                "data_key": "top_products",
                "x_key": "product",
                "y_key": "revenue",
                "data": tp,
                "description": "Revenue share by product or category.",
            })

    return {
        "domain": domain,
        "title": f"{business_name} — {display} Dashboard",
        "accent_color": accent,
        "kpi_cards": kpi_cards,
        "charts": charts,
    }
