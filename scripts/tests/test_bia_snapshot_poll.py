"""Tests for scripts/bia_snapshot_poll.py pairing (stdlib only, no network).

Run: python3 -m unittest discover -s scripts/tests -v
"""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import json
import tempfile

from bia_snapshot_poll import (BACKFILL_PLAN, EXPECTED_COUNTS, name_key,
                               name_terms, parse_volume_entries, tokenize,
                               volume_page_url, write_json)

PAGE = """
<div><p>ZETA, 30 I&N Dec. 203 (BIA 2026) <a href="/eoir/media/1/dl?inline">ID 4268</a></p>
<p>Holding cites R-K-K-, 26 I&N Dec. 658 (BIA 2015) and again
R-K-K-, 26 I&N Dec. 658 (BIA 2015), plus K-, 7 I&N Dec. 594 (BIA 1957).</p>
<p>YANG, 30 I&N Dec. 199 (BIA 2026) <a href="/eoir/media/2/dl?inline">ID 4267</a></p></div>
"""


class PairingTests(unittest.TestCase):
    def test_pairs_header_citations(self):
        entries, _gaps = parse_volume_entries(PAGE, page_volume=30)
        self.assertEqual([e["id"] for e in entries], [4268, 4267])
        self.assertEqual(entries[1]["display_name"], "Matter of YANG")

    def test_older_volume_link_shapes_and_bodies(self):
        # Shapes verified live 2026-12-30: bare-number anchors,
        # /media/ and .pdf decision links, non-BIA deciding bodies.
        page = """
        <p>T-, 8 I&N Dec. 96 (A.C. 1958) <a href="/eoir/vll/intdec/vol08/Pg96.pdf">ID 0943</a> (PDF)</p>
        <p>RABBANI, 12 I&N Dec. 15 (D.D. 1966) <a href="/eoir/vll/intdec/vol12/1679.pdf">1679</a> (PDF)</p>
        <p>P. SINGH, 27 I&N Dec. 598 (BIA 2019) ID <a href="/media/1022166/dl?inline">3960</a> (PDF)</p>
        <p>W-E-R-B-, 27 I&N Dec. 795 (BIA 2020) <a href="/d9/2023-11/3979.pdf">ID 3979</a><a href="/media/1053541/dl?inline"> </a> (PDF)</p>
        """
        entries, _gaps = parse_volume_entries(page)
        self.assertEqual([e["id"] for e in entries], [943, 1679, 3960, 3979])
        self.assertEqual([e["body"] for e in entries],
                         ["A.C.", "D.D.", "BIA", "BIA"])

    def test_volume_page_urls(self):
        self.assertTrue(volume_page_url("26").endswith(
            "/eoir/precedent-decisions-volume-26"))
        self.assertTrue(volume_page_url("08").endswith(
            "/eoir/precedent-decisions-volume-08"))
        self.assertTrue(volume_page_url("30").endswith("/eoir/volume-30"))

    def test_backfill_chunks_fit_one_run(self):
        flat = [v for chunk in BACKFILL_PLAN for v in chunk]
        self.assertEqual(sorted(flat),
                         ["%02d" % v for v in range(8, 30)])
        for chunk in BACKFILL_PLAN:
            # 10s/request: keep each chunk well under the 6h cap so
            # the workflow commit step still runs.
            self.assertLess(sum(EXPECTED_COUNTS[v] for v in chunk), 1300)

    def test_gap_citations_deduped(self):
        _entries, gaps = parse_volume_entries(PAGE, page_volume=30)
        details = [g["detail"] for g in gaps]
        self.assertEqual(len(details), len(set(details)))
        self.assertEqual(sum("26 I&N Dec. 658" in d for d in details), 1)
        self.assertEqual(len(gaps), 2)


# Shared with legal/tests/test_bia.js: the JS tokenizer must agree.
TOKEN_CASES = [
    ("K-Y-V-R", ["kyvr"]),
    ("K-Y-V-R-", ["kyvr"]),
    ("kyvr", ["kyvr"]),
    ("Matter of N-L-U-, 30 I&N Dec. 195", ["matter", "nlu", "dec", "195"]),
    ("M-K-", ["mk"]),
    ("self-employed e-mail", ["self", "employed", "mail"]),
    ("The Particular social-group of IJ", ["particular", "social", "group"]),
]


class TokenizerTests(unittest.TestCase):
    def test_initials_collapse(self):
        for text, want in TOKEN_CASES:
            self.assertEqual(tokenize(text), set(want), text)

    def test_name_key_and_terms(self):
        self.assertEqual(name_key("K-Y-V-R-"), "kyvr")
        self.assertEqual(name_key("MATA RODRIGUEZ"), "matarodriguez")
        self.assertEqual(name_terms("K-Y-V-R-"), {"kyvr"})
        self.assertEqual(name_terms("MATA RODRIGUEZ"),
                         {"mata", "rodriguez", "matarodriguez"})
        self.assertEqual(name_terms("CORNEJO-AGUILAR"),
                         {"cornejo", "aguilar", "cornejoaguilar"})


class CompactJsonTests(unittest.TestCase):
    def test_compact_has_no_indent(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "x.json")
            write_json(p, {"a": [1, 2], "b": {"c": 1}}, compact=True)
            raw = open(p, encoding="utf-8").read()
            self.assertEqual(raw, '{"a":[1,2],"b":{"c":1}}\n')
            self.assertEqual(json.loads(raw), {"a": [1, 2], "b": {"c": 1}})

    def test_published_files_are_compact(self):
        root = os.path.join(os.path.dirname(__file__), "..", "..", "data")
        for rel in ("bia-index.json", os.path.join("bia-search", "vol30.json")):
            raw = open(os.path.join(root, rel), encoding="utf-8").read()
            self.assertNotIn("\n ", raw, rel)
        idx = json.load(open(os.path.join(root, "bia-index.json"), encoding="utf-8"))
        vol = json.load(open(os.path.join(root, "bia-search", "vol30.json"), encoding="utf-8"))
        for e in idx["entries"]:
            self.assertEqual(e["name_key"], name_key(e["name"]))
            # Short extractions are excluded from the inverted index
            # by design (recorded as gaps, not silently indexed).
            if e.get("extraction_status") == "ok":
                self.assertIn(e["id"], vol["terms"][e["name_key"]])


if __name__ == "__main__":
    unittest.main()
