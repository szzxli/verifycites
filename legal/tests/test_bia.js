// BIA precedent search (branch prototype, #47): fixed per-result note,
// scope text, same-origin reads only, keyword AND matching, official links.
// Run: node legal/tests/test_bia.js
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { BIA_ZERO_RESULTS, BIA_RESULT_NOTE, BIA_SCOPE_NOTE, BIA_VOLUMES, biaScopeNote, biaTokenize, biaHref, biaSearch } = require("../bia.js");

assert.strictEqual(BIA_RESULT_NOTE, "Keyword matching only. This shows that the decision exists, its citation, and the official link. It does not say whether the decision is still good law. Not legal advice.");
assert.ok(BIA_SCOPE_NOTE.includes("BIA precedent decisions only"));
assert.ok(BIA_SCOPE_NOTE.includes("volumes 08\u201330"));
assert.ok(BIA_SCOPE_NOTE.includes("01\u201307"));
assert.strictEqual(BIA_VOLUMES.length, 30);
assert.strictEqual(BIA_VOLUMES[0], "01");
assert.strictEqual(BIA_VOLUMES[BIA_VOLUMES.length - 1], "30");
// Dynamic scope: count/range from the snapshot, honest during backfill.
assert.ok(biaScopeNote(50, ["30"], 900).includes("50 decisions indexed across volume 30 (backfill"));
assert.ok(biaScopeNote(50, ["30"], 900).includes("900 bound-volume decisions in volumes 01\u201307"));
assert.ok(biaScopeNote(3352, BIA_VOLUMES, 900).includes("3352 decisions indexed across volumes 08\u201330 (") === false);
assert.ok(!biaScopeNote(3352, BIA_VOLUMES, 900).includes("backfill"));

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const sec = html.slice(html.indexOf('id="bia-search"'), html.indexOf("</section>", html.indexOf('id="bia-search"')));
assert.ok(sec.includes("volumes 01–07 full-text"), "page states the 01-07 full-text depth");
assert.ok(sec.includes("volumes 08–30"), "page states volumes 08-30 scope");
assert.ok(!sec.includes("33 BIA"), "no stale hardcoded count");
assert.ok(!/data-i18n/.test(sec), "BIA block is English only, not passed through i18n");
assert.ok(html.indexOf('<script src="bia.js"></script>') > 0, "bia.js loaded");
assert.ok(!/%|success rate|win rate|pro se|good law\b(?! )/i.test(sec.replace(/still good law/g, "")), "no rates, no pro se targeting");

