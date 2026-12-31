"""
Tools the SEC research agent can call.

Each tool returns a JSON-serialisable dict for the model and records what it
returned in an `Evidence` object, so the final answer can be cited and checked.

Facts are selected by their actual period dates, never by the stored
`fiscal_year` label. A filing also reports prior-year and year-to-date
comparatives under its own label, and 52/53-week filers whose year ends in the
first days of a month (e.g. AVGO, Nov 3 2024) are labelled a year late.
"""

import ast
import bisect
import json
import operator
import re
import threading
import time
from datetime import timedelta

from chunk_and_embed import EMBEDDING_MODEL, generate_embeddings, rerank
from config import FISCAL_YEAR_END_MONTH, TICKERS, build_filing_url
from db import get_db_connection
from guardrails import load_guardrails
from rag_query import CONCEPT_ALIASES, resolve_concepts

ANNUAL_DAYS = (350, 380)
QUARTER_DAYS = (80, 105)
HALF_DAYS = (170, 195)
NINE_MONTH_DAYS = (260, 290)

MAX_YEARS = 16
MAX_SERIES = 24
MAX_CHUNK_CHARS = 1800
MAX_STATEMENT_CHARS = 9000

SECTION_IDS = {
    "risk_factors": ["item_1a_risk_factors"],
    "mdna": ["item_7_mda", "item_2_mda"],
    "business": ["item_1_business"],
}

# Metrics derived from two others. `rag_query.COMPUTED_METRICS` covers FCF only,
# and the "ebitda" alias there resolves to operating income alone.
COMPUTED = {
    "free cash flow": ("operating cash flow", "capex", lambda a, b: a - abs(b), "operating cash flow - capex"),
    "ebitda": ("operating income", "depreciation and amortization", lambda a, b: a + b, "operating income + D&A"),
}
COMPUTED["fcf"] = COMPUTED["free cash flow"]

_rerank_lock = threading.Lock()  # the cross-encoder is lazily loaded and shared


class ToolError(Exception):
    """A problem the model can fix by changing its arguments."""


# --- Evidence ---------------------------------------------------------------

_NUMBER_RE = re.compile(
    r"(?P<cur>\$)?\s?(?P<num>\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)"
    r"\s?(?P<suffix>trillion\b|billion\b|million\b|thousand\b|percentage points?\b|pp\b|percent\b|%|[TBMK]\b)?",
    re.IGNORECASE,
)
_SCALES = {"trillion": 1e12, "t": 1e12, "billion": 1e9, "b": 1e9,
           "million": 1e6, "m": 1e6, "thousand": 1e3, "k": 1e3}


def parse_numbers(text: str) -> list[dict]:
    """Extract numbers as {raw, value, tolerance, percent, material}.

    `tolerance` is half a unit in the last printed place, so "$383.3B" matches
    383,285,000,000. `material` marks figures that carry a $, scale or percent.
    """
    found = []
    for m in _NUMBER_RE.finditer(text or ""):
        num, suffix = m["num"].replace(",", ""), (m["suffix"] or "").lower()
        percent = suffix.startswith("perc") or suffix in ("%", "pp")
        scale = _SCALES.get(suffix, 1.0)
        decimals = len(num.split(".")[1]) if "." in num else 0
        found.append({
            "raw": m.group(0).strip(),
            "value": float(num) * scale,
            "tolerance": 0.5001 * 10 ** -decimals * scale,
            "percent": percent,
            "material": bool(m["cur"] or suffix),
        })
    return found


class Evidence:
    """Everything the tools returned during one run: filings and figures."""

    def __init__(self, cost_tracker=None):
        self.cost_tracker = cost_tracker
        self._lock = threading.Lock()
        self._sources: dict[str, dict] = {}
        self._amounts: list[float] = []
        self._percents: list[float] = []

    def cite(self, accession: str | None, ticker: str, form: str, period: str, detail: str = "") -> int | None:
        """Register a filing and return its citation number."""
        if not accession:
            return None
        with self._lock:
            src = self._sources.get(accession)
            if src is None:
                src = self._sources[accession] = {
                    "id": len(self._sources) + 1,
                    "filing": f"[{form}] {ticker}, FY {period}",
                    "reference": "",
                    "ticker": ticker,
                    "filing_url": build_filing_url(accession, ticker),
                }
            if detail and detail not in src["reference"]:
                src["reference"] = "; ".join(filter(None, [src["reference"], detail]))
            return src["id"]

    @property
    def sources(self) -> list[dict]:
        with self._lock:
            return sorted((dict(s) for s in self._sources.values()), key=lambda s: s["id"])

    def add_amounts(self, *values):
        with self._lock:
            for v in values:
                if v is not None:
                    bisect.insort(self._amounts, abs(float(v)))

    def add_percents(self, *values):
        with self._lock:
            for v in values:
                if v is not None:
                    bisect.insort(self._percents, abs(float(v)))

    def add_unscaled(self, value):
        """Record a number whose unit (ones, thousands, millions...) is unknown."""
        self.add_amounts(*(value * s for s in (1, 1e3, 1e6, 1e9)))

    def add_text(self, text: str):
        for n in parse_numbers(text):
            if n["percent"]:
                self.add_percents(n["value"])
            elif n["raw"][-1:].isalpha():
                self.add_amounts(n["value"])
            else:
                self.add_unscaled(n["value"])

    def supports(self, value: float, tolerance: float, percent: bool = False) -> bool:
        pool = self._percents if percent else self._amounts
        value = abs(value)
        with self._lock:
            i = bisect.bisect_left(pool, value - tolerance)
            return i < len(pool) and pool[i] <= value + tolerance


