# Rankfield

**Sector-relative equity scoring, with the work shown.**

Live: <https://tigerr82.github.io/Rankfield/>

Rankfield ranks every NYSE and NASDAQ common stock above $1B market cap on a transparent,
sector-relative composite score, and shows every sub-score behind every score. A scheduled
batch job produces static JSON; the website only ever reads those files. No live data, no
runtime API calls, no server, no database — and no recurring cost.

---

## What the first real run produced

| | |
|---|---|
| Listed on NYSE/NASDAQ | 6,780 |
| Common stock, above $1B (or within 80% of it if already ranked), one line per company | 2,264 |
| Scored | **1,647** (1,268 operating · 135 banks · 70 insurers · 54 brokers & asset managers · 80 REITs · 40 pre-revenue) |
| Routed to *Insufficient data* | 185 |
| Metric coverage across scored stocks | **94%** |
| Cost | $0 |

---

## Quick start

```bash
pip install -r requirements.txt
export RANKFIELD_USER_AGENT="Your Name your@email.com"   # SEC policy requires a real contact
python scripts/run_all.py
cd site && npm install && npm run dev
```

A full run takes roughly 25–40 minutes, almost all of it fetching EDGAR company facts. The
companyfacts cache in `data/.cache/` makes every later run far faster and is gitignored.

To iterate on the front end without re-running anything, the payloads already in
`site/public/data/` are enough.

---

## Layout

```
scripts/                 Python batch jobs, run in this order
  fetch_universe.py        universe + sector + market cap        -> data/universe.json
  fetch_prices.py          adjusted closes + liquidity           -> data/price_snapshot.json
  fetch_fundamentals.py    SEC EDGAR XBRL, point-in-time         -> data/fundamentals.json
  compute_scores.py        winsorize -> percentile -> factors    -> data/scores_*.json, history/
  build_json.py            publish payloads to the site
  check_drift.py           monthly data-drift gate (opens an issue; blocks on a collapse)
  run_all.py               all of the above, in order
  verify_fundamentals.py   print raw values for a sample, to eyeball before scaling
  test_split_handling.py   acceptance test: splits must not fake a monthly move
  rankfield/
    providers/             the ONLY place external data is fetched
    facts.py               point-in-time view over one company's XBRL facts
    metrics.py             the formula appendix, implemented
    scoring.py             segmentation, percentiles, composite, weight sweep
    drift.py               month-over-month drift report and its issue text
data/
  universe.json            ticker, name, sector, market cap, CIK
  scores_full.json         ranking + all sub-scores + provenance  (the paid-tier shape)
  scores_public.json       ranked list only                       (the free-tier shape)
  history/                 scores_YYYY-MM.json, append-only, never overwritten
  history_index.json       ticker -> [{month, composite, rank, price, factors}]
  coverage_report.json     the funnel, every unresolved metric with its reason, every stale input ignored
  drift_report.json        what changed since last month's run: lost metrics, abandoned tags, candidates
site/                      React + Vite + TypeScript front end
  src/data/repository.ts   the single data-access module - no component fetches a URL
.github/workflows/
  monthly-score.yml        7 crons, all on the 2nd - full scoring run; the first attempt that
                                             fires does the work, the rest stop at the guard, and
                                             the job deploys the site itself when it commits
  weekly-prices.yml        cron 41 7 * * 6 - re-adjusts the scoring-date prices for splits/dividends
                                             (it does not show newer prices - those arrive monthly)
  deploy-site.yml          on push         - tests, build, publish to GitHub Pages
  tests.yml                on push         - Python and TypeScript test suites
```

> The architecture sketch in the brief lists `scores_latest.json` as well. It would be a
> byte-for-byte duplicate of `scores_full.json`, committed monthly, so it is not emitted —
> `scores_full.json` *is* the latest.

---

## The decisions that matter

**Nothing is ranked across the whole market.** Every metric is percentile-ranked within the
stock's own sector, inside its own model-validity segment. Cross-sector ranking is the single
biggest source of wrong answers in this kind of tool.

**Missing is missing.** A metric that cannot be computed is `null`, is logged to
`coverage_report.json` with a reason, and its weight is renormalised away. It is never imputed
as zero, which would silently punish a company for a tagging gap in its filings.

**Point-in-time, via `filed`.** Scoring as of date D uses only facts with `filed <= D`. EDGAR
never overwrites — restatements arrive as later filings — so any past score is reproducible.
This is why the pipeline uses `companyfacts` rather than the cheaper `frames` endpoint:
`frames` carries `accn` but not `filed`, and returns only the latest, possibly restated value.

**History is append-only and is never re-scored.** Changing the weights bumps
`weights_version` and starts a new series; the old series stays exactly as it was. Re-scoring
the past with today's weights guarantees a flattering backtest and destroys the evidential
value of the whole exercise.

**Both endpoints of a price change come from today's adjusted series.** Never from the number
stored last month — after a split that number is on the old basis and a 10-for-1 reads as −90%.
`scripts/test_split_handling.py` proves this against real splits (Netflix's 10-for-1 reports
+13.02%, not −90%).

**Revenue growth is ROIC-conditioned.** Scored in full only where ROIC clears the cost-of-capital
hurdle, and capped at the midpoint where it does not. Expanding while destroying value is not
rewarded. The change in operating income is not conditioned: it already measures the direction of
profit, and inverting it punished companies for shrinking their losses.

**Momentum is deliberately excluded.** It is entirely price, so including it would contaminate
the score-versus-price validation — partly testing whether past price predicts future price.

**Banks are not ranked against industrials.** Operating companies, banks & insurers, REITs, and
pre-revenue biotech are four separate tables, each scored on metrics its companies report. The
four factors assume a normal operating company: JPMorgan legitimately has no gross margin, and a
REIT is scored on funds from operations rather than on depreciated earnings.

---

## Corrections to the record

History is append-only, so any rewrite of a stored month is logged here. There have
been twenty-four: sixteen to the first month, before any comparison depended on it, five to the
second, within days of its publication, two to the third, and one to the fourth.

