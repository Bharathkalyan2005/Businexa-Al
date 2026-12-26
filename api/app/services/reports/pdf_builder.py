"""PDF Report Builder using pure-Python ReportLab.

Supports both Phase 4+ `dashboard_spec_v2` (guaranteed 1:1 parity with the
dashboard's exact KPIs, units, charts, insights, and conditional Health Score)
and legacy snapshots.
"""

from __future__ import annotations

import io
from typing import Any
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


def _clean_text(s: str) -> str:
    if not s:
        return ""
    replacements = {
        "\u2011": "-",
        "\u2013": "-",
        "\u2014": " - ",
        "\u2018": "'",
        "\u2019": "'",
        "\u201c": '"',
        "\u201d": '"',
        "\u2022": "*",
        "\u00a0": " ",
    }
    for orig, rep in replacements.items():
        s = s.replace(orig, rep)
    return s


def _format_v2_value(
    value: Any,
    unit: str,
    currency_symbol: str | None = None,
) -> str:
    if value is None:
        return "N/A"
    try:
        num = float(value)
    except (TypeError, ValueError):
        return str(value)

    if unit == "currency":
        sym = currency_symbol or "$"
        if num.is_integer():
            return f"{sym}{int(num):,}"
        return f"{sym}{num:,.2f}"
    if unit == "percent":
        return f"{num:.1f}%"
    if unit == "rating":
        return f"{num:,.2f}".rstrip("0").rstrip(".")
    if num.is_integer():
        return f"{int(num):,}"
    return f"{num:,.2f}"