# --- Period and formatting helpers ------------------------------------------

def fiscal_period(ticker: str, period_end) -> tuple[int, int]:
    """Return (fiscal_year, fiscal_quarter) for a period end date."""
    d = period_end - timedelta(days=7)  # 52/53-week years spill into the next month
    fye = FISCAL_YEAR_END_MONTH.get(ticker, 12)
    return d.year + (d.month > fye), (d.month - fye - 1) % 12 // 3 + 1


def _within(days: int | None, bounds: tuple[int, int]) -> bool:
    return days is not None and bounds[0] <= days <= bounds[1]


def _unit(concept: str) -> str:
    if "PerShare" in concept:
        return "USD/share"
    if "Shares" in concept and "Payments" not in concept and "Value" not in concept:
        return "shares"
    return "USD"


def _display(value: float, unit: str) -> str:
    if unit == "USD/share":
        return f"${value:,.2f}"
    prefix, sign = ("$" if unit == "USD" else ""), ("-" if value < 0 else "")
    for scale, suffix in ((1e12, "T"), (1e9, "B"), (1e6, "M")):
        if abs(value) >= scale:
            return f"{sign}{prefix}{abs(value) / scale:,.2f}{suffix}"
    return f"{sign}{prefix}{abs(value):,.0f}"


def _check_ticker(ticker: str) -> str:
    t = (ticker or "").upper().strip().replace(".", "-")
    t = {"GOOG": "GOOGL", "BRK-A": "BRK-B", "BRKB": "BRK-B"}.get(t, t)
    if t not in TICKERS:
        raise ToolError(f"{ticker} is not covered. Covered tickers: {', '.join(TICKERS)}.")
    return t


def _check_year(year: int) -> int:
    scope = load_guardrails().get("scope", {})
    lo, hi = scope.get("min_year", 2010), scope.get("max_year", 2027)
    if not lo <= year <= hi:
        raise ToolError(f"Fiscal year {year} is outside coverage ({lo}-{hi}).")
    return year


def _query(sql: str, params: tuple) -> list[tuple]:
    with get_db_connection() as conn:
        try:
            with conn.cursor() as cur:
                cur.execute(sql, params)
                return cur.fetchall()
        finally:
            conn.rollback()  # read-only: never return an open transaction to the pool


# --- Filings ----------------------------------------------------------------

def _filings(ticker: str) -> list[dict]:
    """All filings for a ticker, newest first, with the fiscal year corrected."""
    rows = _query(
        "SELECT accession_number, form_type, fiscal_year, fiscal_period, filing_date "
        "FROM filings WHERE ticker = %s AND form_type IN ('10-K', '10-Q') ORDER BY filing_date DESC",
        (ticker,),
    )
    fye = FISCAL_YEAR_END_MONTH.get(ticker, 12)
    out = []
    for accession, form, label, period, filed in rows:
        quarter = int(period[1]) if form == "10-Q" and re.fullmatch(r"Q[1-4]", period or "") else None
        # A 10-K covers the last fiscal year that ended before it was filed.
        year = filed.year - (filed.month <= fye) if form == "10-K" else label
        out.append({"accession": accession, "form": form, "label_year": label,
                    "year": year, "quarter": quarter, "filed": filed})
    return out


def _period_of(filing: dict) -> str:
    return f"{filing['year']}" + (f" Q{filing['quarter']}" if filing["quarter"] else "")


def _filing_periods(ticker: str) -> dict[str, str]:
    """Map accession number to the period the filing itself covers."""
    return {f["accession"]: _period_of(f) for f in _filings(ticker)}