**2026-12 — the 2026-08 to 2026-11 records regenerated on 2026-12-25/26, on reports filed by each
scoring date that the SEC's structured data never received.** A diagnosis found 23 companies scored
on their March figures in November although two more 10-Qs were on EDGAR: all of them file one
report for a parent and its subsidiaries (NextEra, Southern, Duke and most large utilities; Prologis,
Regency and other REITs with operating partnerships; OneMain, Huntsman). Their companyfacts records
stop in April; the filings themselves carry the figures. `fetch_fundamentals` now asks the filing
index, for every company, for the 10-Qs and 10-Ks filed after the last one companyfacts holds, and
reads those from the filing's own XBRL (`rankfield/filing_xbrl.py`), keeping only the registrant's
figures (a subsidiary is reported under a dimension and dropped, as companyfacts drops it). A filing
counts from its filing date, so each record sees only what was public on its own scoring date. 31
companies were filled this way as of 2026-08-31 and 44 as of 2026-11-30; Citigroup, unranked for want
of fresh SEC data, is ranked in all four months.

Same regeneration: a bank's, insurer's or broker's "fundamentals as of" date now follows the net
income it is scored on. It followed an operating-income line these segments do not score, and
showed the last 10-K for about ten banks whose scored figures were from September.

Each month was refetched fresh from EDGAR and rescored on its own universe and price snapshot, so
no price changed. August's snapshot was not in git: its prices are those of the August record, its
trading volumes and momentum recomputed as of 2026-08-31 (from the next stored snapshot where a
company has since delisted). The fresh refetch also gave August and September the June 10-Qs of 115
companies that the earlier regeneration had read from a stale cache, and the successor registrants
of 2.5 (ExxonMobil, Pinnacle) now count in the earlier months too. Ranked: August 1,646 -> 1,651,
September 1,661 -> 1,665, October 1,647 -> 1,650, November 1,664 -> 1,665; no company dropped out.
August to October keep methodology 2.4 and November 2.5; weights and metric definitions are
unchanged. The previous records are in git.

**2026-11 — the 2026-10 record regenerated once, on 2026-11-02, so that a company the SEC's data
has fallen behind on is not dropped.** The first monthly run under 2.4 scored 1,612 companies,
2.95% fewer than September, and 35 of the 62 that left were excluded by the 200-day freshness rule:
their newest readable report was for the period ending 2026-03-31. Among them were Prologis,
Verisk, Abbott, Humana, Clorox and most of the large US utilities.
None had stopped reporting. The SEC's filing index lists their 10-Qs for June 30 (filed 2026-07-29
for Prologis and Verisk) and Prologis's for September 30 (filed 2026-10-28), but the SEC's
structured data - the XBRL facts every metric here is computed from - stops in March for them. It was
checked outside this code, against the SEC's own companyfacts file, downloaded again on the day: the
gap is the source's. (For Verisk the SEC's aggregated frames file carries the June figures while its
per-company file does not.) A company lost to a gap in its source is the removal this project
refuses to make without a reason.

A company scored last month whose newest report is older than 200 days is now kept, on the last
report that can be read and no longer than 300 days old, if the SEC's filing index shows a newer
10-Q or 10-K that the structured data lacks. The row carries a note saying so, and the Coverage page
lists each one with the report it was scored on and the report the SEC lists; it returns to its
current report the day the SEC publishes it. A company that was not ranked the month before is not
carried, and a company with no newer filing on record is still dropped as stale (63 of the 107
looked up). The filing index is read only for the companies whose readable report is stale, in
`fetch_fundamentals` from now on, and by `scripts/annotate_newer_filings.py` for a fundamentals file
built before the rule.

Weights and factor definitions are unchanged (2.4). October rescored on the fundamentals the monthly
run had just downloaded, with only those 107 companies looked up again; scoring ran on the whole file,
because a percentile moves when a company joins its cohort. Effect: 1,612 -> 1,647 scored, drift
-2.95% -> -0.84%, and 27 companies left the ranking, every one for a stated reason: 14 left the
listing feed (acquired or merged), 11 fell under 80% of the $1 billion floor, one missed the volume
line and one scored on too few metrics. The first October record is in git.

Not fixed: Citigroup's structured data stops at December 2025. It was not ranked in September, so
there was nothing to carry.

The same day, the monthly run was found to have scored October correctly and published September: the
deploy workflow checked out the commit the run started at, not the commit the run had just pushed, so
the site was rebuilt from the previous state. The weekly price run, which publishes the same way,
had the same lag. The checkout takes the tip of `main` now.

**2026-10 — methodology 2.4: the banks table corrected, and both months regenerated.** A reader
asked why JPMorgan, one of the best-run banks in the world, ranked 125th of 165 banks. Its
operating measures were the best in the table - return on equity 97.6th percentile, earnings
stability 94th, efficiency 81st - and the way the table was built pulled it down:

- *Net interest income over total assets was a poor margin proxy.* Total assets include trading
  and securities balances, so it penalised a bank for the shape of its balance sheet; across the
  banks it correlated -0.37 with size. It is no longer a score.
- *Two price-to-book yields counted one measure twice, and read an earned premium as a dear price.*
  The best return in the group trades at the highest multiple of book, so a plain book yield marked
  JPMorgan down for being good. They are replaced by one measure: log(price / tangible book)
  regressed on return on tangible equity within the bank's group, scored as the distance below that
  line.
- *Banks were compared with every size of bank.* A global bank funds itself, holds capital and earns
  its margin differently from a community lender, and equity over assets is structurally lower for
  the large. Banks are now ranked against banks of their own size - large (16, market cap over
  $20 billion), regional (51) and community (59) - with the card and consumer lenders (11) apart.
  The list is still one list, sorted on one score; the groups decide only whom each measure is
  taken against, as sectors do in the operating table.
- *The banks table held 28 companies that are not banks.* Nasdaq files credit bureaus, S&P Global
  and Moody's, Coinbase, bitcoin miners, fintech marketplaces and mortgage originators under
  "consumer services", and they were scored on net interest income and efficiency ratios. A
  company under that label (or "finance companies") is now a lender only on evidence - it holds
  its assets at fair value like a fund, or earns a spread of at least 4% of assets - and the rest
  are scored as operating companies. Seven of them have too little operating data to score and now
  sit in *Insufficient data*, where before they were ranked on measures that did not describe them.

Weights are unchanged; the version moved to 2.4 because the Valuation, Quality and Health inputs of
the banks table changed, and so did who is in it. JPMorgan 125th of 165 -> 55th of 137 (54.2),
Bank of America 139th -> 83rd, Wells Fargo 136th -> 49th; the large banks now span 2nd to 132nd.
Both months regenerated from fresh EDGAR downloads, each with its own scoring date; the 2.3 records
are in git.

