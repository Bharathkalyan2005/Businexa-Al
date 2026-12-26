"""Step 1 — Deterministic Column & Dataset Profiler.

Inspects column names AND values to produce:
  - type: numeric | datetime | categorical | boolean | text | id
  - role: metric | dimension | date | identifier | text | ignore
  - unit: currency | count | percent | rating | date | id | category | text
  - summable: bool (NEVER sum IDs, years, ages, ratings, or percentages)
  - stats, missing_count, missing_pct, and PII-masked sample values.
"""

from __future__ import annotations

import logging
import math
import re
from typing import Any

import numpy as np
import pandas as pd

from app.services.understanding.pii_masker import mask_sample_rows, mask_value

logger = logging.getLogger(__name__)

VALID_UNITS = (
    "currency",
    "count",
    "percent",
    "rating",
    "date",
    "id",
    "category",
    "text",
)

VALID_ROLES = (
    "metric",
    "dimension",
    "date",
    "identifier",
    "text",
    "ignore",
)

_CURRENCY_SYMBOL_RE = re.compile(r"[\$\u20ac\xa3\xa5\u20b9]")
_CURRENCY_STRIP_RE = re.compile(r"[\$\u20ac\xa3\xa5\u20b9,\s]")
_PERCENT_RE = re.compile(r"^\s*-?\d+(?:\.\d+)?\s*%\s*$")
_BOOL_TRUE = frozenset({"1", "true", "yes", "y", "t", "on"})
_BOOL_FALSE = frozenset({"0", "false", "no", "n", "f", "off"})
_BOOL_ALL = _BOOL_TRUE | _BOOL_FALSE

_NON_MONETARY_TOKENS = {
    "vote", "votes", "rating", "ratings", "imdb", "score", "scores", "points",
    "views", "likes", "followers", "subscribers", "count", "counts",
    "qty", "quantity", "units", "pieces", "items", "year", "yr",
    "age", "duration", "minutes", "mins", "seconds", "hours", "days", "months",
    "season", "seasons", "episode", "episodes", "rank", "ranking",
    "id", "identifier", "zip", "zipcode", "postal", "phone", "pct",
    "percent", "percentage", "rate", "ratio", "margin", "share", "discount",
    "lat", "latitude", "lon", "lng", "longitude",
}

_MONETARY_HEADERS = {
    "revenue", "sales", "price", "cost", "profit", "salary", "wage", "wages",
    "compensation", "income", "payroll", "fee", "fees", "spend", "budget",
    "amount", "total_amount", "sale_amount", "order_value", "subtotal",
    "gross", "net", "mrr", "arr", "tip", "tips", "charge", "charges",
    "billing", "payment", "expense", "expenses", "cogs", "payout", "total_sales",
    "total_revenue", "unit_price", "unit_cost", "food_cost", "service_fee",
}

_ID_HEADERS = {
    "id", "uuid", "code", "sku", "show_id", "emp_id", "employee_id",
    "employee_number", "order_id", "transaction_id", "invoice_id",
    "customer_id", "client_id", "patient_id", "user_id", "account_id",
    "zip", "zipcode", "postal_code", "phone", "phone_number",
}

_RATING_HEADERS = {
    "rating", "ratings", "imdb", "imdb_rating", "score", "scores",
    "stars", "star_rating", "satisfaction", "nps", "gpa", "grade",
}

_PERCENT_HEADERS = {
    "pct", "percent", "percentage", "rate", "margin", "profit_margin",
    "discount_pct", "tax_rate", "conversion_rate", "retention_rate",
    "attrition_rate", "share", "pct_of_total",
}

_YEAR_HEADERS = {
    "year", "yr", "release_year", "birth_year", "hire_year", "model_year",
    "fiscal_year", "grad_year",
}

_AGE_HEADERS = {"age", "customer_age", "employee_age", "patient_age"}


def _safe_float(val: Any) -> float | None:
    try:
        f = float(val)
        return None if math.isnan(f) or math.isinf(f) else round(f, 4)
    except (TypeError, ValueError):
        return None


def _norm_tokens(col_name: str) -> tuple[str, set[str]]:
    norm = re.sub(r"[\s\-]+", "_", col_name.strip().lower())
    tokens = set(re.split(r"[_\s\-]+", col_name.strip().lower())) - {""}
    return norm, tokens


def _coerce_numeric(series: pd.Series) -> pd.Series:
    if pd.api.types.is_numeric_dtype(series):
        return pd.to_numeric(series, errors="coerce")
    cleaned = series.fillna("").astype(str).str.strip()
    cleaned = cleaned.str.replace(_CURRENCY_STRIP_RE, "", regex=True)
    cleaned = cleaned.str.rstrip("%").str.strip()
    return pd.to_numeric(cleaned, errors="coerce")