def _find_filing(ticker: str, year: int | None, quarter: int | None) -> dict:
    filings = _filings(ticker)
    form = "10-Q" if quarter else "10-K"
    if quarter == 4:
        raise ToolError("There is no Q4 10-Q. Use the 10-K (fiscal_quarter null).")
    for f in filings:
        if f["form"] == form and (year is None or f["year"] == year) and (not quarter or f["quarter"] == quarter):
            return f
    have = sorted({f["year"] for f in filings if f["form"] == form})
    want = f"FY{year}" + (f" Q{quarter}" if quarter else "")
    raise ToolError(f"No {form} for {ticker} {want}. Available fiscal years: {have}.")


_coverage_cache: tuple[float, str] | None = None


def coverage_summary() -> str:
    """One line per company describing what is in the database (cached for an hour)."""
    global _coverage_cache
    if _coverage_cache and time.time() - _coverage_cache[0] < 3600:
        return _coverage_cache[1]
    months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
    lines = []
    for t in TICKERS:
        filings = _filings(t)
        annual = [f["year"] for f in filings if f["form"] == "10-K"]
        latest_q = max(((f["year"], f["quarter"] or 0) for f in filings if f["form"] == "10-Q"), default=None)
        line = f"- {t}: fiscal year ends {months[FISCAL_YEAR_END_MONTH[t] - 1]}"
        if annual:
            line += f"; 10-Ks FY{min(annual)}-FY{max(annual)}"
        if latest_q:
            line += f"; latest 10-Q FY{latest_q[0]} Q{latest_q[1]}"
        lines.append(line)
    _coverage_cache = (time.time(), "\n".join(lines))
    return _coverage_cache[1]


# --- Tool: get_metrics ------------------------------------------------------

def _resolve(metric: str) -> tuple[list[str], str | None]:
    """Map a metric name to XBRL concepts, with a note if the match is inexact."""
    key = metric.lower().strip()
    if key in CONCEPT_ALIASES:
        return CONCEPT_ALIASES[key], None
    concepts = [c for c in resolve_concepts([metric]).get(metric, []) if not c.startswith("_")]
    if not concepts:
        raise ToolError(f"No XBRL concept matches '{metric}'. Try a standard line item, "
                        "get_statement, or search_filings.")
    return concepts, f"'{metric}' has no exact mapping; used the closest concept. Check it is what you need."


def _facts(table: str, ticker: str, concepts: list[str]) -> list[dict]:
    rows = _query(
        f"SELECT a.concept, a.value, a.start_date, a.end_date, a.instant_date, "
        f"f.accession_number, f.form_type "
        f"FROM {table} a JOIN filings f ON f.id = a.filing_id "
        f"WHERE a.ticker = %s AND a.concept = ANY(%s) AND a.dimension IS NULL AND a.value IS NOT NULL "
        f"ORDER BY f.filing_date DESC",
        (ticker, concepts),
    )
    out = []
    for concept, value, start, end, instant, accession, form in rows:
        when = instant or end
        if when is None:
            continue
        out.append({
            "concept": concept, "value": float(value), "end": when,
            "days": None if instant or not start else (end - start).days,
            "accession": accession, "form": form,
        })
    return out


def _pick(facts: list[dict], concepts: list[str]) -> dict | None:
    """Choose one fact for a period: preferred concept first, then newest filing."""
    if not facts:
        return None
    if any("Revenue" in c for c in concepts):
        # Total revenue is a superset of contract revenue, so take the larger
        # consolidated figure rather than whichever tag is listed first.
        newest = {}
        for f in facts:
            newest.setdefault(f["concept"], f)
        return max(newest.values(), key=lambda f: f["value"])
    return min(facts, key=lambda f: concepts.index(f["concept"]))  # stable: newest first


def _annual_points(ticker: str, concepts: list[str]) -> dict[int, dict]:
    grouped: dict[int, list] = {}
    for f in _facts("annual_facts", ticker, concepts):
        year, quarter = fiscal_period(ticker, f["end"])
        if _within(f["days"], ANNUAL_DAYS) or (f["days"] is None and quarter == 4):
            grouped.setdefault(year, []).append(f)
    return {y: _pick(fs, concepts) for y, fs in grouped.items()}


