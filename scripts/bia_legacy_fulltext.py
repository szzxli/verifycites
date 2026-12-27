#!/usr/bin/env python3
"""Fill volumes 01-07 to full-text keyword depth from HathiTrust.

EOIR publishes decision PDFs only from volume 08; volumes 01-07 exist
as bound volumes ("Administrative Decisions Under Immigration &
Nationality Laws", U.S. G.P.O.) held by HathiTrust as public-domain
full-view items (rights code "pd": U.S. government publication).
The HathiTrust Research Center Extracted Features API is open to all
users and returns per-page token counts for each volume; this script
turns those into the same inverted-index shape the 08-30 snapshot
uses, segmented by decision.

Segmentation is heuristic and disclosed as such on the page: a
decision start page is a page with a caption layout (<=41 lines)
carrying "Decided", or a caption-like page right after a short
end-of-decision page. Bag-of-words features carry no word order, so
an occasional split or merge is possible; the citation shown is the
segment's first printed page and must be verified in the scan.

Printed-page offsets (scan seq - printed page) and decision-region
ends were verified 2026-12-27 against running heads and the
appendix/statutes/index transitions; the script re-derives the
offset by mode fit and refuses to write if it drifts.
"""
import argparse
import collections
import json
import os
import re
import sys
import time
import urllib.request

EF_API = "https://data.htrc.illinois.edu/ef-api/volumes/%s"
USER_AGENT = "verifycites-bia-legacy-fulltext/1.0 (+https://verifycites.com/)"

# volume -> (HathiTrust item id used, years, verified offset,
#            verified last decision printed page)
VOLUMES = {
    1: ("mdp.39015025344816", "1940-1943", 44, 692),
    2: ("mdp.39015047779494", "1944-1947", 20, 917),
    3: ("mdp.39015047779643", "1947-1950", 24, 893),
    4: ("osu.32437000510517", "1950-1953", 22, 769),
    5: ("mdp.39015047779809", "1952-1954", 24, 773),
    6: ("mdp.39015047779957", "1953-1956", 26, 839),
    7: ("osu.32437000510483", "1955-1958", 26, 735),
}

STOPWORDS = {
    "the", "and", "of", "to", "in", "a", "an", "is", "are", "was", "were",
    "be", "been", "being", "for", "with", "on", "at", "by", "from", "that",
    "this", "it", "as", "or", "not", "no", "has", "have", "had", "will",
    "would", "can", "could", "should", "may", "might", "must", "shall",
    "upon", "which", "who", "whom", "whose", "when", "where", "under",
    "over", "after", "before", "between", "through", "during", "also",
    "than", "then", "them", "they", "their", "his", "her", "its", "our",
    "your", "all", "any", "each", "per", "via", "into", "out",
}
# Keep identical to INITIALS_RE in scripts/bia_snapshot_poll.py and
# BIA_INITIALS_RE in legal/bia.js.
INITIALS_RE = re.compile(r"(^|[^A-Za-z0-9])((?:[A-Za-z]-)+[A-Za-z]?)(?=[^A-Za-z0-9]|$)")
TOKEN_RE = re.compile(r"[a-z0-9]+")


def tokenize(text):
    """Same tokenizer as bia_snapshot_poll.tokenize()."""
    out = set()
    for m in INITIALS_RE.finditer(text or ""):
        key = m.group(2).replace("-", "").lower()
        if len(key) >= 2:
            out.add(key)
    collapsed = INITIALS_RE.sub(
        lambda m: m.group(1) + m.group(2).replace("-", ""), text or "")
    for tok in TOKEN_RE.findall(collapsed.lower()):
        if len(tok) >= 3 and tok not in STOPWORDS:
            out.add(tok)
    return out


def page_tokens(page, section):
    return ((page.get(section) or {}).get("tokenPosCount") or {})


def fit_offset(pages):
    """Mode of (seq - printed page) over numeric tokens on each page."""
    offsets = collections.Counter()
    for page in pages:
        seq = int(page["seq"])
        nums = set()
        for section in ("header", "footer", "body"):
            for tok in page_tokens(page, section):
                if tok.isdigit() and 1 <= int(tok) <= 1200:
                    nums.add(int(tok))
        for n in nums:
            if 0 <= seq - n <= 200:
                offsets[seq - n] += 1
    return offsets.most_common(1)[0][0]


def decision_starts(by_printed, end):
    starts = []
    for printed in range(1, end + 1):
        page = by_printed.get(printed)
        if page is None:
            continue
        body_lower = {t.lower() for t in page_tokens(page, "body")}
        lines = page.get("lineCount") or 99
        prev = by_printed.get(printed - 1)
        prev_short = prev is not None and (prev.get("tokenCount") or 0) < 280
        if (printed == 1
                or (lines <= 41 and "decided" in body_lower)
                or (prev_short and lines <= 42
                    and ("decided" in body_lower or "matter" in body_lower))):
            starts.append(printed)
    return starts


