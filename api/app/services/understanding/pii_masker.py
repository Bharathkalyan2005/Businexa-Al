"""Deterministic PII detection and masking for sample values before AI inspection."""

from __future__ import annotations

import re
from typing import Any

_EMAIL_RE = re.compile(r"\b([a-zA-Z0-9._%+-])[a-zA-Z0-9._%+-]*@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b")
_PHONE_RE = re.compile(r"(?<!\w)(\+?\d[\d\s().-]{6,}\d)(\d{4})\b")
_SSN_RE = re.compile(r"\b\d{3}-\d{2}-(\d{4})\b")

_PII_NAME_HEADERS = {
    "customer", "customer_name", "client", "client_name", "employee_name",
    "emp_name", "full_name", "first_name", "last_name", "firstname", "lastname",
    "patient", "patient_name", "buyer", "owner", "contact", "contact_name",
    "user_name", "username", "person", "staff_name",
}

_PII_CONTACT_HEADERS = {
    "email", "e_mail", "email_address", "phone", "phone_number", "mobile",
    "cell", "telephone", "tel", "address", "street", "street_address",
    "home_address", "ssn", "social_security", "passport", "national_id",
}


def _normalize_header(col_name: str) -> str:
    return re.sub(r"[\s\-]+", "_", col_name.strip().lower())


def is_pii_column_name(col_name: str) -> str | None:
    """Return PII category ('contact' | 'person_name') if header suggests personal data."""
    norm = _normalize_header(col_name)
    if norm in _PII_CONTACT_HEADERS or any(
        tok in norm for tok in ("email", "phone", "mobile", "address", "ssn", "passport")
    ):
        return "contact"
    if norm in _PII_NAME_HEADERS:
        return "person_name"
    return None


def mask_value(value: Any, col_name: str, row_idx: int = 0) -> Any:
    """Mask personal information in a single cell value while preserving format cues."""
    if value is None:
        return None
    if isinstance(value, (int, float, bool)):
        return value

    text = str(value).strip()
    if not text:
        return text

    pii_kind = is_pii_column_name(col_name)

    # Value-level email/SSN/phone masking regardless of header
    if _EMAIL_RE.search(text):
        return _EMAIL_RE.sub(r"\1***@\2", text)
    if _SSN_RE.search(text):
        return _SSN_RE.sub(r"***-**-\1", text)

    if pii_kind == "contact":
        if _PHONE_RE.search(text):
            return _PHONE_RE.sub(r"***-***-\2", text)
        if len(text) > 4:
            return f"{text[0]}***{text[-2:]}"
        return "***"

    if pii_kind == "person_name":
        parts = text.split()
        masked_parts = [f"{p[0]}***" if len(p) > 1 else "*" for p in parts[:3]]
        return " ".join(masked_parts) if masked_parts else f"Person {row_idx + 1}"

    # Heuristic phone check on general string values
    digits_only = re.sub(r"\D", "", text)
    if 9 <= len(digits_only) <= 15 and re.fullmatch(r"[\+\d\s().-]+", text):
        return f"***-***-{digits_only[-4:]}"

    if len(text) > 80:
        return text[:77] + "..."
    return text


def mask_sample_rows(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Return a copy of sample rows with all personal fields masked."""
    masked: list[dict[str, Any]] = []
    for idx, row in enumerate(rows):
        masked.append({
            col: mask_value(val, col, row_idx=idx)
            for col, val in row.items()
        })
    return masked