def _quarterly_points(ticker: str, concepts: list[str]) -> dict[tuple[int, int], dict]:
    """Discrete quarters. Fills gaps by differencing year-to-date and annual totals."""
    single: dict[tuple, list] = {}
    ytd: dict[tuple, list] = {}
    for f in _facts("quarterly_facts", ticker, concepts):
        key = fiscal_period(ticker, f["end"])
        if f["days"] is None or _within(f["days"], QUARTER_DAYS):
            single.setdefault(key, []).append(f)
        elif (key[1] == 2 and _within(f["days"], HALF_DAYS)) or (key[1] == 3 and _within(f["days"], NINE_MONTH_DAYS)):
            ytd.setdefault(key, []).append(f)

    points = {k: _pick(v, concepts) for k, v in single.items()}
    totals = {k: _pick(v, concepts) for k, v in ytd.items()}
    annual = _annual_points(ticker, concepts)
    additive = _unit(concepts[0]) == "USD"

    for year in {y for y, _ in points} | set(annual):
        fy = annual.get(year)
        if fy and fy["days"] is None:
            points.setdefault((year, 4), fy)  # balance sheet at year end
            continue
        if not additive:
            continue
        for q in (2, 3, 4):
            total = fy if q == 4 else totals.get((year, q))
            prior = [points.get((year, i)) for i in range(1, q)]
            if (year, q) in points or not total or not all(prior):
                continue
            if any(p["concept"] != total["concept"] for p in prior):
                continue  # differencing across tags would invent a number
            points[(year, q)] = {
                **total, "value": total["value"] - sum(p["value"] for p in prior),
                "derived": f"{'full year' if q == 4 else 'year-to-date'} minus Q1-Q{q - 1}" if q > 2
                           else "year-to-date minus Q1",
            }
    return points


def _series(ticker: str, metric: str, period: str) -> tuple[dict, str | None, str]:
    """Return ({period_key: point}, note, unit) for one ticker and metric."""
    fetch = _annual_points if period == "annual" else _quarterly_points
    computed = COMPUTED.get(metric.lower().strip())
    if not computed:
        concepts, note = _resolve(metric)
        return fetch(ticker, concepts), note, _unit(concepts[0])
    left_name, right_name, combine, formula = computed
    left, right = (fetch(ticker, _resolve(n)[0]) for n in (left_name, right_name))
    points = {
        k: {**left[k], "concept": metric, "value": combine(left[k]["value"], right[k]["value"]), "derived": formula}
        for k in left.keys() & right.keys()
    }
    return points, f"Computed as {formula}; not a reported line item.", "USD"


def get_metrics(ev: Evidence, tickers: list[str], metrics: list[str], start_year: int,
                end_year: int, period: str) -> dict:
    tickers = list(dict.fromkeys(_check_ticker(t) for t in tickers))
    if not tickers or not metrics:
        raise ToolError("Give at least one ticker and one metric.")
    if end_year < start_year:
        start_year, end_year = end_year, start_year
    _check_year(start_year), _check_year(end_year)
    if end_year - start_year >= MAX_YEARS + 2:
        raise ToolError("Year range is too long.")
    if len(tickers) * len(metrics) > MAX_SERIES:
        raise ToolError(f"Too many series; keep tickers x metrics at or below {MAX_SERIES}.")

    series = []
    for t in tickers:
        periods = _filing_periods(t)
        for metric in metrics:
            entry = {"ticker": t, "metric": metric}
            try:
                points, note, unit = _series(t, metric, period)
            except ToolError as e:
                series.append({**entry, "error": str(e)})
                continue
            rows, concepts = [], set()
            for key in sorted(points):
                year = key if period == "annual" else key[0]
                if not start_year <= year <= end_year:
                    continue
                p = points[key]
                label = f"{year}" if period == "annual" else f"{year} Q{key[1]}"
                row = {"period": f"FY{label}", "period_end": p["end"].isoformat(),
                       "value": round(p["value"], 4), "display": _display(p["value"], unit)}
                prev = points.get(key - 1 if period == "annual" else (key[0] - 1, key[1]))
                if prev and prev["value"] > 0:
                    row["yoy_pct"] = round((p["value"] / prev["value"] - 1) * 100, 2)
                    ev.add_percents(row["yoy_pct"])
                if p.get("derived"):
                    row["derived"] = p["derived"]
                # Often a later filing that restates this period as a comparative.
                row["source"] = ev.cite(p["accession"], t, p["form"], periods.get(p["accession"], label), metric)
                ev.add_amounts(p["value"])
                concepts.add(p["concept"])
                rows.append(row)
            entry.update(unit=unit, concepts=sorted(concepts), points=rows)
            notes = [note] if note else []
            if unit in ("USD/share", "shares"):
                notes.append("As filed; older periods may not reflect later stock splits.")
                if period == "quarterly":
                    notes.append("Q4 is not derivable for this unit.")
            elif period == "quarterly" and rows and len({key[1] for key in points}) < 4:
                notes.append("Some quarters are missing. The quarterly cash_flow or income_statement from "
                             "get_statement may have them, often as year-to-date totals.")
            if not rows:
                notes.append("No data for this range.")
            if notes:
                entry["notes"] = notes
            series.append(entry)
    return {"series": series}


# --- Tool: get_segments -----------------------------------------------------

_SKIP_AXES = ("ConsolidationItems", "LegalEntity", "ConsolidatedEntities", "PerformanceObligation",
              "Scenario", "Restatement", "RelatedParty", "MajorCustomers", "ConcentrationRisk")