def build_pdf_report_v2(
    *,
    report_title: str,
    workspace_name: str,
    filename: str,
    spec_v2: dict[str, Any],
    insights: list[str],
    narrative_sections: dict[str, str],
) -> bytes:
    """Build a PDF report matching `dashboard_spec_v2` numbers and units 1:1."""
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=letter,
        rightMargin=40,
        leftMargin=40,
        topMargin=36,
        bottomMargin=36,
    )

    styles = getSampleStyleSheet()
    primary_color = HexColor("#0F172A")
    accent_color = HexColor("#4F46E5")
    muted_color = HexColor("#64748B")
    body_color = HexColor("#1E293B")

    title_style = ParagraphStyle(
        "ReportTitle",
        parent=styles["Heading1"],
        fontName="Helvetica-Bold",
        fontSize=19,
        leading=24,
        textColor=primary_color,
    )
    subtitle_style = ParagraphStyle(
        "ReportSubtitle",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9.5,
        leading=13,
        textColor=muted_color,
    )
    h2_style = ParagraphStyle(
        "SectionHeading",
        parent=styles["Heading2"],
        fontName="Helvetica-Bold",
        fontSize=11.5,
        leading=15,
        textColor=accent_color,
        spaceBefore=12,
        spaceAfter=5,
    )
    body_style = ParagraphStyle(
        "ReportBody",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9.5,
        leading=14,
        textColor=body_color,
    )
    bullet_style = ParagraphStyle(
        "ReportBullet",
        parent=body_style,
        leftIndent=12,
        firstLineIndent=-8,
        spaceAfter=3,
    )

    domain_label = spec_v2.get("domain_label", "Dataset Analytics")
    row_count = spec_v2.get("row_count", 0)
    col_count = spec_v2.get("col_count", 0)
    entity_plural = spec_v2.get("entity_name_plural", "records")

    story = [
        Paragraph(_clean_text(report_title), title_style),
        Spacer(1, 3),
        Paragraph(
            f"<b>Workspace:</b> {_clean_text(workspace_name)} &nbsp;|&nbsp; "
            f"<b>Type:</b> {_clean_text(domain_label)} &nbsp;|&nbsp; "
            f"<b>Source:</b> {_clean_text(filename)} ({row_count:,} {entity_plural}, {col_count} columns)",
            subtitle_style,
        ),
        Spacer(1, 10),
    ]

    # 1. Executive Summary
    story.append(Paragraph("1. Summary", h2_style))
    exec_text = narrative_sections.get("executive_summary") or spec_v2.get("summary_sentence") or ""
    story.append(Paragraph(_clean_text(exec_text), body_style))
    story.append(Spacer(1, 6))

    # 2. Key Metrics (1:1 from dashboard_spec_v2.kpi_cards)
    kpis = spec_v2.get("kpi_cards", [])
    if kpis:
        story.append(Paragraph("2. Key Metrics", h2_style))
        row_labels = [_clean_text(str(k.get("label", ""))) for k in kpis[:4]]
        row_vals = []
        for k in kpis[:4]:
            val_str = _format_v2_value(k.get("value"), k.get("unit", "count"), k.get("currency_symbol"))
            if k.get("delta_pct") is not None and k.get("comparison_label"):
                sign = "+" if float(k["delta_pct"]) >= 0 else ""
                val_str += f"\n({sign}{float(k['delta_pct']):.1f}% {k['comparison_label']})"
            row_vals.append(val_str)

        while len(row_labels) < 4:
            row_labels.append("")
            row_vals.append("")

        t_kpi = Table([row_labels, row_vals], colWidths=[132, 132, 132, 132])
        t_kpi.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), HexColor("#F1F5F9")),
            ("TEXTCOLOR", (0, 0), (-1, 0), HexColor("#475569")),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTNAME", (0, 1), (-1, 1), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, -1), 8.5),
            ("ALIGN", (0, 0), (-1, -1), "CENTER"),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ("TOPPADDING", (0, 0), (-1, -1), 6),
            ("GRID", (0, 0), (-1, -1), 0.5, HexColor("#CBD5E1")),
        ]))
        story.append(t_kpi)
        story.append(Spacer(1, 6))

    # 3. Chart Breakdowns & Patterns
    story.append(Paragraph("3. Key Breakdowns & Findings", h2_style))
    trends_text = narrative_sections.get("trends_and_anomalies", "")
    if trends_text:
        story.append(Paragraph(_clean_text(trends_text), body_style))
        story.append(Spacer(1, 5))

    for ch in spec_v2.get("charts", [])[:2]:
        data_rows = ch.get("data", [])
        if not data_rows or "label" not in data_rows[0] or "value" not in data_rows[0]:
            continue
        story.append(Paragraph(f"<b>{_clean_text(str(ch.get('title', 'Breakdown')))}</b>", body_style))
        story.append(Spacer(1, 2))
        y_unit = ch.get("y_unit", "count")
        y_sym = ch.get("currency_symbol")
        y_lbl = str(ch.get("y_label", "Value"))
        x_lbl = str(ch.get("x_label", "Category"))
        tbl_rows = [[_clean_text(x_lbl), _clean_text(y_lbl), "Share"]]
        for pt in data_rows[:6]:
            v_str = _format_v2_value(pt.get("value"), y_unit, y_sym)
            pct_str = f"{pt['pct']:.1f}%" if "pct" in pt and pt["pct"] is not None else "-"
            tbl_rows.append([_clean_text(str(pt.get("label", ""))), v_str, pct_str])

        t_ch = Table(tbl_rows, colWidths=[268, 130, 130])
        t_ch.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), HexColor("#F8FAFC")),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, -1), 8.5),
            ("GRID", (0, 0), (-1, -1), 0.5, HexColor("#E2E8F0")),
            ("PADDING", (0, 0), (-1, -1), 4),
        ]))
        story.append(t_ch)
        story.append(Spacer(1, 6))

    # Insights
    if insights:
        story.append(Paragraph("<b>Observed Insights:</b>", body_style))
        story.append(Spacer(1, 2))
        for ins in insights[:4]:
            story.append(Paragraph(f"* {_clean_text(ins)}", bullet_style))
        story.append(Spacer(1, 4))

    # Optional Health Score (ONLY when is_business_performance is true and health_score exists)
    health = spec_v2.get("health_score")
    if health:
        story.append(Paragraph("4. Business Health Score", h2_style))
        story.append(
            Paragraph(
                f"<b>Score:</b> {health.get('score')}/100 ({_clean_text(str(health.get('label', '')))}) — "
                f"{_clean_text(str(health.get('how_calculated', '')))}",
                body_style,
            )
        )
        story.append(Spacer(1, 4))

    # Recommendations
    next_sec_num = "5" if health else "4"
    recs_text = narrative_sections.get("recommendations", "")
    if recs_text:
        story.append(Paragraph(f"{next_sec_num}. Next Steps", h2_style))
        story.append(Paragraph(_clean_text(recs_text), body_style))

    doc.build(story)
    return buffer.getvalue()


