"""Tests for scripts/bia_snapshot_poll.py pairing (stdlib only, no network).

Run: python3 -m unittest discover -s scripts/tests -v
"""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import json
import tempfile

from bia_snapshot_poll import (name_key, name_terms, parse_volume_entries,
                               tokenize, write_json)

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



import contextlib
import io
import bia_snapshot_poll as poll


HISTORICAL = """
<table>
<tr><td>FLORES-ABARCA, 26 I&amp;N Dec. 922 (BIA 2017)</td>
<td><a href="/media/883421/dl?inline">ID 3886</a> (PDF)</td></tr>
<tr><td>Holding cites KIM, 26 I&amp;N Dec. 912 (BIA 2017)</td><td>none</td></tr>
<tr><td>FITZPATRICK, 26 I&amp;N Dec. 559 (BIA 2015)</td>
<td><a href="/file/3835pdf/download">ID</a><a href="/file/3835pdf/download">3835</a></td></tr>
<tr><td>TIMA, 26 I&amp;N Dec. 839 (BIA 2016)</td>
<td><a href="/d9/2023-11/3876.pdf">ID 3876</a><a href="/media/636646/dl?inline"> </a></td></tr>
<tr><td>DHANASAR, 26 I&amp;N Dec. 884 (AAO 2016)</td>
<td><a href="/media/871246/dl?inline">ID 3882</a></td></tr>
<tr><td>OTHER, 25 I&amp;N Dec. 1 (BIA 2010)</td>
<td><a href="/media/1/dl?inline">ID 3766</a></td></tr>
<tr><td>EXTERNAL, 26 I&amp;N Dec. 2 (BIA 2010)</td>
<td><a href="https://evil.example/media/1/dl?inline">ID 3767</a></td></tr>
</table>
"""


class HistoricalTests(unittest.TestCase):
    def test_historical_rows(self):
        entries, _ = poll.parse_volume_entries(HISTORICAL, 26)
        self.assertEqual([e["id"] for e in entries], [3886, 3835, 3876])
        self.assertEqual(entries[0]["pdf_url"], "https://www.justice.gov/media/883421/dl?inline")
        self.assertEqual(poll.volume_url("26"), "https://www.justice.gov/eoir/vll/intdec/nfvol26.html")
        self.assertEqual(poll.volume_url("30"), "https://www.justice.gov/eoir/volume-30")

    def run_poll(self, directory, failure=None, current=PAGE):
        class Fake:
            def get(inner, url):
                if url == poll.INDEX_URL:
                    return b'<a href="/eoir/volume-30">Volume 30</a>'
                if url == poll.volume_url("30"):
                    return current.encode()
                if "/eoir/media/" in url:
                    return b"pdf"
                if failure:
                    raise failure
                if url == poll.volume_url("26"):
                    return HISTORICAL.encode()
                if poll.historical_pdf_path(url):
                    return b"pdf"
                raise RuntimeError("HTTP 404")
        original = poll.extract_text
        poll.extract_text = lambda _: "asylum " * 100
        try:
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                return poll.run_backfill_or_poll(Fake(), directory, "poll", "26-30", "2026-12-30T00:00:00Z")
        finally:
            poll.extract_text = original

    def test_historical_failure_preserves_current_and_rotates(self):
        with tempfile.TemporaryDirectory() as d:
            self.run_poll(d, RuntimeError("HTTP 404"))
            index = poll.load_json(os.path.join(d, "bia-index.json"), {})
            manifest = poll.load_json(os.path.join(d, "bia-manifest.json"), {})
            self.assertEqual({e["id"] for e in index["entries"]}, {4268, 4267})
            self.assertEqual(manifest["status"], "partial")
            self.assertEqual(manifest["backfill_chunk"], 0)
            self.run_poll(d)
            manifest = poll.load_json(os.path.join(d, "bia-manifest.json"), {})
            self.assertEqual(manifest["backfill_chunk"], 1)
            self.run_poll(d)
            index = poll.load_json(os.path.join(d, "bia-index.json"), {})
            self.assertTrue({3886, 3835, 3876}.issubset({e["id"] for e in index["entries"]}))

    def test_block_stops_and_empty_current_fails(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(poll.BlockedError):
                self.run_poll(d, poll.BlockedError("blocked"))
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(RuntimeError):
                self.run_poll(d, current="<div>empty</div>")
            self.assertFalse(os.path.exists(os.path.join(d, "bia-index.json")))

        class BlockedPdf:
            def __init__(self):
                self.pdfs = 0
            def get(inner, url):
                if url == poll.INDEX_URL:
                    return b'<a href="/eoir/volume-30">Volume 30</a>'
                if url == poll.volume_url("30"):
                    return PAGE.encode()
                inner.pdfs += 1
                raise poll.BlockedError("blocked")
        with tempfile.TemporaryDirectory() as d:
            f = BlockedPdf()
            with contextlib.redirect_stdout(io.StringIO()):
                with self.assertRaises(poll.BlockedError):
                    poll.run_backfill_or_poll(f, d, "poll", "26-30", "2026-12-30T00:00:00Z")
            self.assertEqual(f.pdfs, 1)


class HistoricalCitationSpacingTests(unittest.TestCase):
    def test_historical_citation_without_space_after_reporter(self):
        page = ('<table><tr><td>BUTT, 26 I&amp;N Dec.108 (BIA 2013)</td>'
                '<td><a href="/media/123/dl?inline">ID 3800</a></td></tr></table>')
        entries, gaps = parse_volume_entries(page, page_volume=26)
        self.assertEqual([(e["id"], e["cite_page"]) for e in entries], [(3800, 108)])
        self.assertEqual(gaps, [])


if __name__ == "__main__":
    unittest.main()
