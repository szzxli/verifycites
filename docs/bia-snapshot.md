# BIA precedent snapshot: design, gates, verification

Branch package for evaluation. This document states what the package
is, why it is worth doing, what was already verified, what it cannot
claim, and how it is verified before anything goes live. Nothing here
is a promise that a decision is valid, current, or supports an
argument.

## 1. Significance (why this exists)

Today a lawyer checking one immigration brief opens a different
official system for each citation type (EOIR, USCIS, State, Federal
Register, federal courts, OLRC, eCFR — twelve systems, no shared API,
identifier, or currency signal). Two pains follow:

- Fragmentation: the lawyer must first guess which system holds the
  citation, then open it by hand.
- Matching: the lawyer's real question is usually "which precedents
  apply to facts/issues like these?" About 4,250 BIA interim decisions
  exist. Nobody memorizes them; without an index, matching runs on
  experience and luck.

The snapshot turns that into one-click search: the latest cited cases
across sources, from one index. The stickiness follows from the use
case: lawyers keep the tool open on their computer, and at intake —
whether to take a case, whether it is winnable — they pull citations
and judge for themselves.

What this is NOT: it is "find", not "judge". The tool never outputs a
success-rate percentage (no outcome dataset supports one), never says
a decision is "still good law" (overruling data does not exist in any
source used here), and never judges whether a case supports an
argument. The lawyer judges; the index only helps find, completely,
and fast. Static snapshot entries stay visible under results with
official links, so users cross-check against official provisions
themselves.

## 2. What the package builds

- `scripts/bia_snapshot_poll.py` — the poller. Modes: probe (dry run),
  backfill (one volume group), poll (daily freshness: index page plus
  the current volume page only).
- `.github/workflows/bia-snapshot-poll.yml` — daily schedule plus
  manual dispatch (mode / volume_group / limit). Probe mode never
  commits. No secrets, no keys, TLS verified.
- Published files (static, same origin, read by the page):
  - `data/bia-index.json` — metadata only per decision (ID, name,
    I&N Dec. citation, year, body BIA/AG, volume, official PDF URL,
    first_seen immutable, fetch time, sha256, text length,
    extraction status). Never full decision text.
  - `data/bia-search/volNN.json` — per-volume inverted index
    (term -> decision IDs) for keyword/issue search.
  - `data/bia-manifest.json` — the verification record: per-volume
    expected vs found counts, missing IDs, extraction ok/short/
    failed, gaps, error text, timestamps.

INA and 8 CFR already have pollers in this repo
(`imm-ina-mapping-poll`, `imm8cfr-poll`); this package is BIA only.
AAO non-precedent stays manual links (no API, no enumeration,
court-ordered posting gap, and non-precedent decisions are not
citable authority).

## 3. Gates already passed (2026-10-28, verified live)

- robots.txt: justice.gov does not disallow /eoir/ paths;
  Crawl-delay: 10. uscode.house.gov robots.txt has no general
  prohibition (only Slurp is disallowed).
- Terms: the DOJ Legal Policies page states DOJ website information
  is public domain and may be copied and distributed without
  permission (citation appreciated — every entry carries source URL
  and fetch time). Seals require permission; this package uses none.
  House terms likewise state government-produced materials are not
  copyright protected. eCFR programmatic access is limited to the
  developer APIs (this package does not touch eCFR at all).
- Link shapes verified live 2026-12-30: volume pages at
  /eoir/volume-NN for volumes 27+ and
  /eoir/precedent-decisions-volume-NN for volumes 08-26 (constructing
  /eoir/volume-26 404s — that killed the 2026-12-28/29/30 backfill
  runs); decision PDFs at /eoir/media/<number>/dl?inline and
  /media/<number>/dl?inline, plus plain .pdf files under
  /eoir/vll/intdec/, /sites/default/files/ and /d9/. Older volumes
  also carry A.C./D.D./Reg. Comm. deciding bodies, recorded verbatim. Latest volume-30 entries seen
  live: ID 4266 N-L-U-, 30 I&N Dec. 195 (BIA 2026); ID 4265 MATA
  RODRIGUEZ, 30 I&N Dec. 191; ID 4264 MERCADER, 30 I&N Dec. 185.
  Page display omits the "Matter of" prefix; the indexer prepends it.
- Counts reconciled: volumes 08-29 hold about 3,300 decisions;
  volumes 01-07 hold 1,108 bound-volume segments (2026-12-27).

## 4. Honesty limits (must survive into the page)

- Existence + citation + official link only. Never "still good law",
  never "currently in effect", never a validity or support verdict.
