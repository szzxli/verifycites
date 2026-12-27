#!/usr/bin/env python3
"""Unit tests for the cumulative-index citation parser.

Run: python3 -m unittest scripts.tests.test_bia_legacy_index
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from bia_legacy_index import citations_in, split_merged  # noqa: E402


def pairs(text):
    return [(v, p) for v, p, _s, _e in citations_in(text)]


class CitationParserTests(unittest.TestCase):
    def test_plain_and_continuation(self):
        self.assertEqual(
            pairs("admission as immigrant; 9-141"),
            [(9, 141)])
        self.assertEqual(
            pairs("permanently; 10-516, 774; 11-167, 337, 621; 12-212; 249"),
            [(10, 516), (10, 774), (11, 167), (11, 337), (11, 621),
             (12, 212), (12, 249)])

    def test_merged_dash_repair(self):
        self.assertEqual(split_merged("13494"), (13, 494))
        self.assertEqual(split_merged("9249"), (9, 249))
        self.assertEqual(pairs("exercise of; 13494; 15626, 729"),
                         [(13, 494), (15, 626), (15, 729)])

    def test_statute_years_are_not_citations(self):
        self.assertEqual(
            pairs("accompanying child, question of, 1924 Act; 1-93"),
            [(1, 93)])
        self.assertEqual(
            pairs("accompanying spouse, question of, 1952 Act; 5-722"),
            [(5, 722)])

    def test_legacy_volumes(self):
        self.assertEqual(
            pairs("Abandonment and nonsupport statutes; 2-134, 554"),
            [(2, 134), (2, 554)])
        self.assertEqual(pairs("adjacent island; 3-704"), [(3, 704)])


if __name__ == "__main__":
    unittest.main()
