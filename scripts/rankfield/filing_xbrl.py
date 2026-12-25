"""Facts read straight from a filing's XBRL, for reports the companyfacts API has not received.

For some filers the SEC's structured-data API stops taking new reports while the filings
themselves keep arriving on EDGAR: in December 2026 23 companies, all of them filing one report
for a parent and its subsidiaries (utilities with their operating companies, REITs with their
operating partnerships), had no facts after April although two more 10-Qs were on file. Every
filing carries its own XBRL, so the figures are there; this module reads them and lays them out
the way companyfacts does, so nothing downstream needs to know where a fact came from.

Only the registrant's own figures are kept. A combined filing reports each subsidiary under a
dimension (dei:LegalEntityAxis), and any fact with a dimension is dropped - the same facts
companyfacts publishes, which carries no dimensional data either.
"""
from __future__ import annotations

import xml.etree.ElementTree as ET

XBRLI = "{http://www.xbrl.org/2003/instance}"
TAXONOMY_PREFIXES = {"us-gaap": "/us-gaap/", "dei": "/dei/"}
UNITS = {"usd": "USD", "shares": "shares", "pure": "pure"}


def _taxonomy(namespace: str) -> str | None:
    for name, marker in TAXONOMY_PREFIXES.items():
        if marker in namespace:
            return name
    return None


def parse_instance(xml_bytes: bytes, *, accn: str, form: str, filed: str) -> dict:
    """{taxonomy: {concept: {"units": {unit: [fact, ...]}}}} - the shape of companyfacts' "facts"."""
    root = ET.fromstring(xml_bytes)
    contexts: dict[str, tuple[str | None, str]] = {}
    for ctx in root.iter(f"{XBRLI}context"):
        if ctx.find(f"{XBRLI}entity/{XBRLI}segment") is not None or ctx.find(f"{XBRLI}scenario") is not None:
            continue  # a subsidiary, a segment or another dimension: not the registrant's own figure
        period = ctx.find(f"{XBRLI}period")
        if period is None:
            continue
        instant = period.findtext(f"{XBRLI}instant")
        if instant:
            contexts[ctx.get("id")] = (None, instant.strip()[:10])
        else:
            start, end = period.findtext(f"{XBRLI}startDate"), period.findtext(f"{XBRLI}endDate")
            if start and end:
                contexts[ctx.get("id")] = (start.strip()[:10], end.strip()[:10])
    units: dict[str, str] = {}
    for unit in root.iter(f"{XBRLI}unit"):
        measures = [m.text.split(":")[-1].lower() for m in unit.iter(f"{XBRLI}measure") if m.text]
        if len(measures) == 1 and measures[0] in UNITS:
            units[unit.get("id")] = UNITS[measures[0]]

    out: dict[str, dict] = {}
    seen: set[tuple] = set()
    for el in root:
        if not el.tag.startswith("{") or el.get("contextRef") is None:
            continue
        namespace, concept = el.tag[1:].split("}", 1)
        taxonomy = _taxonomy(namespace)
        period = contexts.get(el.get("contextRef"))
        unit = units.get(el.get("unitRef") or "")
        if taxonomy is None or period is None or unit is None or el.text is None:
            continue
        try:
            value = float(el.text.strip())
        except ValueError:
            continue
        key = (taxonomy, concept, unit, period)
        if key in seen:
            continue
        seen.add(key)
        fact = {"end": period[1], "val": int(value) if value.is_integer() else value,
                "accn": accn, "fy": None, "fp": None, "form": form, "filed": filed}
        if period[0]:
            fact = {"start": period[0], **fact}
        out.setdefault(taxonomy, {}).setdefault(concept, {"units": {}})["units"].setdefault(unit, []).append(fact)
    return out


def latest_periodic_filed(raw: dict, forms=("10-K", "10-Q", "10-KT")) -> str | None:
    """The newest filing date of a 10-K or 10-Q among the facts companyfacts holds."""
    best = None
    for node in (raw.get("facts") or {}).get("us-gaap", {}).values():
        for rows in (node.get("units") or {}).values():
            for f in rows:
                if f.get("form") in forms and f.get("filed") and (best is None or f["filed"] > best):
                    best = f["filed"]
    return best


def merge_filing_facts(raw: dict, extra: dict) -> dict:
    """companyfacts plus the facts of filings it lacks. The input is not modified."""
    facts = {tax: {c: {"units": {u: list(rows) for u, rows in (node.get("units") or {}).items()},
                       **{k: v for k, v in node.items() if k != "units"}}
                   for c, node in concepts.items()}
             for tax, concepts in (raw.get("facts") or {}).items()}
    for tax, concepts in extra.items():
        for concept, node in concepts.items():
            target = facts.setdefault(tax, {}).setdefault(concept, {"units": {}})["units"]
            for unit, rows in node["units"].items():
                target.setdefault(unit, []).extend(rows)
    return {**raw, "facts": facts}
