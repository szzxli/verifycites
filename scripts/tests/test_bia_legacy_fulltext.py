#!/usr/bin/env python3
"""Tests for bia_legacy_fulltext segmentation/offset/tokenizer.

Run: python3 -m pytest scripts/tests/test_bia_legacy_fulltext.py
 or: python3 scripts/tests/test_bia_legacy_fulltext.py
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import bia_legacy_fulltext as lf  # noqa: E402


def page(seq, lines=46, tokens=550, body=None, header=None):
    return {
        "seq": "%08d" % seq,
        "lineCount": lines,
        "tokenCount": tokens,
        "body": {"tokenPosCount": {t: {"NN": 1} for t in (body or [])}},
        "header": {"tokenPosCount": {t: {"NN": 1} for t in (header or [])}},
        "footer": None,
    }


class OffsetTests(unittest.TestCase):
    def test_fit_offset_mode(self):
        pages = [page(44 + n, body=[str(n), "deportation"])
                 for n in range(1, 60)]
        self.assertEqual(lf.fit_offset(pages), 44)


class StartTests(unittest.TestCase):
    def test_caption_layout_starts(self):
        by = {
            1: page(45, lines=37, body=["MATTER", "Decided"]),
            2: page(46, body=["deportation"]),
            3: page(47, tokens=120, body=["order"]),
            4: page(48, lines=38, body=["Decided", "exclusion"]),
            5: page(49, body=["decided", "matter"]),  # full lines: no start
        }
        self.assertEqual(lf.decision_starts(by, 5), [1, 4])

    def test_short_prev_page_start(self):
        by = {
            1: page(45, lines=37, body=["Decided"]),
            2: page(46, tokens=100, body=["order"]),
            3: page(47, lines=42, body=["matter", "exclusion"]),
        }
        self.assertEqual(lf.decision_starts(by, 3), [1, 3])


class TokenizerTests(unittest.TestCase):
    def test_initials_collapse(self):
        self.assertIn("kyvr", lf.tokenize("Matter of K-Y-V-R-"))
        self.assertIn("asylum", lf.tokenize("Asylum, particular social group"))
        self.assertNotIn("the", lf.tokenize("the asylum"))


class BuildVolumeTests(unittest.TestCase):
    def test_segments_terms_and_reconciliation(self):
        pages = []
        for printed in range(1, 61):
            body = [str(printed), "deportation"]
            lines = 46
            if printed in (1, 30):
                body += ["MATTER", "Decided", "asylum"]
                lines = 37
            pages.append(page(44 + printed, lines=lines, body=body))
        payload = {"data": {"features": {"pages": pages}}}
        legacy = {(1, 30): ["asylum particular social group"],
                  (1, 999): ["out of range topic"]}
        entries, terms, stats = lf.build_volume(1, payload, legacy)
        # end is the verified 692, but only 60 pages exist in fixture:
        # segments tile from each start to the next start / end.
        self.assertEqual([e["citation"] for e in entries],
                         ["1 I&N Dec. 1", "1 I&N Dec. 30"])
        self.assertEqual(entries[1]["page_range"], [30, 692])
        self.assertEqual(entries[1]["topics"],
                         ["asylum particular social group"])
        self.assertIn(entries[1]["id"], terms["asylum"])
        self.assertEqual(stats["legacy_cited_pages"], 2)
        self.assertEqual(stats["legacy_cited_in_range"], 1)
        self.assertEqual(stats["legacy_cited_out_of_range"], [999])
        self.assertTrue(entries[0]["pdf_url"].startswith(
            "https://babel.hathitrust.org/cgi/pt?id=mdp.39015025344816"))


if __name__ == "__main__":
    unittest.main()