_AXIS_NAMES = {"StatementGeographicalAxis": "Geography", "StatementBusinessSegmentsAxis": "Business segment",
               "ProductOrServiceAxis": "Product or service",
               "ProductsOrServicesSecondaryCategorizationAxis": "Other product grouping"}


def _pretty(name: str) -> str:
    name = re.sub(r"(Member|Axis)$", "", name.split(":")[-1])
    return re.sub(r"(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])", " ", name)


def get_segments(ev: Evidence, ticker: str, metric: str, fiscal_year: int, fiscal_quarter: int | None) -> dict:
    t = _check_ticker(ticker)
    _check_year(fiscal_year)
    if fiscal_quarter == 4:
        raise ToolError("Segment data for Q4 is not filed separately. Use fiscal_quarter null for the full year.")
    concepts, note = _resolve(metric)
    table, bounds = ("quarterly_facts", QUARTER_DAYS) if fiscal_quarter else ("annual_facts", ANNUAL_DAYS)
    rows = _query(
        f"SELECT a.concept, a.dimension, a.member, a.value, a.start_date, a.end_date, a.instant_date, "
        f"f.accession_number, f.form_type FROM {table} a JOIN filings f ON f.id = a.filing_id "
        f"WHERE a.ticker = %s AND a.concept = ANY(%s) AND a.dimension IS NOT NULL AND a.value IS NOT NULL "
        f"ORDER BY f.filing_date DESC",
        (t, concepts),
    )
    # breakdown (axis, concept, filing) -> member -> {year: value}
    groups: dict[tuple, dict] = {}
    for concept, axis, member, value, start, end, instant, accession, form in rows:
        when = instant or end
        if when is None or not member or any(s in axis for s in _SKIP_AXES):
            continue
        if not instant and not (start and _within((end - start).days, bounds)):
            continue
        year, quarter = fiscal_period(t, when)
        if year not in (fiscal_year, fiscal_year - 1) or quarter != (fiscal_quarter or 4):
            continue
        years = groups.setdefault((axis.split(":")[-1], concept, accession, form), {}).setdefault(member, {})
        # A member can also appear in finer cross-tabs; the largest is its total.
        years[year] = max(years.get(year, float("-inf")), float(value))

    # Prefer the period's own filing: later ones often recast segments, and carry
    # no prior year for the oldest period they show.
    period = f"{fiscal_year}" + (f" Q{fiscal_quarter}" if fiscal_quarter else "")
    periods = _filing_periods(t)
    best: dict[str, tuple] = {}
    for key, members in groups.items():
        rank = (periods.get(key[2]) == period, sum(fiscal_year in y for y in members.values()))
        if rank[1] and (key[0] not in best or rank > best[key[0]][0]):
            best[key[0]] = (rank, key, members)
    if not best:
        raise ToolError(f"No {metric} breakdown for {t} FY{fiscal_year}"
                        + (f" Q{fiscal_quarter}" if fiscal_quarter else "")
                        + ". Try search_filings in the mdna section.")

    breakdowns = []
    for axis, (_, (_, concept, accession, form), members) in best.items():
        unit, items, by = _unit(concept), [], _AXIS_NAMES.get(axis) or _pretty(axis)
        for member, years in members.items():
            if fiscal_year not in years:
                continue
            value, prior = years[fiscal_year], years.get(fiscal_year - 1)
            item = {"name": _pretty(member), "value": value, "display": _display(value, unit)}
            if prior and prior > 0:
                item["prior_year"] = _display(prior, unit)
                item["yoy_pct"] = round((value / prior - 1) * 100, 2)
                ev.add_percents(item["yoy_pct"])
            ev.add_amounts(value, prior)
            items.append(item)
        items.sort(key=lambda i: -i["value"])
        breakdowns.append({"by": by, "concept": concept, "items": items[:20],
                           "source": ev.cite(accession, t, form, periods.get(accession, period),
                                             f"{metric} by {by.lower()}")})
    notes = ["Items within a breakdown can overlap (e.g. a product line and its parent), so do not assume they sum.",
             "As originally reported; later filings may have recast segments."]
    if note:
        notes.append(note)
    return {"ticker": t, "period": f"FY{period}", "breakdowns": breakdowns, "notes": notes}


# --- Tool: search_filings ---------------------------------------------------

