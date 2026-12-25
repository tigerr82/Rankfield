from datetime import date

from rankfield.facts import FactSet
from rankfield.filing_xbrl import latest_periodic_filed, merge_filing_facts, parse_instance

INSTANCE = b"""<?xml version="1.0"?>
<xbrli:xbrl xmlns:xbrli="http://www.xbrl.org/2003/instance"
            xmlns:us-gaap="http://fasb.org/us-gaap/2025"
            xmlns:xbrldi="http://xbrl.org/2006/xbrldi"
            xmlns:iso4217="http://www.xbrl.org/2003/iso4217">
  <xbrli:context id="q3"><xbrli:entity><xbrli:identifier scheme="http://www.sec.gov/CIK">0000000001</xbrli:identifier></xbrli:entity>
    <xbrli:period><xbrli:startDate>2026-07-01</xbrli:startDate><xbrli:endDate>2026-09-30</xbrli:endDate></xbrli:period></xbrli:context>
  <xbrli:context id="ytd"><xbrli:entity><xbrli:identifier scheme="http://www.sec.gov/CIK">0000000001</xbrli:identifier></xbrli:entity>
    <xbrli:period><xbrli:startDate>2026-01-01</xbrli:startDate><xbrli:endDate>2026-09-30</xbrli:endDate></xbrli:period></xbrli:context>
  <xbrli:context id="bs"><xbrli:entity><xbrli:identifier scheme="http://www.sec.gov/CIK">0000000001</xbrli:identifier></xbrli:entity>
    <xbrli:period><xbrli:instant>2026-09-30</xbrli:instant></xbrli:period></xbrli:context>
  <xbrli:context id="sub"><xbrli:entity><xbrli:identifier scheme="http://www.sec.gov/CIK">0000000001</xbrli:identifier>
    <xbrli:segment><xbrldi:explicitMember dimension="dei:LegalEntityAxis">x:SubsidiaryMember</xbrldi:explicitMember></xbrli:segment></xbrli:entity>
    <xbrli:period><xbrli:startDate>2026-07-01</xbrli:startDate><xbrli:endDate>2026-09-30</xbrli:endDate></xbrli:period></xbrli:context>
  <xbrli:unit id="usd"><xbrli:measure>iso4217:USD</xbrli:measure></xbrli:unit>
  <us-gaap:Revenues contextRef="q3" unitRef="usd" decimals="-6">7000000000</us-gaap:Revenues>
  <us-gaap:Revenues contextRef="ytd" unitRef="usd" decimals="-6">20000000000</us-gaap:Revenues>
  <us-gaap:Revenues contextRef="sub" unitRef="usd" decimals="-6">5000000000</us-gaap:Revenues>
  <us-gaap:Assets contextRef="bs" unitRef="usd" decimals="-6">90000000000</us-gaap:Assets>
</xbrli:xbrl>"""


def parse():
    return parse_instance(INSTANCE, accn="0000000001-26-000081", form="10-Q", filed="2026-10-21")


def test_keeps_the_registrants_own_figures_and_drops_a_subsidiarys():
    revenue = parse()["us-gaap"]["Revenues"]["units"]["USD"]
    assert sorted(f["val"] for f in revenue) == [7_000_000_000, 20_000_000_000]
    assert all(f["form"] == "10-Q" and f["filed"] == "2026-10-21" for f in revenue)
    assets = parse()["us-gaap"]["Assets"]["units"]["USD"]
    assert assets == [{"end": "2026-09-30", "val": 90_000_000_000, "accn": "0000000001-26-000081",
                       "fy": None, "fp": None, "form": "10-Q", "filed": "2026-10-21"}]


def companyfacts():
    return {"entityName": "X", "facts": {"us-gaap": {
        "Assets": {"units": {"USD": [{"end": "2026-03-31", "val": 80, "form": "10-Q", "filed": "2026-04-23",
                                     "accn": "a"}]}}}}}


def test_finds_the_last_report_companyfacts_received():
    assert latest_periodic_filed(companyfacts()) == "2026-04-23"


def test_merged_facts_are_read_as_of_their_filing_date():
    merged = merge_filing_facts(companyfacts(), parse())
    assert len(companyfacts()["facts"]["us-gaap"]["Assets"]["units"]["USD"]) == 1  # input untouched
    assert FactSet(merged, date(2026, 11, 30)).instant(["Assets"])["val"] == 90_000_000_000
    # Before the filing date the new report is not public, so the scoring date still sees March.
    assert FactSet(merged, date(2026, 10, 20)).instant(["Assets"])["val"] == 80