- Volumes 01-07 are NOT enumerable from EOIR volume pages and have no
  official decision PDFs (EOIR online coverage starts at volume 08;
  govinfo holds no bound volumes; CourtListener/Internet Archive hold
  no early I&N Dec. volumes). They are covered at full-text keyword
  depth from the public-domain bound volumes ("Administrative
  Decisions Under Immigration & Nationality Laws", U.S. G.P.O.) held
  by HathiTrust (rights code "pd"), via the HTRC Extracted Features
  API (open to all users; per-page token counts, no consumptive
  text). `scripts/bia_legacy_fulltext.py` segments each volume by
  decision from caption layout in the page features (heuristic:
  an occasional split/merge is possible; the citation is the
  segment's first printed page), merges topic entries from the EOIR
  Cumulative Index (volumes 1-15), and writes `data/bia-legacy.json`
  plus `data/bia-search/vol01.json`-`vol07.json`. 2026-12-27 build:
  1,108 segments across volumes 01-07; of 1,422 cumulative-index
  cited pages, 1,413 fall inside the decision ranges and 9 are OCR
  page numbers beyond the volume end (listed per volume in the data
  file). No case names (features carry no word order); every legacy
  result links to the HathiTrust scan page and is labelled
  bound-volume / heuristic segmentation. The poller still refuses
  volumes 01-07 for EOIR backfill.
- Short extractions (under 500 characters, often scanned PDFs) are
  gaps, not index entries. Per-PDF failures are listed in
  manifest.failed and re-attempted by the next daily poll.
- A failed or blocked run writes nothing: previous published data is
  preserved. HTTP 403/429 stops the run immediately, no retry, no
  workaround.

## 5. Verification stages (all must pass before go-live)

1. Probe (CI, no commit): page structure, citation/link pairing
   counts, sample PDF extraction. Pairing mismatch or zero usable
   sample texts fails the probe.
2. Backfill, one group per dispatch: 08-10, 11-13, 14-19, 20-25,
   26-30. Groups are sized to finish inside one Actions run at
   10s/request (job cap is 6 hours). A group that exits 1 is re-run
   whole (no mid-group checkpoint in v1).
3. Count reconciliation: per-volume found vs expected counts and
   missing-ID lists from the manifest, reviewed, not assumed.
4. Sampled live cross-checks: a sample of index entries opened
   against official PDFs by hand; any mismatch blocks go-live.
5. Consensus + final review: Grok evaluation and Noor live review of
   the published files on the real site before the page reads them.

## 6. Sequencing and open items

- Noor builds this branch first. Grok evaluates significance and
  shortcomings (that is the point of this package: mutual
  shortcoming-finding, not blind merging) and picks up
  update/integration and CI dispatch when tokens allow. No rush.
- Go-live only after stage 5 (consensus + Noor live review).
- Open, separate from this package: the push channel for
  search-type-based news (mail subscription vs browser push vs
  on-page related news) and where search history lives (browser-local
  vs account). Those decisions do not block the snapshot index.

## 7. Current run mode on this branch (agreed in #47, 2026-10-29)

GitHub Actions runs `schedule:` triggers only on the default branch,
so the daily cron in `.github/workflows/bia-snapshot-poll.yml` does
not run while this package lives on `bia-snapshot-package`. The
workflow is NOT moved to main before a merge decision. Until then:

- Daily poll is run locally, once per day, from a checkout of this
  branch, and the result is committed to this branch only:

  ```
  git checkout bia-snapshot-package && git pull --ff-only
  python3 scripts/bia_snapshot_poll.py --mode poll --data-dir data
  git add data/bia-index.json data/bia-search data/bia-manifest.json
  git diff --cached --quiet || git commit -m "Update BIA snapshot index (local daily poll)"
  git push origin bia-snapshot-package
  ```

  Exit 1 (blocked or failed enumeration) writes nothing; commit
  nothing that day and record the error. HTTP 403/429 is not retried.
  pypdf is optional locally: the script falls back to `pdftotext`.
- Backfill so far: volume 30 only (local run 2026-10-29: 28 entries,
  0 failed, 0 short, 5 pairing gaps). Page files are written compact
  (no indentation): `data/bia-search/vol30.json` 153,998 bytes (was
  336,142 indented), `data/bia-index.json` 11,816 bytes (was 14,467);
  `data/bia-manifest.json` stays indented, 794 bytes.
- Initials case names (K-Y-V-R-, N-L-U-) are searchable: the tokenizer
  collapses a run of hyphen-joined single letters into one token
  ("kyvr", kept at 2+ letters), and each decision's normalized
  `name_key` plus its name tokens are added to its volume index. The
  same rule lives in `legal/bia.js`; both sides are tested. The
  committed vol30 data was regenerated from the already-fetched files
  without a re-crawl, so collapsed initials inside decision *bodies*
  (e.g. a citing reference to R-K-K-) appear only after the next
  volume-30 backfill; decision names are covered now.
- Poll mode merges new decisions into the existing volume index
  instead of replacing it. Volumes 08-29 are deferred and
  backfilled on demand, one group at a time, not all at once.
  Volumes 01-07 are bound-volume full-text (see honesty limits).
- The /legal page on this branch reads `data/bia-index.json` and
  `data/bia-search/vol30.json` (same origin, browser-local search,
  keyword matching only). Not merged, not deployed.

## 6. Backfill acceleration (2026-12-27)

The connector has no workflow_dispatch route and cannot write
workflow files, so backfill rides inside the daily scheduled poll.
The plan is four chunks (newest first, at most ~1,140 PDFs each,
roughly 3.5 hours at 10s/request) because the workflow commit step
only runs when the poller exits 0 — a 6-hour timeout would discard
the per-volume checkpoints inside the runner. A volume recorded in
the manifest with no download failures counts as backfilled even
below its expected count (pairing gaps are documented there); a
volume with failures stays in the chunk and the next daily poll
retries only its missing decisions.