const src = fs.readFileSync(path.join(__dirname, "..", "bia.js"), "utf8");
assert.ok(src.includes('fetch("/data/bia-index.json"'), "reads same-origin index");
assert.ok(src.includes('"/data/bia-search/vol" + v + ".json"'), "reads same-origin volume index");
assert.ok(!/fetch\(\s*["']https?:/.test(src), "no third-party fetch");
assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie/.test(src), "query is not stored");
assert.ok(!/innerHTML/.test(src), "results rendered as text nodes");
const resultBlock = src.slice(src.indexOf("view.results.forEach"));
assert.ok(resultBlock.includes("BIA_RESULT_NOTE"), "note is attached beside each result");

// Tokenizer mirrors the Python poller.
assert.deepStrictEqual(biaTokenize("The Particular social-group of IJ"), ["particular", "social", "group"]);

const index = { entries: [
  { id: 1, display_name: "Matter of A-", citation: "30 I&N Dec. 1", year: 2026, body: "BIA", pdf_url: "https://www.justice.gov/eoir/media/1/dl?inline" },
  { id: 2, display_name: "Matter of B-", citation: "30 I&N Dec. 9", year: 2026, body: "AG", pdf_url: "https://www.justice.gov/eoir/media/2/dl?inline" },
] };
const vols = [{ volume: "30", terms: { asylum: [1, 2], cancellation: [2], removal: [1] } }];
assert.deepStrictEqual(biaSearch(index, vols, "asylum").results.map((e) => e.id), [2, 1]);
assert.deepStrictEqual(biaSearch(index, vols, "asylum cancellation").results.map((e) => e.id), [2]);
assert.deepStrictEqual(biaSearch(index, vols, "asylum unknownword").results, []);
assert.deepStrictEqual(biaSearch(index, vols, "of the").results, []);

assert.strictEqual(biaHref("https://www.justice.gov/eoir/media/1/dl?inline"), "https://www.justice.gov/eoir/media/1/dl?inline");
assert.strictEqual(biaHref("https://babel.hathitrust.org/cgi/pt?id=mdp.39015025344816&seq=45"), "https://babel.hathitrust.org/cgi/pt?id=mdp.39015025344816&seq=45");
assert.strictEqual(biaHref("https://evil.example/x"), "");
for (const u of [
  "https://www.justice.gov/media/883421/dl?inline",
  "https://www.justice.gov/file/3835pdf/download",
  "https://www.justice.gov/d9/2023-11/3876.pdf",
  "https://www.justice.gov/sites/default/files/pages/attachments/2016/03/10/3858.pdf"
]) assert.strictEqual(biaHref(u), u);
for (const u of [
  "https://www.justice.gov.evil.example/media/1/dl?inline",
  "https://www.justice.gov/media/1/other",
  "https://www.justice.gov/sites/default/files/../evil.pdf",
  "https://www.justice.gov/jmd/media/1/dl?inline"
]) assert.strictEqual(biaHref(u), "");
assert.strictEqual(biaHref("javascript:alert(1)"), "");

// The committed snapshot loads and matches through the same function.
const dataDir = path.join(__dirname, "..", "..", "data");
const realIndex = JSON.parse(fs.readFileSync(path.join(dataDir, "bia-index.json"), "utf8"));
const realVol = JSON.parse(fs.readFileSync(path.join(dataDir, "bia-search", "vol30.json"), "utf8"));
assert.ok(realIndex.entries.length > 0);
assert.ok(realIndex.entries.every((e) => biaHref(e.pdf_url)), "every entry links to the official EOIR PDF");
assert.ok(realIndex.entries.every((e) => !("text" in e)), "no full text in the index");
assert.ok(biaSearch(realIndex, [realVol], "asylum").results.length > 0, "real snapshot returns hits");

// Initials names: same cases as scripts/tests/test_bia_snapshot_poll.py TOKEN_CASES.
const pySrc = fs.readFileSync(path.join(__dirname, "..", "..", "scripts", "tests", "test_bia_snapshot_poll.py"), "utf8");
const caseRe = /\("([^"]*)", \[([^\]]*)\]\)/g;
const tokenBlock = pySrc.slice(pySrc.indexOf("TOKEN_CASES = ["), pySrc.indexOf("]\n\n\nclass TokenizerTests"));
let nCases = 0;
for (const m of tokenBlock.matchAll(caseRe)) {
  const want = [...m[2].matchAll(/"([^"]*)"/g)].map((x) => x[1]).sort();
  assert.deepStrictEqual([...biaTokenize(m[1])].sort(), want, "JS tokenizer matches Python for: " + m[1]);
  nCases++;
}
assert.ok(nCases >= 7, "shared tokenizer cases parsed: " + nCases);
const pyPoller = fs.readFileSync(path.join(__dirname, "..", "..", "scripts", "bia_snapshot_poll.py"), "utf8");
assert.ok(pyPoller.includes('r"(^|[^A-Za-z0-9])((?:[A-Za-z]-)+[A-Za-z]?)(?=[^A-Za-z0-9]|$)"'), "Python INITIALS_RE unchanged");
assert.ok(src.includes("/(^|[^A-Za-z0-9])((?:[A-Za-z]-)+[A-Za-z]?)(?=[^A-Za-z0-9]|$)/g"), "JS BIA_INITIALS_RE identical");
for (const q of ["K-Y-V-R", "K-Y-V-R-", "kyvr", "Matter of K-Y-V-R-"]) {
  const ids = biaSearch(realIndex, [realVol], q).results.map((e) => e.id);
  assert.ok(ids.includes(4268), "query finds K-Y-V-R-: " + q);
}
assert.ok(!BIA_ZERO_RESULTS.includes("volume 30"), "zero-result text has no stale scope");
// Cross-volume search: hits from two volume indexes merge, AND still applies.
const xIndex = { entries: [
  { id: 939, volume: "08" }, { id: 4085, volume: "29" }, { id: 4240, volume: "30" },
] };
const xVols = [
  { volume: "08", terms: { asylum: [939] } },
  { volume: "29", terms: { asylum: [4085], particular: [4085] } },
  { volume: "30", terms: { asylum: [4240] } },
];
assert.deepStrictEqual(biaSearch(xIndex, xVols, "asylum").results.map((e) => e.id), [4240, 4085, 939]);
assert.deepStrictEqual(biaSearch(xIndex, xVols, "asylum particular").results.map((e) => e.id), [4085]);
assert.ok(src.includes("BIA_ZERO_RESULTS + "), "zero-result status uses the scope reminder");
assert.ok(/<nav class="primary-nav"[\s\S]*?<a href="#bia-search" data-copy="navBia">BIA precedent search<\/a>[\s\S]*?<\/nav>/.test(html), "sub-nav links to #bia-search");

// Legacy bound-volume full-text entries (volumes 01-07) search and
// sort after modern hits, and the committed legacy file is well-formed.
const legacyIndex = { entries: [
  { id: 300704, volume: "03", citation: "3 I&N Dec. 704", depth: "full-text", topics: ["adjacent island preexamination"], pdf_url: "https://babel.hathitrust.org/cgi/pt?id=mdp.39015047779643&seq=728" },
  { id: 4240, volume: "30", citation: "30 I&N Dec. 1" },
] };
const legacyVols = [
  { volume: "03", terms: { adjacent: [300704], island: [300704] } },
  { volume: "30", terms: { adjacent: [4240] } },
];
assert.deepStrictEqual(biaSearch(legacyIndex, legacyVols, "adjacent island").results.map((e) => e.id), [300704]);
assert.deepStrictEqual(biaSearch(legacyIndex, legacyVols, "adjacent").results.map((e) => e.id), [4240, 300704]);
const realLegacy = JSON.parse(fs.readFileSync(path.join(dataDir, "bia-legacy.json"), "utf8"));
assert.ok(realLegacy.entries.length > 1000, "legacy full-text entries present: " + realLegacy.entries.length);
assert.ok(realLegacy.entries.every((e) => e.depth === "full-text" && e.volume >= "01" && e.volume <= "07"));
assert.ok(realLegacy.entries.every((e) => biaHref(e.pdf_url)), "legacy entries link to the HathiTrust scan");
assert.ok(realLegacy.entries.every((e) => !("text" in e)), "no full text in the legacy index");
const legacyVol = JSON.parse(fs.readFileSync(path.join(dataDir, "bia-search", "vol03.json"), "utf8"));
assert.ok(biaSearch(realLegacy, [legacyVol], "citizenship").results.length > 0, "legacy snapshot returns hits");
assert.ok(biaSearch(realLegacy, [legacyVol], "adjacent island").results.length > 0, "legacy full-text AND returns hits");

console.log("legal BIA search tests passed");