def search_filings(ev: Evidence, query: str, ticker: str, fiscal_year: int | None,
                   fiscal_quarter: int | None, section: str, top_k: int) -> dict:
    t = _check_ticker(ticker)
    if fiscal_quarter and fiscal_year is None:
        raise ToolError("Give fiscal_year together with fiscal_quarter.")
    filing = _find_filing(t, fiscal_year, fiscal_quarter)
    top_k = max(1, min(top_k, 8))

    started = time.time()
    embeddings, usage = generate_embeddings([query], return_usage=True)
    if not embeddings or embeddings[0] is None:
        raise RuntimeError("embedding request failed")
    if ev.cost_tracker and usage.get("prompt_tokens"):
        ev.cost_tracker.record_embedding("embed", EMBEDDING_MODEL, usage["prompt_tokens"],
                                         (time.time() - started) * 1000)

    table = "sections_10q" if fiscal_quarter else "sections_10k"
    where = "is_chunked AND embedding IS NOT NULL AND ticker = %s AND fiscal_year = %s"
    # Some rows predate accession tracking; those can only be matched by label.
    where += " AND (accession_number = %s OR COALESCE(accession_number, '') = '')"
    params: list = [t, filing["label_year"], filing["accession"]]
    if fiscal_quarter:
        where += " AND fiscal_quarter = %s"
        params.append(fiscal_quarter)
    if section != "any":
        where += " AND section_id = ANY(%s)"
        params.append(SECTION_IDS[section])
    # Filter first, then rank exactly: the ivfflat index would apply the filter
    # after an approximate search over every company and miss most matches.
    rows = _query(
        f"WITH c AS MATERIALIZED (SELECT section_title, subsection_heading, section_text, embedding "
        f"FROM {table} WHERE {where}) "
        f"SELECT section_title, subsection_heading, section_text FROM c ORDER BY embedding <=> %s::vector LIMIT 25",
        (*params, embeddings[0]),
    )
    period = f"{filing['year']}" + (f" Q{fiscal_quarter}" if fiscal_quarter else "")
    if not rows:
        return {"filing": f"{t} {filing['form']} FY{period}", "excerpts": [],
                "note": "No indexed text for this filing and section. Try section 'any' or another period."}

    docs = [{"section": s, "heading": h, "text": x} for s, h, x in {r[2]: r for r in rows}.values()]
    with _rerank_lock:
        docs = rerank(query, docs, top_k=top_k)
    excerpts = []
    for d in docs:
        text = d["text"][:MAX_CHUNK_CHARS]
        ev.add_text(text)
        relevance = {"relevance": round(d["rerank_score"], 2)} if "rerank_score" in d else {}
        excerpts.append({"section": d["section"], "heading": d["heading"], **relevance, "text": text,
                         "source": ev.cite(filing["accession"], t, filing["form"], period, d["section"])})
    return {"filing": f"{t} {filing['form']} FY{period}, filed {filing['filed']}", "excerpts": excerpts}


# --- Tool: get_statement ----------------------------------------------------

def get_statement(ev: Evidence, ticker: str, statement: str, fiscal_year: int, fiscal_quarter: int | None) -> dict:
    t = _check_ticker(ticker)
    filing = _find_filing(t, fiscal_year, fiscal_quarter)
    rows = _query(
        "SELECT markdown_content FROM financial_documents WHERE ticker = %s AND statement_type = %s "
        "AND fiscal_year = %s AND form_type = %s AND fiscal_quarter IS NOT DISTINCT FROM %s LIMIT 1",
        (t, statement, filing["label_year"], filing["form"], fiscal_quarter),
    )
    if not rows:
        raise ToolError(f"No {statement} stored for {t} FY{fiscal_year}. Use get_metrics instead.")
    content = rows[0][0]
    ev.add_text(content[:MAX_STATEMENT_CHARS])
    period = f"{fiscal_year}" + (f" Q{fiscal_quarter}" if fiscal_quarter else "")
    return {"ticker": t, "period": f"FY{period}", "statement": content[:MAX_STATEMENT_CHARS],
            "truncated": len(content) > MAX_STATEMENT_CHARS,
            "note": "Column headers show the real period dates; check them against the period you want.",
            "source": ev.cite(filing["accession"], t, filing["form"], period, statement.replace("_", " "))}


# --- Tool: calculate --------------------------------------------------------

_BINARY = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul,
           ast.Div: operator.truediv, ast.Pow: operator.pow}
_FUNCTIONS = {"abs": abs, "min": min, "max": max}


