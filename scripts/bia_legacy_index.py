#!/usr/bin/env python3
"""Parse OCR text of EOIR Cumulative Index vols 1-15 into legacy entries.

Index entries are topic descriptions ending in volume-page citations
(e.g. "admission as immigrant; 9-141"). Only volumes 01-07 are kept:
08-15 are covered by official decision PDFs. OCR merges the dash in
some citations ("13494" for 13-494); a merged 4-5 digit token in
citation position is split only when the volume part is 1-15 and the
page part is 1-999. Continuation pages ("10-516, 774") inherit the
volume. Every entry is index-level: topic snippet + citation, no case
name (the cumulative index does not print names), no full text.
"""
import hashlib, json, os, re, sys
from collections import Counter

# Official EOIR cumulative index PDFs (Volumes 1-15, Topics A-E / F-Z),
# linked from https://www.justice.gov/eoir/ag-bia-decisions under
# "Cumulative Indexes to Agency Decisions". Scanned, no text layer:
# OCR was run offline (300 dpi, per-column) and this script consumes
# the OCR JSONL ({page, cols: [[line, ...], [line, ...]]}).
SOURCES = [
    {"topics": "A-E",
     "url": "https://www.justice.gov/eoir/vll/intdec/chart/Index_vol1_15_ae.pdf",
     "sha256": "ec421e1f45086fc1422308d4691d84c4469e9df7aafc027a7fb1d60a3f18bb76",
     "pages": 41},
    {"topics": "F-Z",
     "url": "https://www.justice.gov/eoir/vll/intdec/chart/Index_vol1_15_fz_1.pdf",
     "sha256": "4e4e8bf7fc1ce6fbae317a51f7fa642bc48778935bdb40b6002e939880f0cefb",
     "pages": 33},
]
STOPWORDS = {
    "the", "and", "of", "to", "in", "a", "an", "is", "are", "was", "were",
    "be", "been", "being", "for", "with", "on", "at", "by", "from", "that",
    "this", "it", "as", "or", "not", "no", "has", "have", "had", "will",
    "would", "can", "could", "should", "may", "might", "must", "shall",
    "upon", "which", "who", "whom", "whose", "when", "where", "under",
    "over", "after", "before", "between", "through", "during", "also",
    "than", "then", "them", "they", "their", "his", "her", "its", "our",
    "your", "all", "any", "each", "per", "via", "into", "out", "see",
}


def tokenize(text):
    return {t for t in re.findall(r"[a-z0-9]+", (text or "").lower())
            if len(t) >= 3 and t not in STOPWORDS}


CITE_RE = re.compile(r"(?<![\d])(\d{1,2})\s*[-—–]{1,2}\s*(\d{1,3})(?![\d])")
MERGED_RE = re.compile(r"(?<![\d])(\d{4,5})(?![\d])")
CONT_RE = re.compile(r"^\s*[,;]\s*(\d{2,3})(?![\d])")

def split_merged(tok):
    # 13494 -> 13/494 ; 9249 -> 9/249 ; prefer 2-digit volume <=15
    for vlen in (2, 1):
        vol, page = int(tok[:vlen]), int(tok[vlen:])
        if 1 <= vol <= 15 and 1 <= page <= 899 and len(tok[vlen:]) >= 2:
            return vol, page
    return None

def citations_in(text):
    """Yield (vol, page, start, end) for citations in OCR text."""
    out = []
    spans = []
    for m in CITE_RE.finditer(text):
        vol, page = int(m.group(1)), int(m.group(2))
        if 1 <= vol <= 15 and 1 <= page <= 899:
            out.append((vol, page, m.start(), m.end()))
            spans.append((m.start(), m.end()))
    for m in MERGED_RE.finditer(text):
        if any(s <= m.start() < e for s, e in spans):
            continue
        # merged token only in citation position: preceded by ; or : or space+digit context
        before = text[max(0, m.start()-2):m.start()]
        if not re.search(r"[;:]\s*$", before) and not before.endswith(" "):
            continue
        tok = int(m.group(1))
        if 1800 <= tok <= 2099:
            continue  # statute years (1924/1952 Act), not merged citations
        sp = split_merged(m.group(1))
        if sp:
            out.append((sp[0], sp[1], m.start(), m.end()))
            spans.append((m.start(), m.end()))
    out.sort(key=lambda x: x[2])
    # continuation pages after each citation
    extra = []
    for vol, page, s, e in out:
        rest = text[e:e+30]
        while True:
            m = CONT_RE.match(rest)
            if not m:
                break
            # stop if this is actually next vol-page (digit-dash follows)
            tail = rest[m.end():m.end()+3]
            if re.match(r"\s*[-—–]", tail):
                break
            extra.append((vol, int(m.group(1)), e + m.start(1), e + m.end(1)))
            rest = rest[m.end():]
            e = e + m.end()
    return sorted(out + extra, key=lambda x: x[2])

def main(paths):
    entries = {}
    counts = Counter()
    total_cites = 0
    for path in paths:
        for line in open(path):
            rec = json.loads(line)
            for col in rec["cols"]:
                text = " ".join(col)
                text = re.sub(r"\s+", " ", text)
                cites = citations_in(text)
                prev_end = 0
                for vol, page, s, e in cites:
                    total_cites += 1
                    counts[vol] += 1
                    context = text[prev_end:s].strip(" ;:")
                    prev_end = e
                    if vol > 7:
                        continue
                    key = f"legacy-{vol:02d}-{page}"
                    ent = entries.setdefault(key, {
                        "id": key, "volume": f"{vol:02d}",
                        "citation": f"{vol} I&N Dec. {page}",
                        "topics": [],
                    })
                    if context and len(context) >= 12:
                        # keep the tail: topic phrase nearest the citation
                        snippet = context[-180:].strip()
                        if snippet not in ent["topics"] and len(ent["topics"]) < 6:
                            ent["topics"].append(snippet)
    print("total citations parsed:", total_cites)
    print("by volume:", dict(sorted(counts.items())))
    print("legacy entries vol01-07:", len(entries))
    byvol = Counter(e["volume"] for e in entries.values())
    print("entries by volume:", dict(sorted(byvol.items())))
    ordered = sorted(entries.values(),
                     key=lambda e: (e["volume"], int(e["id"].split("-")[-1])))
    for e in ordered:
        e["depth"] = "index-only"
        e["pdf_url"] = SOURCES[0]["url"]
    payload = {
        "status": "index-only",
        "source": "EOIR Cumulative Index to Precedent Decisions, "
                  "Volumes 1-15 (justice.gov), OCR-derived topic entries",
        "sources": SOURCES,
        "citations_parsed_by_volume": {str(k): v for k, v in sorted(counts.items())},
        "entries": ordered,
    }
    os.makedirs("data/bia-search", exist_ok=True)
    with open("data/bia-legacy.json", "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write("\n")
    for vol in range(1, 8):
        terms = {}
        for e in ordered:
            if int(e["volume"]) != vol:
                continue
            for topic in e["topics"]:
                for term in tokenize(topic):
                    terms.setdefault(term, []).append(e["id"])
        for term in terms:
            terms[term] = sorted(set(terms[term]))
        with open("data/bia-search/vol%02d.json" % vol, "w", encoding="utf-8") as fh:
            json.dump({"volume": "%02d" % vol, "depth": "index-only",
                       "terms": terms}, fh, ensure_ascii=False,
                      separators=(",", ":"))
            fh.write("\n")
    print("wrote data/bia-legacy.json and data/bia-search/vol01-07.json")


if __name__ == "__main__":
    main(sys.argv[1:])