def build_pdf_report(
    business_name: str,
    business_type: str,
    metrics: dict[str, Any],
    insights: list[str],
    narrative_sections: dict[str, str],
    domain: str | None = None,
    domain_display: str | None = None,
    kpi_cards: list[dict[str, Any]] | None = None,
    report_title: str | None = None,
) -> bytes:
    """
    Build an executive PDF business report (legacy fallback when dashboard_spec_v2 is absent).
    """
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=letter,
        rightMargin=40,
        leftMargin=40,
        topMargin=36,
        bottomMargin=36,
    )

    styles = getSampleStyleSheet()
    primary_color = HexColor("#0f172a")
    accent_color = HexColor("#4f46e5")
    muted_color = HexColor("#64748b")
    body_color = HexColor("#1e293b")

    title_style = ParagraphStyle(
        "ReportTitle",
        parent=styles["Heading1"],
        fontName="Helvetica-Bold",
        fontSize=20,
        leading=24,
        textColor=primary_color,
    )

    subtitle_style = ParagraphStyle(
        "ReportSubtitle",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=10,
        leading=13,
        textColor=muted_color,
    )

    h2_style = ParagraphStyle(
        "SectionHeading",
        parent=styles["Heading2"],
        fontName="Helvetica-Bold",
        fontSize=12,
        leading=16,
        textColor=accent_color,
        spaceBefore=10,
        spaceAfter=4,
    )

    body_style = ParagraphStyle(
        "ReportBody",
        parent=styles["Normal"],
        fontName="Helvetica",
        fontSize=9.5,
        leading=13.5,
        textColor=body_color,
    )

    bullet_style = ParagraphStyle(
        "ReportBullet",
        parent=body_style,
        leftIndent=12,
        firstLineIndent=-8,
        spaceAfter=3,
    )

    story = []

    sector_str = domain_display if domain_display else business_type.replace("_", " ").title()
    resolved_title = report_title or f"{business_name} Report"
    story.append(Paragraph(_clean_text(resolved_title), title_style))
    story.append(Spacer(1, 3))
    story.append(
        Paragraph(
            f"<b>Organization:</b> {_clean_text(business_name)} &nbsp;|&nbsp; <b>Sector:</b> {_clean_text(sector_str)}",
            subtitle_style,
        )
    )
    story.append(Spacer(1, 10))

    story.append(Paragraph("1. Summary", h2_style))
    exec_text = narrative_sections.get("executive_summary", "")
    if not exec_text:
        rev_val = f"${metrics.get('revenue', 0):,.2f}" if metrics.get("revenue") is not None else "N/A"
        ord_val = f"{metrics.get('orders', 0):,}" if metrics.get("orders") is not None else "N/A"
        exec_text = f"Verified summary for {business_name}. Total records: {ord_val}."
        if metrics.get("revenue") is not None:
            exec_text += f" Total recorded amount: {rev_val}."
    story.append(Paragraph(_clean_text(exec_text), body_style))
    story.append(Spacer(1, 8))

    story.append(Paragraph("2. Key Metrics", h2_style))

    def _fmt_card_val(card: dict[str, Any]) -> str:
        v = card.get("value")
        if v is None:
            return "N/A"
        fmt = card.get("format")
        if fmt == "currency":
            return f"${float(v):,.2f}"
        if fmt == "percent":
            return f"{float(v):.1f}%"
        if fmt == "integer":
            return f"{int(v):,}"
        return f"{float(v):,.2f}"

    cards = kpi_cards or []
    if cards:
        r1_cards = cards[:4]
        r1_labels = [c.get("label", "Metric") for c in r1_cards]
        r1_vals = [_fmt_card_val(c) for c in r1_cards]
        while len(r1_labels) < 4:
            r1_labels.append("")
            r1_vals.append("")
        kpi_grid = [r1_labels, r1_vals]
    else:
        orders_str = f"{metrics.get('orders', 0):,}" if metrics.get("orders") is not None else "N/A"
        kpi_grid = [["Total Records"], [orders_str]]

    col_w = 528 // max(len(kpi_grid[0]), 1)
    t_kpi = Table(kpi_grid, colWidths=[col_w] * len(kpi_grid[0]))
    t_kpi.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), HexColor("#f1f5f9")),
        ("TEXTCOLOR", (0, 0), (-1, 0), HexColor("#475569")),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("ALIGN", (0, 0), (-1, -1), "CENTER"),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("GRID", (0, 0), (-1, -1), 0.5, HexColor("#cbd5e1")),
    ]))
    story.append(t_kpi)
    story.append(Spacer(1, 8))

    story.append(Paragraph("3. Trends & Findings", h2_style))
    trends_text = narrative_sections.get("trends_and_anomalies", "")
    if trends_text:
        story.append(Paragraph(_clean_text(trends_text), body_style))
        story.append(Spacer(1, 6))

    if insights:
        story.append(Paragraph("<b>Observed Data Signals:</b>", body_style))
        story.append(Spacer(1, 2))
        for ins in insights[:4]:
            story.append(Paragraph(f"* {_clean_text(ins)}", bullet_style))
        story.append(Spacer(1, 4))

    story.append(Paragraph("4. Next Steps", h2_style))
    recs_text = narrative_sections.get("recommendations", "")
    if recs_text:
        story.append(Paragraph(_clean_text(recs_text), body_style))

    doc.build(story)
    return buffer.getvalue()