def safe_eval(expression: str) -> tuple[float, list[float]]:
    """Evaluate plain arithmetic. Returns (result, literal operands)."""
    if len(expression) > 500:
        raise ToolError("Expression is too long.")
    operands: list[float] = []

    def walk(node):
        if isinstance(node, ast.Expression):
            return walk(node.body)
        if isinstance(node, ast.Constant) and type(node.value) in (int, float):
            operands.append(float(node.value))
            return float(node.value)
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.USub, ast.UAdd)):
            value = walk(node.operand)
            return -value if isinstance(node.op, ast.USub) else value
        if isinstance(node, ast.BinOp) and type(node.op) in _BINARY:
            left, right = walk(node.left), walk(node.right)
            if isinstance(node.op, ast.Pow) and abs(right) > 50:
                raise ToolError("Exponent is too large.")
            return _BINARY[type(node.op)](left, right)
        if (isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
                and node.func.id in _FUNCTIONS and node.args and not node.keywords):
            return _FUNCTIONS[node.func.id](*(walk(a) for a in node.args))
        raise ToolError("Only numbers, + - * / **, parentheses, abs, min and max are allowed.")

    try:
        result = walk(ast.parse(expression.replace(",", "") if "(" not in expression else expression, mode="eval"))
        if isinstance(result, complex):
            raise ToolError("Result is not a real number.")
        return float(result), operands
    except (SyntaxError, ZeroDivisionError, OverflowError, TypeError, ValueError, RecursionError) as e:
        raise ToolError(f"Cannot evaluate '{expression}': {e}") from None


def calculate(ev: Evidence, calculations: list[dict]) -> dict:
    results = []
    for c in calculations[:20]:
        entry = {"label": c["label"], "expression": c["expression"]}
        try:
            value, operands = safe_eval(c["expression"])
        except ToolError as e:
            results.append({**entry, "error": str(e)})
            continue
        entry["result"] = round(value, 6)
        # Inputs must come from tool output; small whole numbers are treated as
        # constants (period counts, 100 for percentages).
        unknown = [o for o in operands if not (o.is_integer() and abs(o) <= 100) and not any(
            ev.supports(o * s, abs(o * s) * 0.002) for s in (1, 1e3, 1e6, 1e9))
            and not ev.supports(o, 0.006, percent=True) and o not in (1e3, 1e6, 1e9)]
        if unknown:
            entry["warning"] = (f"Inputs not found in any tool result: {unknown}. "
                                "Fetch them first; this result does not count as supported.")
        else:
            ev.add_unscaled(value)
            ev.add_percents(value, value * 100)
        results.append(entry)
    return {"results": results}


# --- Company overview (for the UI, not a tool) -------------------------------

COMPANY_NAMES = {
    "AAPL": "Apple", "MSFT": "Microsoft", "NVDA": "NVIDIA", "AMZN": "Amazon", "GOOGL": "Alphabet",
    "META": "Meta", "BRK-B": "Berkshire Hathaway", "LLY": "Eli Lilly", "AVGO": "Broadcom", "JPM": "JPMorgan Chase",
}
_overview_cache: tuple[float, list[dict]] | None = None


def company_overview() -> list[dict]:
    """Latest annual headline figures for every covered company (cached for an hour)."""
    global _overview_cache
    if _overview_cache and time.time() - _overview_cache[0] < 3600:
        return _overview_cache[1]

    def growth(points, year):
        now, before = points.get(year), points.get(year - 1)
        return round((now["value"] / before["value"] - 1) * 100, 1) if now and before and before["value"] > 0 else None

    out = []
    for t in TICKERS:
        revenue, income = (_series(t, m, "annual")[0] for m in ("revenue", "net income"))
        years = revenue.keys() & income.keys()
        if not years:
            continue
        y = max(years)
        filing = next((f for f in _filings(t) if f["form"] == "10-K" and f["year"] == y), None)
        out.append({
            "ticker": t, "name": COMPANY_NAMES[t], "fiscal_year": y,
            "period_end": revenue[y]["end"].isoformat(),
            "revenue": revenue[y]["value"], "revenue_yoy": growth(revenue, y),
            "net_income": income[y]["value"], "net_income_yoy": growth(income, y),
            "net_margin": round(income[y]["value"] / revenue[y]["value"] * 100, 1),
            "filing_url": build_filing_url(filing["accession"], t) if filing else None,
        })
    _overview_cache = (time.time(), out)
    return out


# --- Registry ---------------------------------------------------------------

def _tool(name: str, description: str, properties: dict) -> dict:
    return {"type": "function", "name": name, "description": description, "strict": True,
            "parameters": {"type": "object", "properties": properties,
                           "required": list(properties), "additionalProperties": False}}


_TICKER = {"type": "string", "enum": TICKERS}
_QUARTER = {"type": ["integer", "null"], "description": "1-3 for a 10-Q; null for the full year (10-K)."}