def _detect_currency_symbol(series: pd.Series) -> str:
    sample = series.dropna().astype(str).head(50)
    for sym in ("$", "€", "£", "¥", "₹"):
        if sample.str.contains(re.escape(sym), regex=True).any():
            return sym
    return "$"


def _is_datetime_series(series: pd.Series, col_name: str) -> bool:
    if pd.api.types.is_datetime64_any_dtype(series):
        return True
    if pd.api.types.is_numeric_dtype(series):
        return False
    non_null = series.dropna().astype(str).str.strip()
    non_null = non_null[non_null != ""]
    if len(non_null) == 0:
        return False
    sample = non_null.head(100)
    has_sep = sample.str.contains(r"[-/. ,:]", regex=True)
    if has_sep.mean() < 0.4:
        return False
    import warnings
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", UserWarning)
        parsed = pd.to_datetime(sample, errors="coerce")
    return parsed.notna().mean() >= 0.60


def _looks_like_prose(series: pd.Series) -> bool:
    sample = series.dropna().astype(str).head(50)
    if len(sample) == 0:
        return False
    avg_words = sample.str.split().apply(len).mean()
    return avg_words >= 3.5


def _infer_column_semantics(
    series: pd.Series,
    col_name: str,
    row_count: int,
) -> dict[str, Any]:
    """Infer type, role, unit, summable flag, and stats for one column."""
    norm, tokens = _norm_tokens(col_name)
    non_null = series.dropna()
    n_non_null = len(non_null)
    nunique = int(series.nunique(dropna=True))
    missing_count = int(series.isna().sum())
    missing_pct = round((missing_count / row_count * 100), 2) if row_count > 0 else 0.0

    # Raw sample values (up to 5 distinct non-null values, masked)
    raw_unique_samples = non_null.drop_duplicates().head(5).tolist()
    sample_values = [mask_value(v, col_name, row_idx=i) for i, v in enumerate(raw_unique_samples)]

    # 1. Empty column
    if n_non_null == 0:
        return {
            "column_name": col_name,
            "type": "text",
            "role": "ignore",
            "unit": "text",
            "summable": False,
            "currency_symbol": None,
            "missing_count": missing_count,
            "missing_pct": missing_pct,
            "unique_count": 0,
            "sample_values": [],
            "stats": {},
        }

    # 2. Datetime column
    if _is_datetime_series(series, col_name):
        import warnings
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            parsed = pd.to_datetime(series, errors="coerce").dropna()
        stats: dict[str, Any] = {}
        if len(parsed) > 0:
            mn, mx = parsed.min(), parsed.max()
            span_days = int((mx - mn).days)
            granularity = (
                "day" if span_days <= 45
                else "month" if span_days <= 550
                else "quarter" if span_days <= 1100
                else "year"
            )
            stats = {
                "min": mn.strftime("%Y-%m-%d"),
                "max": mx.strftime("%Y-%m-%d"),
                "span_days": span_days,
                "granularity": granularity,
                "unique_count": int(parsed.nunique()),
            }
        return {
            "column_name": col_name,
            "type": "datetime",
            "role": "date",
            "unit": "date",
            "summable": False,
            "currency_symbol": None,
            "missing_count": missing_count,
            "missing_pct": missing_pct,
            "unique_count": nunique,
            "sample_values": sample_values,
            "stats": stats,
        }

    # 3. Boolean column
    str_vals = non_null.astype(str).str.strip().str.lower()
    if nunique <= 2 and set(str_vals.unique()) <= _BOOL_ALL:
        true_count = int(str_vals.isin(_BOOL_TRUE).sum())
        false_count = n_non_null - true_count
        return {
            "column_name": col_name,
            "type": "boolean",
            "role": "dimension",
            "unit": "category",
            "summable": False,
            "currency_symbol": None,
            "missing_count": missing_count,
            "missing_pct": missing_pct,
            "unique_count": nunique,
            "sample_values": sample_values,
            "stats": {
                "true_count": true_count,
                "false_count": false_count,
                "true_pct": round(true_count / n_non_null * 100, 1),
            },
        }

    # 4. Numeric check (native or currency/percent string)
    str_sample = non_null.astype(str).head(100)
    has_currency_sym = str_sample.str.contains(_CURRENCY_SYMBOL_RE).mean() >= 0.30
    has_percent_sym = str_sample.apply(lambda s: bool(_PERCENT_RE.match(s))).mean() >= 0.40

    numeric_coerced = _coerce_numeric(series)
    coerce_rate = numeric_coerced.notna().sum() / max(n_non_null, 1)

    if coerce_rate >= 0.80:
        vals = numeric_coerced.dropna()
        is_int_like = bool((vals % 1 == 0).all()) if len(vals) > 0 else False
        mn = _safe_float(vals.min())
        mx = _safe_float(vals.max())
        mean = _safe_float(vals.mean())
        med = _safe_float(vals.median())
        std = _safe_float(vals.std()) if len(vals) > 1 else 0.0

        # Check ID first (explicit ID header or all-unique integer IDs)
        is_id_header = norm in _ID_HEADERS or bool(tokens & {"id", "uuid", "zipcode", "zip", "postal"})
        if is_id_header or (is_int_like and nunique == n_non_null and n_non_null >= 25 and not has_currency_sym):
            return {
                "column_name": col_name,
                "type": "id",
                "role": "identifier",
                "unit": "id",
                "summable": False,
                "currency_symbol": None,
                "missing_count": missing_count,
                "missing_pct": missing_pct,
                "unique_count": nunique,
                "sample_values": sample_values,
                "stats": {"unique_count": nunique},
            }

        # Check Year column (e.g. release_year 1925..2025) — NEVER sum years!
        is_year = (
            norm in _YEAR_HEADERS
            or ("year" in tokens and is_int_like)
            or (is_int_like and mn is not None and mx is not None and 1900 <= mn and mx <= 2100 and "year" in norm)
        )
        if is_year:
            return {
                "column_name": col_name,
                "type": "numeric",
                "role": "dimension",
                "unit": "date",
                "summable": False,
                "currency_symbol": None,
                "missing_count": missing_count,
                "missing_pct": missing_pct,
                "unique_count": nunique,
                "sample_values": sample_values,
                "stats": {
                    "min": int(mn) if mn is not None else None,
                    "max": int(mx) if mx is not None else None,
                    "unique_count": nunique,
                },
            }

        # Check Age column — NEVER sum ages!
        if norm in _AGE_HEADERS or "age" in tokens:
            return {
                "column_name": col_name,
                "type": "numeric",
                "role": "metric",
                "unit": "count",
                "summable": False,
                "currency_symbol": None,
                "missing_count": missing_count,
                "missing_pct": missing_pct,
                "unique_count": nunique,
                "sample_values": sample_values,
                "stats": {"min": mn, "max": mx, "mean": mean, "median": med, "std": std},
            }

        # Check Percent column — NEVER sum percentages!
        if has_percent_sym or norm in _PERCENT_HEADERS or bool(tokens & {"pct", "percent", "percentage", "margin"}):
            return {
                "column_name": col_name,
                "type": "numeric",
                "role": "metric",
                "unit": "percent",
                "summable": False,
                "currency_symbol": None,
                "missing_count": missing_count,
                "missing_pct": missing_pct,
                "unique_count": nunique,
                "sample_values": sample_values,
                "stats": {"min": mn, "max": mx, "mean": mean, "median": med, "std": std},
            }

        # Check Rating column — NEVER sum ratings!
        if (
            norm in _RATING_HEADERS
            or (bool(tokens & {"rating", "ratings", "imdb", "stars", "nps", "score"}) and not (tokens & {"votes", "vote", "count"}))
        ):
            return {
                "column_name": col_name,
                "type": "numeric",
                "role": "metric",
                "unit": "rating",
                "summable": False,
                "currency_symbol": None,
                "missing_count": missing_count,
                "missing_pct": missing_pct,
                "unique_count": nunique,
                "sample_values": sample_values,
                "stats": {"min": mn, "max": mx, "mean": mean, "median": med, "std": std},
            }

        # Check Currency column (strictly require currency symbol OR unambiguous money header without non-monetary tokens)
        has_non_money = bool(tokens & _NON_MONETARY_TOKENS)
        has_money_header = norm in _MONETARY_HEADERS or bool(tokens & _MONETARY_HEADERS)
        if has_currency_sym or (has_money_header and not has_non_money):
            sym = _detect_currency_symbol(series) if has_currency_sym else "$"
            total_val = _safe_float(vals.sum())
            return {
                "column_name": col_name,
                "type": "numeric",
                "role": "metric",
                "unit": "currency",
                "summable": True,
                "currency_symbol": sym,
                "missing_count": missing_count,
                "missing_pct": missing_pct,
                "unique_count": nunique,
                "sample_values": sample_values,
                "stats": {
                    "sum": total_val,
                    "min": mn,
                    "max": mx,
                    "mean": mean,
                    "median": med,
                    "std": std,
                },
            }

        # Default numeric -> count (summable quantity/count/engagement/duration)
        total_val = _safe_float(vals.sum())
        return {
            "column_name": col_name,
            "type": "numeric",
            "role": "metric",
            "unit": "count",
            "summable": True,
            "currency_symbol": None,
            "missing_count": missing_count,
            "missing_pct": missing_pct,
            "unique_count": nunique,
            "sample_values": sample_values,
            "stats": {
                "sum": total_val,
                "min": mn,
                "max": mx,
                "mean": mean,
                "median": med,
                "std": std,
            },
        }

    # 5. String / ID / Category / Text
    unique_ratio = nunique / max(n_non_null, 1)
    is_id_header = norm in _ID_HEADERS or bool(tokens & {"id", "uuid", "code", "sku", "email", "phone"})
    if is_id_header and (unique_ratio > 0.3 or nunique >= 10):
        return {
            "column_name": col_name,
            "type": "id",
            "role": "identifier",
            "unit": "id",
            "summable": False,
            "currency_symbol": None,
            "missing_count": missing_count,
            "missing_pct": missing_pct,
            "unique_count": nunique,
            "sample_values": sample_values,
            "stats": {"unique_count": nunique},
        }

    if nunique <= 50 or (unique_ratio <= 0.35 and not _looks_like_prose(series)):
        vc = non_null.astype(str).str.strip().value_counts()
        top_values = [
            {
                "value": str(mask_value(v, col_name, row_idx=i)),
                "count": int(c),
                "pct": round(c / n_non_null * 100, 1),
            }
            for i, (v, c) in enumerate(vc.head(8).items())
        ]
        return {
            "column_name": col_name,
            "type": "categorical",
            "role": "dimension",
            "unit": "category",
            "summable": False,
            "currency_symbol": None,
            "missing_count": missing_count,
            "missing_pct": missing_pct,
            "unique_count": nunique,
            "sample_values": sample_values,
            "stats": {"unique_count": nunique, "top_values": top_values},
        }

    if unique_ratio >= 0.85 and not _looks_like_prose(series) and norm not in {"title", "name", "movie", "show"}:
        return {
            "column_name": col_name,
            "type": "id",
            "role": "identifier",
            "unit": "id",
            "summable": False,
            "currency_symbol": None,
            "missing_count": missing_count,
            "missing_pct": missing_pct,
            "unique_count": nunique,
            "sample_values": sample_values,
            "stats": {"unique_count": nunique},
        }

    return {
        "column_name": col_name,
        "type": "text",
        "role": "text",
        "unit": "text",
        "summable": False,
        "currency_symbol": None,
        "missing_count": missing_count,
        "missing_pct": missing_pct,
        "unique_count": nunique,
        "sample_values": sample_values,
        "stats": {"unique_count": nunique},
    }