def fetch_ef(htid, cache_dir):
    if cache_dir:
        path = os.path.join(cache_dir, htid + ".json")
        if os.path.exists(path):
            with open(path, encoding="utf-8") as fh:
                return json.load(fh)
    req = urllib.request.Request(
        EF_API % htid,
        headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=120) as resp:
        payload = json.load(resp)
    if payload.get("code") != 200:
        raise RuntimeError("EF API %s for %s" % (payload.get("code"), htid))
    if cache_dir:
        os.makedirs(cache_dir, exist_ok=True)
        with open(os.path.join(cache_dir, htid + ".json"), "w",
                  encoding="utf-8") as fh:
            json.dump(payload, fh)
    return payload


def build_volume(vol, payload, legacy_by_page):
    htid, years, want_offset, end = VOLUMES[vol]
    pages = payload["data"]["features"]["pages"]
    offset = fit_offset(pages)
    if offset != want_offset:
        raise RuntimeError(
            "volume %02d offset drift: fitted %d, verified %d; refusing"
            % (vol, offset, want_offset))
    by_printed = {int(p["seq"]) - offset: p for p in pages}
    starts = decision_starts(by_printed, end)
    entries = []
    terms = {}
    for i, start in enumerate(starts):
        seg_end = (starts[i + 1] - 1) if i + 1 < len(starts) else end
        entry_id = vol * 100000 + start
        topics = []
        for printed in range(start, seg_end + 1):
            for topic in legacy_by_page.get((vol, printed), []):
                if topic not in topics and len(topics) < 6:
                    topics.append(topic)
        entries.append({
            "id": entry_id,
            "volume": "%02d" % vol,
            "citation": "%d I&N Dec. %d" % (vol, start),
            "page_range": [start, seg_end],
            "depth": "full-text",
            "topics": topics,
            "pdf_url": ("https://babel.hathitrust.org/cgi/pt?id=%s&seq=%d"
                        % (htid, start + offset)),
        })
        seg_terms = set()
        for printed in range(start, seg_end + 1):
            page = by_printed.get(printed)
            if page is None:
                continue
            words = []
            for section in ("header", "body", "footer"):
                words.extend(page_tokens(page, section).keys())
            seg_terms |= tokenize(" ".join(words))
        for topic in topics:
            seg_terms |= tokenize(topic)
        for term in seg_terms:
            terms.setdefault(term, []).append(entry_id)
    for term in terms:
        terms[term] = sorted(set(terms[term]))
    cited = sorted(p for (v, p) in legacy_by_page if v == vol)
    stats = {
        "volume": "%02d" % vol,
        "htid": htid,
        "years": years,
        "decision_pages": [1, end],
        "segments": len(entries),
        "legacy_cited_pages": len(cited),
        "legacy_cited_in_range": sum(1 for p in cited if 1 <= p <= end),
        "legacy_cited_out_of_range": [p for p in cited if not 1 <= p <= end],
        "segment_starts_cited": sum(1 for s in starts if s in cited),
    }
    return entries, terms, stats


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", default="data")
    parser.add_argument("--cache-dir", default="",
                        help="Reuse/save raw EF API responses here")
    args = parser.parse_args()

    legacy_path = os.path.join(args.data_dir, "bia-legacy.json")
    with open(legacy_path, encoding="utf-8") as fh:
        old = json.load(fh)
    legacy_by_page = {}
    for e in old.get("entries", []):
        # Every cited page counts for reconciliation, topics or not.
        legacy_by_page[(int(e["volume"]),
                        int(e["id"].split("-")[-1]))] = e.get("topics") or []

    all_entries = []
    all_stats = []
    search_dir = os.path.join(args.data_dir, "bia-search")
    os.makedirs(search_dir, exist_ok=True)
    for vol in sorted(VOLUMES):
        payload = fetch_ef(VOLUMES[vol][0], args.cache_dir)
        entries, terms, stats = build_volume(vol, payload, legacy_by_page)
        all_entries.extend(entries)
        all_stats.append(stats)
        with open(os.path.join(search_dir, "vol%02d.json" % vol), "w",
                  encoding="utf-8") as fh:
            json.dump({"volume": "%02d" % vol, "depth": "full-text",
                       "terms": terms}, fh, ensure_ascii=False,
                       separators=(",", ":"))
            fh.write("\n")
        print("volume %02d: segments=%d cited=%d in_range=%d "
              "starts_cited=%d terms=%d"
              % (vol, stats["segments"], stats["legacy_cited_pages"],
                 stats["legacy_cited_in_range"],
                 stats["segment_starts_cited"], len(terms)))
        time.sleep(1)

    payload = {
        "status": "full-text",
        "source": ("HathiTrust public-domain bound volumes 01-07 via the "
                   "HTRC Extracted Features API (per-page token counts), "
                   "segmented by decision; topics merged from the EOIR "
                   "cumulative index (volumes 1-15)"),
        "method": ("Decision start pages detected from caption layout "
                   "(line count + Decided) in EF page features; "
                   "segmentation is heuristic and the citation is the "
                   "segment's first printed page. Verify in the scan."),
        "volumes": all_stats,
        "entries": all_entries,
    }
    with open(legacy_path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write("\n")
    print("wrote %s (%d entries) and vol01-07 search files"
          % (legacy_path, len(all_entries)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