**2026-11 — methodology 2.5: a shorter history is enough to be ranked.** A reader asked why Sandisk,
a listed company with years of accounts and wide coverage, was not ranked in August and September.
It was spun off from Western Digital in February 2025, so under its own filer number it had seven
periodic filings until its 10-Q of 30 October, and the structural filter required eight. The rule
existed so that growth metrics are not built on too little history, but the coverage rule already
sends a company without enough resolvable metrics to *Insufficient data*; the filing count shut out
companies that could be scored. The minimum is now five filings. A dry run on the October data (in a
scratch copy; nothing published) ranked 17 more companies out of 39 newly eligible, mostly in the
middle and lower half; existing companies moved a median 0.1 composite points and 5 places, none
dropped out, and Sandisk stayed first. Applies from the December run; the August to October records
keep 2.4 and are not re-scored. Weights and factor definitions are unchanged.

The same rule hid ExxonMobil, then worth about $770 billion: since 1 July 2026 it reports as ExxonMobil
Holdings Corporation, a new holding company with a new SEC registration number and one periodic filing,
while its record of decades sits under Exxon Mobil Corporation's. A company that changes number this
way (a holding-company reorganisation, a merger into a new parent) now reads its predecessors' filings
as its own, from `config/successors.json`, where each entry is checked by hand: ExxonMobil Holdings,
Viper Energy and Pinnacle Financial Partners. The fetch also flags any other short-record company that
has filed an 8-K12B, the form a successor issuer files, so the next case appears in the coverage report
with a request to check it and is not lost silently. In a dry run, Exxon ranked 419th of 1,283
operating companies (composite 56.0) and Pinnacle 126th of 136 banks (27.8, its merger year's balance
sheet included); Viper still has too few metrics resolved (58% of the 70% needed) and sits in
*Insufficient data*.

**Research measures, recorded and not scored (from the November 2026 data).** Signals the
literature ties to later returns and the four factors do not contain are now stored beside every
ranked company each month and used in no score: price momentum over twelve and over six months
(adjusted return from twelve, or six, months to one month before the scoring date: 12-1 and 6-1; both
kept so a year of data can say which window predicts better), net payout yield (stock repurchased less stock issued,
trailing twelve months, over market cap) and accruals ((net income - operating cash flow) over average
assets; not meaningful for banks and insurers). They are in each month's history record under
`research` and in `scores_monthly.csv` of the data pack. The point is to let a year of months show
whether adding any of them would improve the ranking. A version that used one would start from the
month it was adopted; months already recorded are never re-scored with it, and the months before these
were first measured simply have no value. Decided 2026-11-17; no weight or factor changed.

Limits, stated: regulatory capital ratios (CET1) are tagged by none of the fifteen largest banks, so
capital is judged on equity over assets within the large banks. Citigroup is not ranked: it filed
its 10-Qs in May and August, but the SEC's structured data for it stops at December 2025, which the
200-day freshness rule rejects. The consumer-lender group has 11 companies, one short of the
twelve a cohort needs, so its percentiles are taken against the whole banks table and marked SEG.

**2026-10 — methodology 2.3: three financial tables, each scored on its own KPIs, and both months
regenerated.** 2.2 ranked a bank against banks but still scored it on nine measures shared with
insurers and brokers, almost none of which said what makes one bank better than another, and the
financials sat in one table whose ranks compared different businesses. Banks and lenders (165),
insurers (69) and brokers and asset managers (55) are now tables of their own, each ranked
separately, with the return and capital measures all three share (return on equity and assets,
earnings yield, book yield, equity over assets, profit growth, earnings variability, revenue
growth) plus the KPIs analysts use for that kind of business:

- *Banks and lenders:* net interest income over assets (a margin proxy), efficiency ratio, growth
  of net interest income, tangible book yield, credit cost over revenue. Debt over equity is not
  used: a bank's debt is its raw material.
- *Insurers:* loss ratio, benefits and expenses over revenue, net investment income over assets,
  premium growth, claim reserves over equity.
- *Brokers and asset managers:* net margin, operating margin, compensation over revenue.

All are computed from the SEC filings every other metric uses and update when a company files. None
is required (`coverage_optional`), so a filer missing a tag is scored on the rest. The standard bank
KPIs the filings do not carry uniformly - loans, non-performing loans, CET1 and other regulatory
ratios, each tagged by a third or fewer of banks - and an asset manager's assets under management, which
are not tagged at all, are not approximated. Inside a table a stock is ranked against its closest
kind (deposit-taking banks apart from card and consumer lenders, property-casualty apart from life
and health insurers, brokers apart from asset managers). Operating margin resolves for 40% of the
brokers and managers, at the applicability line, and is used only where the data supports it; in
this run it fell just below, so that table is read on net margin and compensation.

Two choices were tried and dropped before this record: deposits over assets, which penalised a
universal bank for funding itself with something other than deposits, and a single shared table.

A limit to read honestly: a bank's health is judged here on equity over assets and credit cost,
because the regulatory capital ratios are unavailable, and equity over assets is structurally lower
for a global bank than for a community lender. JPMorgan ranks 125th of 165 banks (41.8), Bank of
America 139th, Wells Fargo 136th, with Health scores of 14, 10 and 24; it is a limit of the data
and the metric, not a verdict, and the comparison stays within banks.

Weights are unchanged; the version moved to 2.3 because the Quality, Growth, Valuation and Health
inputs of three tables changed. Both months regenerated from fresh EDGAR downloads, with their own
scoring dates; the 2.2 records are in git. One company, Safehold, is kept in September on the
retention line although the regenerated August record does not hold it, because September's universe
was built before August was regenerated.

**2026-10 — methodology 2.2: financials ranked against their own kind, JPMorgan's debt read, and
both months regenerated.** A reader asked why JPMorgan scored so low. Auditing the answer found
two defects and one thing that is not a defect.