def profile_for_understanding(df: pd.DataFrame, filename: str = "data.csv") -> dict[str, Any]:
    """Step 1 deterministic profiler producing the complete column + sample profile."""
    if df.empty and len(df.columns) == 0:
        raise ValueError("The uploaded file contains no data or columns.")

    row_count = int(len(df))
    col_count = int(len(df.columns))
    duplicate_count = int(df.duplicated().sum())

    columns: list[dict[str, Any]] = []
    total_missing_pct = 0.0
    for col in df.columns:
        col_str = str(col)
        col_prof = _infer_column_semantics(df[col], col_str, row_count)
        total_missing_pct += col_prof["missing_pct"]
        columns.append(col_prof)

    avg_missing_pct = total_missing_pct / max(col_count, 1)
    duplicate_pct = (duplicate_count / max(row_count, 1)) * 100.0
    quality_score = round(max(0.0, min(100.0, 100.0 - (avg_missing_pct * 0.5 + duplicate_pct * 0.3))), 1)

    raw_samples: list[dict[str, Any]] = []
    for _, row in df.head(5).iterrows():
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
                rec[str(col)] = None if math.isnan(f) else f
            elif isinstance(val, pd.Timestamp):
                rec[str(col)] = val.strftime("%Y-%m-%d")
            else:
                rec[str(col)] = str(val)
        raw_samples.append(rec)

    masked_rows = mask_sample_rows(raw_samples)

    return {
        "filename": filename,
        "row_count": row_count,
        "col_count": col_count,
        "duplicate_count": duplicate_count,
        "quality_score": quality_score,
        "columns": columns,
        "masked_sample_rows": masked_rows,
    }
