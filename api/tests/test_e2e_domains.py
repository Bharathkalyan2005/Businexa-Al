"""End-to-end Phase 8 verification across 5 diverse domains:
Netflix Catalog, HR Workforce, Cafe Sales, Retail Orders, Salon Bookings.
"""

from __future__ import annotations

import io
import pandas as pd
import pytest

from app.services.ai.llm_client import LLMUnavailableError
from app.services.reports.pdf_builder import build_pdf_report_v2
from app.services.understanding import ai_understand, dashboard_builder
from app.services.understanding.ai_understand import understand_dataset_with_ai
from app.services.understanding.dashboard_builder import build_dashboard_from_understanding
from app.services.understanding.profiler import profile_for_understanding


SAMPLES = {
    "netflix_catalog.csv": """show_id,type,title,country,release_year,imdb_rating,votes,genre
s1,Movie,Glass Horizon,United States,2023,7.8,142500,Thriller
s2,TV Show,Midnight Signal,United Kingdom,2024,8.6,218400,Sci-Fi
s3,Movie,Monsoon Letters,India,2022,8.1,96300,Drama
s4,TV Show,Chef's Ledger,Japan,2023,8.4,84200,Documentary
s5,Movie,Northern Lights,Canada,2021,7.1,53100,Drama
s6,TV Show,Paper Empire,United States,2024,8.9,312000,Crime""",
    "hr_workforce.csv": """emp_id,employee_name,email,department,role,hire_date,age,salary,satisfaction_score
E101,Maya Lin,maya.lin@company.com,Engineering,Senior Engineer,2021-03-15,32,$138000,4.6
E102,Devon Brooks,devon.b@company.com,Sales,Account Executive,2022-06-01,29,$94000,4.1
E103,Priya Nair,priya.nair@company.com,Engineering,Staff Engineer,2019-11-10,36,$162000,4.8
E104,Carlos Vega,carlos.v@company.com,Support,Support Lead,2021-08-20,31,$78000,4.3""",
    "cafe_sales.csv": """order_date,item,category,units,revenue,cost,payment_method
2025-01-04,Oat Latte,Coffee,42,$252.00,$75.60,Card
2025-01-11,Cold Brew,Coffee,35,$192.50,$49.00,Card
2025-02-02,Oat Latte,Coffee,55,$330.00,$99.00,Card
2025-02-09,Cold Brew,Coffee,44,$242.00,$61.60,Card
2025-03-03,Oat Latte,Coffee,64,$384.00,$115.20,Card
2025-03-10,Cold Brew,Coffee,58,$319.00,$81.20,Card""",
    "retail_orders.csv": """order_date,region,category,product,quantity,revenue,cost
2025-01-05,North,Electronics,Wireless Mouse,18,$720.00,$324.00
2025-01-14,West,Accessories,USB-C Hub,24,$1080.00,$432.00
2025-02-03,South,Electronics,Mechanical Keyboard,14,$1540.00,$700.00
2025-02-12,North,Accessories,Laptop Stand,22,$880.00,$308.00
2025-03-04,East,Electronics,Wireless Mouse,25,$1000.00,$450.00
2025-03-19,North,Audio,Headset,16,$2400.00,$1120.00""",
    "salon_bookings.csv": """booking_date,service,stylist,duration_min,price,rating
2025-01-06,Balayage & Gloss,Elena,150,$240.00,4.9
2025-01-13,Precision Haircut,Marcus,45,$75.00,4.8
2025-02-04,Balayage & Gloss,Elena,150,$240.00,5.0
2025-02-19,Precision Haircut,Marcus,45,$75.00,4.8
2025-03-02,Color Refresh,Elena,90,$145.00,4.9
2025-03-23,Balayage & Gloss,Elena,150,$240.00,5.0""",
}


@pytest.mark.asyncio
async def test_five_domains_distinct_accurate_dashboards_and_reports(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Force deterministic neutral path so test is fast, offline-safe, and repeatable
    async def offline(*args, **kwargs):
        raise LLMUnavailableError("test-offline")

    monkeypatch.setattr(ai_understand, "generate_json", offline)
    monkeypatch.setattr(dashboard_builder, "generate_json", offline)

    titles: set[str] = set()
    kpi_signatures: set[tuple[str, ...]] = set()

    for filename, csv_text in SAMPLES.items():
        df = pd.read_csv(io.StringIO(csv_text))
        prof = profile_for_understanding(df, filename=filename)
        understanding = (await understand_dataset_with_ai(prof)).model_dump()

        # Non-financial catalogs/HR should not get Health Score unless explicitly marked
        if filename in ("netflix_catalog.csv", "hr_workforce.csv"):
            understanding["is_business_performance"] = False

        built = await build_dashboard_from_understanding(df, prof, understanding)
        spec = built["dashboard_spec_v2"]

        titles.add(spec["title"])
        kpi_signatures.add(tuple(k["label"] for k in spec["kpi_cards"]))

        # Every KPI has a real value and valid comparison_label if delta_pct is set
        assert len(spec["kpi_cards"]) >= 2
        for k in spec["kpi_cards"]:
            assert k["value"] is not None
            if k["delta_pct"] is not None:
                assert k["comparison_label"] and " vs " in k["comparison_label"]
            if k["unit"] != "currency":
                assert k["currency_symbol"] is None

        # Every chart has real non-empty data
        assert len(spec["charts"]) >= 1
        for c in spec["charts"]:
            assert len(c["data"]) >= 1

        # Netflix must have zero currency KPIs and no health score
        if filename == "netflix_catalog.csv":
            assert spec["health_score"] is None
            assert all(k["unit"] != "currency" for k in spec["kpi_cards"])

        # HR must mask email & name in profile samples
        if filename == "hr_workforce.csv":
            assert spec["health_score"] is None
            assert "maya.lin@company.com" not in str(prof["masked_sample_rows"])
            assert "Maya Lin" not in str(prof["masked_sample_rows"])

        # Cafe/Retail/Salon must have currency and named period comparisons
        if filename in ("cafe_sales.csv", "retail_orders.csv", "salon_bookings.csv"):
            assert spec["health_score"] is not None
            assert "Weighted average" in spec["health_score"]["how_calculated"]
            assert any(k["unit"] == "currency" for k in spec["kpi_cards"])
            assert any(k["comparison_label"] == "Mar 2025 vs Feb 2025" for k in spec["kpi_cards"])

        # Report PDF builds cleanly with dataset-derived title
        pdf_bytes = build_pdf_report_v2(
            report_title=spec["report_title"],
            workspace_name="Test Workspace",
            filename=filename,
            spec_v2=spec,
            insights=[i["text"] for i in built["insights"]],
            narrative_sections={
                "executive_summary": f"Summary for {spec['report_title']}",
                "trends_and_anomalies": "Verified trends.",
                "recommendations": "Next steps.",
            },
        )
        assert pdf_bytes.startswith(b"%PDF")

    # All 5 datasets produce distinct titles and distinct KPI sets
    assert len(titles) == 5
    assert len(kpi_signatures) == 5