- *JPMorgan's debt was a fifth of itself.* JPMorgan, US Bancorp and others tag their whole
  long-term debt, current maturities included, as
  `LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities`, and abandoned `LongTermDebt`
  years ago (JPMorgan's last was 2014). Unread, JPMorgan's $460B of long-term debt vanished and
  only its $72B of short-term borrowings counted: debt/equity 0.19 against about 1.4. The tag is
  read now.
- *Banks were ranked against insurers.* The financials table pooled banks, insurers, brokers and
  asset managers in one cohort. A bank holds 6-9% equity against assets because that is what a
  bank is; an insurer 20% or more. The equity and leverage measures therefore ranked every large
  bank in the bottom third for being a bank - Bank of America 216th, Goldman Sachs 233rd of 288 -
  and credited insurers for being insurers. Each business is now ranked against its own kind:
  banks and lenders (164), insurers (69), brokers and capital markets (23), asset managers (32).
  The table stays one table, and the score stays a percentile, so it is as comparable across the
  groups as the operating table's score is across its sectors.
- *Average volume was today's volume.* The liquidity floor measured the 63 sessions ending on
  the day the code ran, not on the scoring date, so a regenerated August was judged on September's
  volume. It is measured at the scoring date now.

Not a defect: JPMorgan still scores low, 46.0 and 179th of 289, and for reasons that are now true.
Valuation is 27 (it trades at about 2.4 times book, a higher multiple than most of its group) and
Health is 9 (it holds 7.5% equity against assets, less than the median of a group that is mostly
community banks). Whether equity over assets should compare a global systemic
bank with a small community lender is a question about the metric, not about this
correction, and is left open.

Weights are unchanged; the version moved to 2.2 because the way percentiles are taken changed.
Effect on September: a median of 17 places in the financials table, 44 names by more than 50;
the average Major Bank 48.1 -> 51.0 and the average insurer 55.4 -> 50.1; JPMorgan 150 -> 179
(the debt now counts), Bank of America 216 -> 199, Wells Fargo 212 -> 183, Morgan Stanley 233 ->
203. The operating table moved a median of one place; General Motors and two other companies are
scored now that failed downloads are retried. Both months regenerated from
fresh EDGAR downloads; the earlier records are in git.

**2026-10 — the 2026-09 record was regenerated once, on 2026-10-03, under two eligibility
corrections.** Writing "who left the ranking and why" for the first month-over-month comparison
traced all 33 exits, and 32 of them were not good reasons.

- *A failed download was read as "no filings".* `http_json` returned `None` after exhausting its
  retries whenever 404s were allowed, so a truncated EDGAR response for Walker & Dunlop was
  recorded as "no XBRL facts on file" and the company dropped out. A request that fails now raises;
  only a real 404 means "no data". The fundamentals and price stages retry failures in up to three
  more passes with growing pauses, and a company that still fails is reported with the real reason.
- *The floors were hard lines.* Thirty companies left the ranking because their market cap was
  $835M-$998M against the $1B floor (CCNE at $998M, PCRX at $997M), and OPKO because its volume was
  $4.96M against $5M. A company scored last month now keeps its place until it falls below 80% of a
  floor; a company not yet ranked must clear the whole floor. Easy to stay, hard to join - so a
  company hovering at a line no longer enters and leaves on a percent or two.

Weights and factor definitions are unchanged, so the version stays 2.1; only who is eligible
changed. Effect: 1,635 scored became 1,667, the 32 companies above returned, none was lost, and
only Global Business Travel left the ranking, because it left the listing feed. The 2026-08 record
is unchanged. Fresh EDGAR download; the first 2026-09 record is in git.

**2026-09 — the 2026-08 record was regenerated once.** Growth in profitability
(dGPOA) subtracted a fiscal-year ratio from a trailing-twelve-month one, so the
near endpoint used a balance sheet up to six months newer than the far endpoint.
Companies growing their asset base were penalised for where their fiscal year
fell rather than for their economics, and 1,108 of 1,354 rows were mis-ranked.
Microsoft, whose fiscal year already aligned with the scoring date, was the only
large name unaffected - which is what identified it as a calendar artifact.

The record was corrected in the same month it was written, before any track
record depended on it. The original is preserved in git history at commit
`fb17365~1`. This is the exception the rule tolerates: a defect in a metric,
caught immediately. It is **not** licence to re-score history when the weights
change - that remains forbidden, because it guarantees a flattering backtest.


**2026-09 — methodology 1.1, and the 2026-08 baseline recomputed under it.** The Growth
factor averaged revenue growth with dGPOA, but dGPOA measures efficiency, not growth: a
company holding its asset base flat while selling a little more scored as a fast grower.
Adobe, growing revenue 10.5% a year, ranked first in Technology and outscored Alphabet
(12.5%) and Microsoft (16.1%) on "Growth". Growth is now revenue growth alone, ROIC-
conditioned as before; dGPOA moved to Quality, where Quality-Minus-Junk places it, and is
no longer inverted by the ROIC hurdle. Weights are unchanged at 25/25/25/25; the version
moved to 1.1 because the factor composition changed.

Effect on the baseline: 1,163 of 1,368 rows re-ranked. In Technology, Adobe 1 -> 7,
Microsoft 46 -> 33, Alphabet 73 -> 66, Apple 61 -> 99 (1.8% revenue growth, previously
lifted by its efficiency gain). Fourteen more stocks became scorable, because dGPOA is no
longer dropped when ROIC is unknown. The August record was regenerated because it is the
baseline every later month is compared against; the 1.0 version is preserved in git.


**2026-09 — methodology 1.2, and the 2026-08 baseline recomputed under it.** Two defects
put G-III Apparel first of 1,191, with revenue shrinking and earnings about to halve:

- *The ROIC hurdle rewarded decline.* Below the hurdle the growth percentile was inverted
  (100 - p), which punished value-destroying expansion but also turned the fastest-shrinking
  companies into the best "growers". G-III, revenue falling 2.9% a year with ROIC at 8.8%
  against a 9% hurdle, scored 88.6 on Growth; 148 companies with shrinking revenue scored 70
  or more. Below the hurdle the score is now min(p, 100 - p): never above 50, faster growth
  still penalised, shrinkage no longer rewarded. Methodology 1.1 had made this worse, because
  with Growth reduced to a single metric nothing diluted the inversion.
- *Proxy statements overwrote audited figures.* Pay-versus-performance tables in DEF 14A
  filings carry XBRL-tagged net income, often at the wrong scale, and the most recently filed
  value wins. For 26 scored companies (Medtronic, FedEx, Arista, G-III) net income arrived
  ~1000x too small, return on assets flattened to zero, and earnings variability read as
  perfectly stable. Figures now come only from 10-K, 10-Q, 20-F and 40-F reports and their
  amendments.

Effect: 1,331 of 1,368 rows re-ranked. G-III 1 -> 159 (Growth 88.6 -> 11.9, earnings
variability 0.005% -> 5.3%). No company with shrinking revenue now scores 70+ on Growth
(was 148), and none shows implausibly perfect earnings stability (was 11). In Technology:
Adobe 7 -> 5, Microsoft 33 -> 26, Alphabet 66 -> 55. The 1.1 record is preserved in git.


**2026-09 — figures from abandoned XBRL tags, and the 2026-08 baseline recomputed.** EDGAR
keeps every tag a company has ever used. Looking a tag up by priority returned its last value
however old, so figures from years ago stood in for current ones: Microsoft's total debt was
$31.8B from a 2015 10-Q (it is $40.3B), Johnson & Johnson's operating income dated from 2015,
GE's from 2012, and Deere's gross profit subtracted 2018 cost of goods from 2026 revenue. 557
of 1,368 scored companies carried at least one such figure, and 82 had a headline
"fundamentals as of" date more than a year old.

- *Freshness rule.* An input older than 300 days before the company's latest balance sheet is
  treated as not reported; a trailing figure built from quarters must reach the latest quarter
  (120 days). The latest balance sheet is the latest date at least five balance-sheet tags
  share, so one abandoned tag cannot anchor it (Cinemark).
- *Fallbacks the stale figures had been hiding.* Rejecting stale figures alone would have
  removed 224 companies, Lilly and Johnson & Johnson among them. Companies with no
  operating-income line now use pre-tax income plus interest expense; more debt tags are read
  (convertible, senior and unsecured notes); a company whose last reported debt was exactly zero
  and that tags none since has zero debt; two cost-of-revenue and capital-expenditure spellings
  were added. Interest on bank deposits is deliberately not added back — it would give JPMorgan
  an "EBIT" that means nothing.
- *Not fixed, stated instead.* Where a company's current figure is not in SEC's standard data
  at all — Ford's debt, Vertex's, most of Cinemark's statements — the metric is missing and the
  company may land in *Insufficient data*. Before, those companies were ranked on figures up to a
  decade old.

Weights and factor definitions are unchanged, so the version stays 1.2. Effect: 1,260 of 1,268
rows present in both versions re-ranked (operating median move 22 places); 100 left the ranking
(Citigroup, American Express, Vertex, Ford) and 108 joined (Merck, Goldman Sachs, IBM, Pfizer,
Shopify, Progressive). Deckers stays first; Microsoft 177 -> 164, TJX 271 -> 160, Deere
832 -> 355, KLA 828 -> 473, Lilly 90 -> 182, Casey's 34 -> 393. No scored row now rests on
fundamentals older than twelve months. The previous record is preserved in git.


**2026-09 — methodology 1.3, and the 2026-08 baseline recomputed under it.** Two defects in
revenue, found because Micron scored 37 on Growth while its revenue more than doubled:

- *Growth lagged by up to a year.* It was the CAGR of three completed fiscal years. On the
  31 August scoring date Micron's latest 10-K covered the year to August 2025, and its base year
  was the previous memory-cycle peak, so it read 6.7% while trailing revenue had grown from $37B
  to $90B. For 79% of companies the last fiscal year ends more than six months before the latest
  balance sheet. Growth is now the annual rate of the trend line through three years of
  trailing-twelve-month revenue, one point per quarter. The fiscal-year CAGR is the fallback when
  there are fewer than nine points, when the revenue base is under $50M, or when the quarters
  disagree with the restated annual report by more than 5% — quarterly comparatives are not
  restated after a spin-off or disposal (GE, AppLovin, Philip Morris among 61 companies).
  Full-year figures tagged in a quarter's context (L3Harris, NiSource) are discarded.
- *Revenue was sometimes a subset.* With both total revenue and revenue from contracts with
  customers tagged, priority picked the subset: Green Plains $0.19B instead of $2.09B (its
  "growth" read +34% while revenue shrank ~17% a year), United Rentals $3.7B instead of $16.4B,
  ADM $25B instead of $82B. The tags nest, so the largest now wins. Trailing revenue changed for
  128 companies.

Weights are unchanged; the version moved to 1.3 because the Growth input changed. Effect: 1,317
of 1,376 rows re-ranked (operating median move 22 places); five companies became scorable.
Micron 256 -> 30 (third in Technology), Teradyne 482 -> 197, Alphabet 307 -> 261, Green Plains
30 -> 482, Microsoft 164 -> 185, GE 357 -> 373 (annual fallback); Deckers stays first. The 1.2
record is preserved in git.


**2026-09 — methodology 1.4: every metric current to the latest quarter, and the 2026-08
baseline recomputed under it.** Micron's change in gross profitability read −3.0 points while
its gross margin rose from 56% to 85% over three quarters, which prompted an audit of every
input behind every metric for figures older than the company's latest report:

- *Fiscal-year metrics lagged by up to a year.* For 80% of companies the last fiscal year ends
  more than six months before the latest balance sheet. The change in gross profitability is
  now the three-year change on the trend line through quarterly GPOA (twelve-month gross
  profit over total assets at the same quarter end); earnings variability uses five
  twelve-month windows ending at the latest quarter. Fiscal years remain the fallback, and
  the quarterly versions are rejected where the quarters disagree with the restated annual
  report or are implausible (a quarter's gross profit above three times its assets).
- *Debt came from the first path in priority order, not the most recent.* 70 companies read
  their debt from the last 10-K although a newer balance sheet reported it (Lilly,
  UnitedHealth, Verizon, Qualcomm). The most recent complete path now wins; a component tag
  (convertible or senior notes alone) cannot replace an older total it falls far below
  (TeraWulf), while a smaller newer *total* is a repayment and stands (CSW Industrials).
  Several companies had near-zero debt on stale figures: Ball, Sunrun, Matador, Teradata.
- *Revenue across a restatement.* Taking the largest nested revenue tag (1.3) could pick a
  pre-restatement figure from an older filing: Crane NXT's 2022 revenue read as
  pre-separation Crane. The largest tag is now taken within the latest filing only.
- *A fiscal-year dGPOA whose cost tag changed meaning* - Asbury's 2022 cost of sales is a $0.9B
  component, its 2025 the full $14.9B - is left missing rather than reported as −154 points.
- *Companies that stopped filing.* A company whose latest report ends more than 200 days before
  the scoring date is no longer scored on it (IDACORP, Hub Group).

What was checked and left alone: trailing figures are current to the latest quarter for
97-99% of companies; the exceptions are items a company reports only annually (interest
expense, some D&A), which are the latest figures that exist.

Weights are unchanged; the version moved to 1.4 because two metric definitions changed.
Effect: 1,302 of 1,379 rows present in both versions re-ranked (operating median move 12
places). Micron 30 -> 20, Qualcomm 365 -> 261, Crane NXT 843 -> 669; Ball 238 -> 728 and
Sunrun 459 -> 1,142 on their actual debt. Deckers stays first. The 1.3 record is preserved in git.


**2026-09 — methodology 1.5: steady improvement is not instability, and the 2026-08 baseline
recomputed under it.** Earnings variability was the standard deviation of five return-on-assets
points around their mean, so a company improving every year scored as erratic as a cyclical:
Palantir, whose ROA rose from −16% to 26%, sat in the 11th percentile. Where the five points
trend upward, only the swings around the trend line now count. Where they trend downward the
plain standard deviation stands - measured around a falling trend, Devon Energy's slide from
23% to 5% read as stable in simulation, which is why the adjustment is one-sided. Cycles stay
volatile either way (Micron, Western Digital).

Weights are unchanged; the version moved to 1.5 because the metric's definition changed.
Effect: small - operating median rank move 7 places, correlation with 1.4 at 0.998. Palantir
134 -> 100, Carpenter Technology 303 -> 164, AppLovin 58 -> 54; Micron 20 -> 21; Deckers stays
first. The 1.4 record is preserved in git.


**2026-09 — the 2026-08 baseline rebuilt from a fresh EDGAR download.** A clean-clone
reproduction from GitHub, fetching every company fresh as the monthly job does, matched the code
exactly but not the data: the local companyfacts copy used for the regenerations above lacked
the June 10-Qs of five companies, filed in late July and so inside the point-in-time window -
Corning, Capital One, American Tower, Expand Energy and Ares Capital. The baseline now uses the
fresh download (Corning 596 -> 466, Expand Energy 255 -> 82; 34 other rows moved more than three
places). Committed regenerations now always fetch fresh (`fetch_fundamentals.py --no-cache`).


**2026-09 — methodology 1.6: Growth sees the latest year, and the 2026-08 baseline recomputed
under it.** The two top-ranked consumer-staples names were Cal-Maine and BellRing, both with
falling shares. Every metric was a level or a multi-year change, so none saw the direction of the
latest year: Cal-Maine's quarterly operating income went from $636M to a loss as egg prices
normalised, and its three-year revenue trend still read +13% after a 32% fall in the latest year.
Across the operating universe the direction of operating income over the year ranked +0.24 with
the year's share-price move; the composite, which could not see it, ranked -0.02.

- *New Growth metric:* the latest year's change in operating income - four times the median of
  the last four quarters' year-on-year change, over average total assets. The median stops one
  impairment or settlement quarter from setting it; the asset scale stops a near-zero base from
  turning a small change into a huge percentage. Not applied to pre-revenue companies, and its
  absence never drops a company below coverage.
- *Revenue growth capped by the latest year:* if trailing revenue fell against the twelve months
  before, growth is at most that fall (127 companies).

Weights are unchanged; the version moved to 1.6 because the Growth factor gained a metric.
Effect: operating median rank move 35 places; 21 of the default view's names changed. Cal-Maine
20 -> 365, InterDigital 17 -> 325, BellRing 30 -> 170; AppLovin 54 -> 38, Micron 21 -> 18;
Deckers stays first. The price correlation is same-period evidence, not a forecast, and the score
still does not use price. The 1.5 record is preserved in git.


**2026-09 — methodology 1.7: the falling year is averaged, not a ceiling, and the 2026-08 baseline
recomputed under it.** The 1.6 cap replaced the three-year trend outright, which made a rounding
error decisive: Tidewater grew 17% a year for three years, gave back 1.0% over the latest twelve
months, and lost 178 places for it. Of the 127 scored companies the rule reached, 62 had fallen by
less than 5% and only 25 by more than 15%; the median gap between trend and latest year was 6
points.

- *The rule now:* where trailing revenue fell against the twelve months before, revenue growth is
  the average of the three-year trend and that fall (166 companies, 127 of them scored).
- *Why the average:* it keeps both horizons. A collapse still scores near the bottom - Cal-Maine,
  down 31.7% against a +13.1% trend, averages to -9.3% and stays in the bottom third - while a
  company that grew for three years and stumbled once is no longer scored as a shrinking business.
  Under 1.6 the latest year set both Growth metrics for every decliner, so the long view vanished
  exactly where it mattered. The discontinuity at zero is halved, not removed.
- *Considered and rejected:* applying the cap only to falls beyond 5%. It moves the cliff rather
  than removing it, gives no relief in the 5-15% band (InterDigital would stay at 324), and churns
  four names in the default view instead of one.

Weights are unchanged; the version moved to 1.7 because a Growth metric changed. Effect: 1,380
scored as before, operating median rank move 2 places, 12 names moved more than 50, and the default
view changed by one - National Beverage in, Sonos out. Tidewater 643 -> 465, InterDigital 325 ->
160, Green Brick 480 -> 323; Cal-Maine 365 -> 363, BellRing 170 -> 171, Deckers stays first. Fresh
EDGAR download (`fetch_fundamentals.py --no-cache`); the 1.6 record is preserved in git.


**2026-09 — methodology 1.9: one-off items are normalised out of EBIT, and the 2026-08 baseline
recomputed under it.** A reader asked why Duolingo's Growth read 85 against a collapsing
earnings-per-share chart. It was right - the chart's spike was a one-off tax benefit and Growth
reads revenue and operating income, not EPS - but the scan that question prompted found a real
defect next door. One quarter can decide a company's whole ranking: Molson Coors wrote down $3.6B
of goodwill and its trailing operating profit read -$2.5B, Centene -$5.6B after a $7.3B
impairment, Kroger's $2.7B of restructuring left it at $2.0B instead of $4.7B, while CareDx, whose
entire year's operating profit *was* the $113M gain on selling a business, ranked 52nd.

- *Both directions, always together:* where a company tags a disposal gain, an impairment or a
  restructuring charge itself, it is taken back out of EBIT - and a gain is never removed without
  the charges in the same year. A first pass stripped gains only; that punished the 122 companies
  carrying a material tagged charge to fix the 17 carrying a material gain, and would have reported
  General Mills at a loss it never had ($886M reported, a $1,054M gain and a $2,971M write-down
  inside it, $2,802M normalised).
- *Three conditions:* inside the trailing year; visible in the operating line itself (a quarter
  that moved against the same quarter a year earlier by at least half the item, so a gain booked
  below the line is not deducted twice and a footnote disclosure is not counted at all); and a net
  adjustment worth at least a quarter of trailing EBIT.
- *Nothing untagged is estimated.* A company that buries a one-off in an ordinary line is read as
  it reports. Within a tag family the largest amount is taken, not the sum, because the tags nest.

Weights are unchanged; the version moved to 1.9 because EBIT changed. Effect: 127 companies
normalised, 111 of them scored - 84 rose, 26 fell. Centene 781 -> 180, Kroger 549 -> 245, Molson
Coors 1004 -> 599, Owens Corning 1081 -> 727, Omnicom 1097 -> 747; CareDx 52 -> 782, Solventum 703
-> 1008. The operating table moved a median of 5 places, the default view by one name (CareDx out,
Krystal Biotech in), and the top ten is unchanged. Earnings variability still uses reported net
income, where removing an item would need its tax effect too. Fresh EDGAR download; the 1.8 record
is in git.


**2026-09 — methodology 1.10: earnings variability is measured on the same normalised basis, and
the 2026-08 baseline recomputed under it.** 1.9 left the asymmetry half-closed: a write-down no
longer wrecked a company's EBIT, but it still counted as *instability*. Molson Coors' single $3.6B
impairment quarter made a steady brewer read as erratic as a memory-chip cycle (variability 0.058),
and Centene's $7.3B charge did the same. A tagged one-off is now removed from the quarter - or the
fiscal year, for the companies whose quarterly history has a gap - in which it was booked, at the
company's own effective tax rate, because earnings are measured after tax.

- *The first cut was far too broad.* Scanning the whole filing history and removing every material
  tagged item normalised 1,034 companies, some in 25 separate quarters - a filer that restructures
  every quarter is not having events. Three conditions now apply beyond 1.9's evidence rule: only
  the twenty-one quarters the metric actually reads; the item must be worth at least as much as the
  company's typical period earnings, not merely a quarter of that period's; and a company booking
  qualifying items in more than a third of the periods has none of them removed.
- *The result:* 301 companies normalised, 197 of them in a single period and one in five.

Weights are unchanged; the version moved to 1.10 because a metric changed. Effect: Molson Coors
0.058 -> 0.022, Centene 0.041 -> 0.013, Kroger 0.012 -> 0.005, Adeia 0.130 -> 0.018 (rank 361 ->
170), Pediatrix 369 -> 259, RingCentral 378 -> 289; Microsoft, Micron and Duolingo untouched. The
operating table moved a median of 3 places and the default view by two names (Adeia and CarGurus
in, Arista and LegalZoom out). Fresh EDGAR download; the 1.9 record is in git.


**2026-09 — methodology 1.8: debt-free is not the same as unreported, and the 2026-08 baseline
recomputed under it.** A reader asked why Damora Therapeutics was missing. It was in the
Insufficient-data list on 2 of 3 metrics, because enterprise value needs total debt and the company
has never borrowed: 210 tags filed, not one of them a borrowing. The same gap removed 141
companies, and for operating companies it cascaded - ROIC needs debt, enterprise value needs debt,
and Growth is ROIC-conditioned - so Intuitive Surgical, Reddit, Duolingo, Garmin and Veeva resolved
4 of 11 metrics and were not ranked at all.

- *Debt read as zero where nothing was ever filed:* the whole filing history must hold no borrowing,
  not merely nothing current. An undrawn revolver's commitment fee or a preferred-share conversion
  does not qualify; a company that once borrowed and stopped tagging it stays unresolved (65
  companies).
- *Convertible and senior notes mapped:* software filers tag their converts under
  `ConvertibleLongTermNotesPayable` alone - Datadog $986M at June 2026, DoorDash $2.7B - and
  insurers under `SeniorLongTermNotes`. These had been on the discovery report every month since
  1.4, unmapped (24 companies).
- *Slice tags deliberately left unmapped:* a first pass read them too, and the result was false
  comfort - CubeSmart resolved to $98M of notes and loans payable against some $3B of real debt,
  Ameriprise to zero because its revolver was last reported at zero while its senior notes sit in a
  tag no list reaches. Those tags now also block the debt-free rule, so the companies stay out of
  the ranking and stay on the discovery report. Exclusion is honest; a wrong number is not.

Weights are unchanged; the version moved to 1.8 because debt resolution changed. Effect: 1,469
scored, up from 1,380, and Insufficient data down from 469 to 380 - 61 operating, 4 financials and
24 pre-revenue companies entered. Reddit enters at 5, Aurinia 11, Garmin 20, Duolingo 24, Instacart
30, Intuitive Surgical 88; Datadog and DoorDash rank near the bottom on their real debt and price.
Deckers stays first; incumbent operating names moved a median of 31 places, most of it the
arithmetic of 61 new companies joining the table. Fresh EDGAR download; the 1.7 record is in git.

**2026-09 — methodology 2.0: four segments, each scored on what its companies report, and the
2026-08 baseline recomputed under it.** Every segment was scored on the operating-company metrics,
which do not exist for a bank. Across the 386 financial-segment companies ROIC resolved for 50%,
EBIT/EV for 51% and Altman Z for 13%, so 204 of them were never scored - JPMorgan, Bank of America,
Wells Fargo and Goldman Sachs among them - while book value, assets, earnings and market cap
resolve for 97-100% of the same list.

- *Banks, insurers and asset managers* are now scored on return on equity and on assets, the
  earnings yield and book yield (the inverses of P/E and P/B, expressed as yields so a loss ranks
  at the bottom instead of dropping out), equity/assets, and the three-year change in profit over
  assets. Enterprise value is gone from this table: a bank's debt is its raw material, not leverage.
- *REITs have their own table,* scored on funds from operations - net income plus depreciation and
  amortisation, with one-off items removed on the 1.9 rule. Depreciation on buildings that hold
  their value is not an economic cost, and charging it marks the whole asset class down: on an
  earnings basis Realty Income fell 53 -> 155 and American Tower 111 -> 293, while Crown Castle,
  SBA and Iron Mountain dropped out entirely on negative book equity. Leverage is read as
  debt/assets and net debt/FFO for the same reason.
- *One-off normalisation now reaches net income too,* after tax and on the same evidence rule: 179
  companies were adjusted.
- *Growth stays conditioned* on a return above the 9% hurdle - return on equity for financials,
  FFO over assets for REITs.

Weights are unchanged; the version moved to 2.0 because two segments changed entirely. Effect:
1,654 scored, up from 1,469, and Insufficient data down from 380 to 195. The operating table did
not move by a single place. JPMorgan enters at 144 of 289, Bank of America 231, Wells Fargo 212,
Goldman Sachs 234; Realty Income ranks 9 of 78 REITs, Simon Property 19, Prologis 47, American
Tower 69, Crown Castle 78. Hamilton Insurance leads the financial table, Innovative Industrial
Properties the REIT table. Fresh EDGAR download; the 1.10 record is in git.

**2026-09 — a company with no sector no longer has a decile (no score changed).** The default view
shows the top tenth of each sector. Bel Fuse and Greif carry no sector in the screener feed, so the
two of them formed an "(unclassified) sector" between them and the better of the pair was the top
decile of itself - which put a stock ranked 721st of 1,246 in the default view. A company with no
peer group now gets no decile: it keeps its rank and its score and appears under *All operating*,
but not in the per-sector cut, which drops that view from 130 names to 129. Composites, ranks and
factor scores are untouched; only the decile flag on those two rows changed.

**2026-09 — methodology 2.1: three corrections to how growth is scored, and the 2026-08 baseline
recomputed under them.** A reader asked why SolarEdge scored 2.5 on Growth while its revenue had
grown 41.6% over the latest year and its quarterly operating loss had shrunk from $1,111M to $16M.
The arithmetic was doing exactly what it was told, and what it was told was wrong in three ways.

- *The average was one-sided.* Since 1.7 the three-year trend is averaged with the latest year when
  the latest year fell. When it rose, the trend stood alone - so the metric was sensitive to a
  recent collapse and blind to a recent recovery. It now averages in both directions.
- *The hurdle mirrored instead of capping.* Below the 9% return hurdle a growth percentile became
  `min(p, 100 - p)`: the same measurement with its sign flipped, so a company ranked 98th of 100 on
  growth scored 2 for it, and the score jumped 96 points across a hurdle a tenth of a point can
  cross. It is now `min(p, 50)` - never above the midpoint, never inverted, and shrinking still
  earns nothing.
- *The profit metric should never have been conditioned.* The hurdle is a statement about
  expansion - revenue bought with capital that earns less than it costs. The change in operating
  income measures whether profitability is improving, which is a different thing, and inverting it
  meant the faster a company shrank its losses the worse it scored. Fortrea improved by 27.9 points
  of assets, among the largest improvements in the market, and was given 2.4 out of 100 for it -
  while the loss itself was already counted in ROIC, gross profitability and both earnings
  multiples. It is no longer conditioned.

Weights are unchanged; the version moved to 2.1 because the Growth factor changed. Effect: the
operating table moved a median of 36 places, 435 names by more than 50, and the default view by one
(Inspire Medical in, Krystal Biotech out). Fortrea 1,104 -> 941 and SolarEdge 1,229 -> 1,176, both
still ranked low on their trailing losses, which is the point. Cal-Maine and G-III keep the Growth
scores the 1.6 and 1.2 corrections gave them (2.0 and 4.5), and the top ten is unchanged. Fresh
EDGAR download; the 2.0 record is in git.

---

## Configuration

`config/weights.json` — the official factor weights, versioned. Changing them **must** bump
`version`; historical records keep the weights that produced them.

`config/settings.json` — floors and thresholds: market-cap floor, liquidity floor, coverage
threshold, minimum sector cohort, winsorization percentiles, the ROIC hurdle, the maximum age of
an input (`max_input_age_days`), the drift thresholds, and the weight sweep used for the
stability indicator.

### Monthly data-drift check

Companies move figures between XBRL tags. Measured over 2022–2026, about 1.6% of inputs a year
switch tag and are absorbed by the fallback chains, and about 0.6% — roughly three inputs a month
across the scored universe — move to a tag no chain reads. The freshness rule turns those into
gaps, never into wrong numbers, but gaps accumulate if nobody looks.

`compute_scores.py` writes `data/drift_report.json`: companies that left the ranking, metrics
lost since last month (economic losses such as negative EBITDA are listed separately), tags
companies recently stopped using, and for each the tags the company reports today that no list
reads. In the monthly workflow `check_drift.py` then:

- **warn** — anything to review: opens a GitHub issue with the tables, and publishes.
- **block** — the scored universe fell by 5% or more (usually a taxonomy change): opens the
  issue and stops before committing, so nothing is published until the lists are fixed.

Fixing a warning is normally one line in a tag list in `scripts/rankfield/metrics.py`, plus a
test.

---

## Known limitations, stated rather than hidden

- **Large banks are unranked.** JPMorgan, Bank of America, Wells Fargo and Morgan Stanley
  resolve 2 of the 8 metrics applicable to the financials segment and land in *Insufficient
  data*. The four
  factors genuinely do not describe a bank; ranking one on three metrics would produce a
  number that looks like a judgement without being one. Sector-specific factor models are the
  fix, and they are a later enhancement, not a v1 claim.
- **Some current figures are not in SEC's standard data.** Ford reports its debt split between
  Ford and Ford Credit in a form the companyfacts API does not carry; Cinemark stopped tagging
  its consolidated statements in standard form. Those metrics are missing, and such companies
  can land in *Insufficient data*. Reading full filing documents would close the gap; it is not
  done.
- **Hedged producers' revenue includes derivative gains and losses.** Natural-gas producers
  such as CNX report hedging results inside revenue, so revenue swings with gas prices and
  hedge marks (CNX: $1.3B, $3.4B, $1.3B, $2.2B in 2022–2025). Any growth measure on that line —
  CAGR or trend — is dominated by the hedge book, not by the business.
- **Successor registrants lose their history.** ExxonMobil's ticker now maps to a newly created
  holding-company CIK with a single filing on record, so it fails the eight-filings test and is
  excluded with that reason named. Following predecessor CIKs is not automated.
- **Utilities have no GPOA.** Most do not tag a cost-of-revenue line at all, so gross profits
  over assets is null for them and Quality rests on ROIC and earnings variability.
- **Earnings estimate revisions are out of reach.** The most commercially validated signal in
  this field needs analyst estimates, which no free source provides. The methodology page says
  so plainly rather than implying parity with Zacks or Seeking Alpha Quant.
- **Price data cannot be redistributed.** See `SOURCES.md`. Fine for personal research; swap
  the provider before charging anyone.

---

## Deferred to v2 (deliberately, not forgotten)

Per-stock price charts with time slicers and 3-stock comparison, and the full portfolio with
shares, cost basis and valuation. Both are purely additive — they introduce no new fields into
the score payload — so deferring them costs nothing later.

What is **not** deferred, because it cannot be reconstructed afterwards: score history from run
1, `weights_version` on every record, the watchlist as a timestamped event log, the coverage
report, and both payload tiers.

---

Information only, not investment advice. Rankfield is not a registered investment adviser.