TOOL_SCHEMAS = [
    _tool("get_metrics",
          "Exact reported figures from XBRL for one or more companies over a range of fiscal years, with "
          "year-over-year change. Use for any number on the financial statements. Fetch several tickers and "
          "metrics in one call. Q4 is derived from the annual total.",
          {"tickers": {"type": "array", "items": _TICKER},
           "metrics": {"type": "array", "items": {"type": "string"},
                       "description": "Plain names, e.g. revenue, net income, operating income, eps diluted, "
                                      "capex, free cash flow, total assets, long term debt, research and development."},
           "start_year": {"type": "integer"}, "end_year": {"type": "integer"},
           "period": {"type": "string", "enum": ["annual", "quarterly"]}}),
    _tool("get_segments",
          "Breakdown of a metric (usually revenue) by product, business segment and geography for one fiscal "
          "period, with the prior year. Use to explain what drove a change.",
          {"ticker": _TICKER, "metric": {"type": "string"},
           "fiscal_year": {"type": "integer"}, "fiscal_quarter": _QUARTER}),
    _tool("search_filings",
          "Semantic search over the text of one 10-K or 10-Q. Use for reasons, risks, strategy and management "
          "commentary. Searches a single filing: call it once per company and period.",
          {"query": {"type": "string", "description": "A specific phrase describing the passage to find."},
           "ticker": _TICKER,
           "fiscal_year": {"type": ["integer", "null"], "description": "null for the latest 10-K."},
           "fiscal_quarter": _QUARTER,
           "section": {"type": "string", "enum": ["any", *SECTION_IDS]},
           "top_k": {"type": "integer", "description": "Number of excerpts, 1-8. Usually 4."}}),
    _tool("get_statement",
          "A full financial statement as a table. Use when the user asks for the whole statement, or for a line "
          "item get_metrics cannot find.",
          {"ticker": _TICKER,
           "statement": {"type": "string", "enum": ["income_statement", "balance_sheet", "cash_flow"]},
           "fiscal_year": {"type": "integer"}, "fiscal_quarter": _QUARTER}),
    _tool("calculate",
          "Arithmetic. Use for every figure you state that a tool did not return: margins, ratios, differences, "
          "growth rates, CAGR. Use the numbers exactly as tools returned them. For percentages multiply by 100.",
          {"calculations": {"type": "array", "items": {
              "type": "object", "properties": {"label": {"type": "string"}, "expression": {"type": "string"}},
              "required": ["label", "expression"], "additionalProperties": False}}}),
]

_FUNCS = {"get_metrics": get_metrics, "get_segments": get_segments, "search_filings": search_filings,
          "get_statement": get_statement, "calculate": calculate}


def describe_call(name: str, args: dict) -> str:
    """Short human-readable description of a tool call for the UI trace."""
    def period():
        year, quarter = args.get("fiscal_year"), args.get("fiscal_quarter")
        return (f"FY{year}" if year else "latest 10-K") + (f" Q{quarter}" if quarter else "")
    try:
        if name == "get_metrics":
            a, b = args["start_year"], args["end_year"]
            years = f"FY{a}" if a == b else f"FY{a}-{b}"
            return f"{', '.join(args['metrics'])} for {', '.join(args['tickers'])}, {years} ({args['period']})"
        if name == "get_segments":
            return f"{args['ticker']} {args['metric']} breakdown, {period()}"
        if name == "search_filings":
            return f"\"{args['query']}\" in {args['ticker']} {period()}"
        if name == "get_statement":
            return f"{args['ticker']} {args['statement'].replace('_', ' ')}, {period()}"
        if name == "calculate":
            return "; ".join(c["label"] for c in args["calculations"])
    except (KeyError, TypeError):
        pass
    return name


def summarize_result(name: str, result: dict) -> str:
    """Short outcome line for the UI trace."""
    if "error" in result:
        return result["error"]
    if name == "get_metrics":
        points = sum(len(s.get("points", [])) for s in result["series"])
        empty = [f"{s['ticker']} {s['metric']}" for s in result["series"] if not s.get("points")]
        return f"{points} data points" + (f"; nothing for {', '.join(empty)}" if empty else "")
    if name == "get_segments":
        return "By " + ", ".join(b["by"].lower() for b in result["breakdowns"])
    if name == "search_filings":
        return f"{len(result['excerpts'])} excerpts from {result['filing']}"
    if name == "get_statement":
        return f"Statement for {result['period']}"
    if name == "calculate":
        return "; ".join(f"{r['label']}: {r['result']:,.2f}" if "result" in r else f"{r['label']}: failed"
                         for r in result["results"])
    return "Done"


def run_tool(name: str, arguments: str, ev: Evidence) -> dict:
    """Execute a tool call. Errors are returned to the model so it can adapt."""
    try:
        if name not in _FUNCS:
            raise ToolError(f"Unknown tool {name}.")
        return _FUNCS[name](ev, **json.loads(arguments))
    except ToolError as e:
        return {"error": str(e)}
    except Exception as e:
        print(f"[agent] tool {name} failed: {type(e).__name__}: {e}")
        return {"error": "The tool failed unexpectedly. Try a different approach."}
