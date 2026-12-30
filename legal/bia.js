/* BIA precedent search. Reads same-origin
   ../data/bia-index.json (metadata only) and
   ../data/bia-search/volNN.json (term -> decision IDs) for volumes
   01-30, plus ../data/bia-legacy.json (volumes 01-07 full-text
   entries segmented from the public-domain bound volumes via the
   HathiTrust Extracted Features API, topics merged from the EOIR
   cumulative index), and only when the user runs a search. The query
   never leaves this browser: matching happens here, nothing is
   stored, and the usage event carries only its fixed name. This file
   does not call justice.gov or any other third party; result links
   point to the official PDFs (08-30) or the HathiTrust scan (01-07).
   The note and scope text are English only and are never passed
   through the language switcher, like the news note. */
var BIA_RESULT_NOTE = "Keyword matching only. This shows that the decision exists, its citation, and the official link. It does not say whether the decision is still good law. Not legal advice.";
var BIA_SCOPE_NOTE = "Scope: BIA precedent decisions only \u2014 volumes 08\u201330 full-text keyword index from EOIR decision PDFs (backfill in progress; the exact indexed count is shown with the results), plus volumes 01\u201307 full-text keyword index from the public-domain bound volumes via HathiTrust (segmented by decision; no case names). Circuit decisions are not included in this search.";
var BIA_LEGACY_NOTE = "Bound-volume decision (volumes 01\u201307): full-text keyword index from the public-domain scan via HathiTrust, segmented by decision; no case name. Segmentation is heuristic \u2014 verify the citation and text in the scan before relying on it.";
var BIA_VOLUMES = ["01","02","03","04","05","06","07","08","09","10","11","12","13","14","15","16","17","18","19","20","21","22","23","24","25","26","27","28","29","30"];
var BIA_ZERO_RESULTS = "No decision in the snapshot contains every keyword.";

/* Honest scope from the actual snapshot: count and volume range come
   from the loaded index/manifest, never from a hardcoded number, so
   the text stays true while the 08-29 backfill lands group by group. */
function biaScopeNote(total, volumesPresent, legacyTotal) {
  var vols = (volumesPresent || []).slice().sort();
  var modern = vols.filter(function (v) { return v >= "08"; });
  var complete = BIA_VOLUMES.slice(7).every(function (v) { return modern.indexOf(v) >= 0; });
  var range = !modern.length ? "no full-text volumes yet"
    : modern.length === 1 ? "volume " + modern[0]
    : "volumes " + modern[0] + "\u2013" + modern[modern.length - 1];
  return "Scope: BIA precedent decisions only \u2014 " + total + " decisions indexed across " + range +
    (complete ? "" : " (backfill toward volumes 08\u201330 in progress)") +
    (legacyTotal ? ", plus " + legacyTotal + " bound-volume decisions in volumes 01\u201307 (full-text keyword index via HathiTrust, no case names)" : ", plus volumes 01\u201307 full-text from the bound volumes via HathiTrust (no case names)") +
    ". Circuit decisions are not included in this search.";
}
function biaRenderScope(total, volumesPresent, legacyTotal) {
  var note = biaScopeNote(total, volumesPresent, legacyTotal);
  ["bia-scope", "bia-results-scope"].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.textContent = (id === "bia-results-scope" ? "Search scope: " : "") + note.replace(/^Scope: /, "");
  });
}
var BIA_STOPWORDS = ("the and of to in a an is are was were be been being for with on at by from that this it as or not no has have had " +
  "will would can could should may might must shall upon which who whom whose when where under over after before between through during " +
  "also than then them they their his her its our your all any each per via into out").split(" ");
var BIA_OFFICIAL_PREFIX = "https://www.justice.gov/eoir/";
var BIA_SCAN_PREFIX = "https://babel.hathitrust.org/cgi/pt?id=";

/* Same tokenizer as scripts/bia_snapshot_poll.py tokenize(): a run of
   single letters joined by hyphens (initials case names such as
   K-Y-V-R-) collapses to one token ("kyvr", kept at 2+ letters); other
   tokens are lowercase alphanumeric, 3+ chars, minus stopwords. Keep
   BIA_INITIALS_RE identical to INITIALS_RE in the Python poller. */
var BIA_INITIALS_RE = /(^|[^A-Za-z0-9])((?:[A-Za-z]-)+[A-Za-z]?)(?=[^A-Za-z0-9]|$)/g;
function biaTokenize(text) {
  var out = [];
  var add = function (t) { if (out.indexOf(t) < 0) out.push(t); };
  var src = String(text || "");
  src.replace(BIA_INITIALS_RE, function (_m, pre, run) {
    var key = run.replace(/-/g, "").toLowerCase();
    if (key.length >= 2) add(key);
    return _m;
  });
  var collapsed = src.replace(BIA_INITIALS_RE, function (_m, pre, run) { return pre + run.replace(/-/g, ""); });
  (collapsed.toLowerCase().match(/[a-z0-9]+/g) || []).forEach(function (t) {
    if (t.length >= 3 && BIA_STOPWORDS.indexOf(t) < 0) add(t);
  });
  return out;
}

function biaHref(url) {
  if (typeof url !== "string") return "";
  if (url.indexOf(BIA_OFFICIAL_PREFIX) === 0 ||
      url.indexOf(BIA_SCAN_PREFIX) === 0) return url;
  var prefix = "https://www.justice.gov";
  if (url.indexOf(prefix + "/") !== 0) return "";
  var path = url.slice(prefix.length);
  if (/(?:\.\.|%2e|%2f|%5c|\\)/i.test(path)) return "";
  return (/^\/media\/\d+\/dl(?:\?inline)?$/.test(path) ||
          /^\/file\/\d+pdf\/download$/.test(path) ||
          /^\/d9\/[^?#]+\.pdf$/.test(path) ||
          /^\/sites\/default\/files\/(?:eoir\/)?[^?#]+\.pdf$/.test(path))
    ? url : "";
}

/* Pure: every query term must appear in a decision's indexed text. */
function biaSearch(index, volumes, query) {
  var terms = biaTokenize(query);
  if (!terms.length) return { terms: terms, results: [] };
  var byKey = {};
  ((index && index.entries) || []).forEach(function (e) {
    byKey[String(e.id != null ? e.id : e.pdf_url)] = e;
  });
  var hits = null;
  (volumes || []).forEach(function (vol) {
    var map = (vol && vol.terms) || {};
    var volHits = null;
    terms.forEach(function (t) {
      var ids = (map[t] || []).map(String);
      volHits = volHits === null ? ids : volHits.filter(function (k) { return ids.indexOf(k) >= 0; });
    });
    hits = (hits || []).concat(volHits || []);
  });
  var results = (hits || []).map(function (k) { return byKey[k]; }).filter(Boolean);
  results.sort(function (a, b) {
    var va = parseInt(a.volume, 10) || 0;
    var vb = parseInt(b.volume, 10) || 0;
    if (vb !== va) return vb - va;
    var ka = typeof a.id === "number" ? a.id : -1;
    var kb = typeof b.id === "number" ? b.id : -1;
    if (kb !== ka) return kb - ka;
    return String(b.citation || "").localeCompare(String(a.citation || ""));
  });
  return { terms: terms, results: results };
}

var __biaData = null;
function biaLoad() {
  if (__biaData) return __biaData;
  __biaData = Promise.all([
    fetch("/data/bia-index.json", { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("bia index " + r.status); return r.json(); }),
    fetch("/data/bia-legacy.json", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
  ].concat(BIA_VOLUMES.map(function (v) {
    /* A volume whose backfill has not landed yet 404s; skip it instead
       of failing the whole search. */
    return fetch("/data/bia-search/vol" + v + ".json", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
  }))).then(function (all) {
    var index = all[0];
    var legacy = all[1];
    var entries = (index && index.entries) || [];
    var legacyEntries = (legacy && legacy.entries) || [];
    var present = [];
    entries.forEach(function (e) { if (e.volume && present.indexOf(e.volume) < 0) present.push(e.volume); });
    biaRenderScope(entries.length, present, legacyEntries.length);
    var merged = { entries: entries.concat(legacyEntries), last_success_utc: index && index.last_success_utc };
    return { index: merged, volumes: all.slice(2).filter(Boolean) };
  });
  __biaData.catch(function () { __biaData = null; });
  return __biaData;
}

function renderBiaResults(view, updated) {
  var status = document.getElementById("bia-status");
  var list = document.getElementById("bia-results");
  if (!list) return;
  list.textContent = "";
  if (status) {
    status.textContent = !view.terms.length
      ? "Enter at least one keyword of three or more letters."
      : view.results.length
        ? view.results.length + " decision(s) contain every keyword. Snapshot updated: " + (updated || "(unknown)") + "."
        : BIA_ZERO_RESULTS + " Snapshot updated: " + (updated || "(unknown)") + ".";
  }
  view.results.forEach(function (e) {
    var li = document.createElement("li");
    li.className = "bia-result";
    var head = document.createElement("p");
    head.className = "bia-result-head";
    var href = biaHref(e.pdf_url);
    var isLegacy = e.depth === "full-text" || e.depth === "index-only";
    var label = isLegacy
      ? (e.citation || "") + " \u2014 bound-volume decision (volumes 01\u201307)"
      : (e.display_name || "") + ", " + (e.citation || "") + " (" + (e.body === "AG" ? "A.G." : "BIA") + " " + (e.year || "") + ")";
    if (href) {
      var a = document.createElement("a");
      a.href = href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = label + (isLegacy ? " \u2014 HathiTrust scan \u2197" : " \u2014 official PDF \u2197");
      head.appendChild(a);
    } else {
      head.appendChild(document.createTextNode(label));
    }
    if (isLegacy && e.topics && e.topics.length) {
      var topic = document.createElement("p");
      topic.className = "bia-result-note";
      topic.textContent = "Index topics: " + e.topics.slice(0, 3).join(" | ");
      li.appendChild(topic);
    }
    var note = document.createElement("p");
    note.className = "bia-result-note";
    note.textContent = isLegacy ? BIA_LEGACY_NOTE : BIA_RESULT_NOTE;
    li.appendChild(head);
    li.appendChild(note);
    list.appendChild(li);
  });
}

function runBiaSearch(evt) {
  if (evt && evt.preventDefault) evt.preventDefault();
  var input = document.getElementById("bia-query");
  var status = document.getElementById("bia-status");
  var query = input ? input.value : "";
  if (!biaTokenize(query).length) {
    renderBiaResults({ terms: [], results: [] }, "");
    return;
  }
  if (typeof vcCount === "function") vcCount("legal-bia-search");
  if (status) status.textContent = "Loading the BIA snapshot (volumes 01\u201330)\u2026";
  biaLoad().then(function (d) {
    renderBiaResults(biaSearch(d.index, d.volumes, query), d.index && d.index.last_success_utc);
  }).catch(function () {
    var list = document.getElementById("bia-results");
    if (list) list.textContent = "";
    if (status) status.textContent = "The BIA snapshot could not be loaded. Use the EOIR Agency Decisions link above to search by hand.";
  });
}

if (typeof document !== "undefined") {
  var bindBia = function () {
    var form = document.getElementById("bia-form");
    if (form) form.addEventListener("submit", runBiaSearch);
    /* Small manifest fetch so the scope line shows the real indexed
       count before any search; failure keeps the generic text. */
    if (typeof fetch === "function") {
      Promise.all([
        fetch("/data/bia-manifest.json", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
        fetch("/data/bia-legacy.json", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
      ]).then(function (pair) {
        var m = pair[0], legacy = pair[1];
        if (m && typeof m.total_entries === "number" && m.volumes_indexed) {
          biaRenderScope(m.total_entries, m.volumes_indexed, legacy && legacy.entries ? legacy.entries.length : 0);
        }
      }).catch(function () {});
    }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindBia);
  else bindBia();
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { BIA_ZERO_RESULTS, BIA_RESULT_NOTE, BIA_LEGACY_NOTE, BIA_SCOPE_NOTE, BIA_VOLUMES, biaScopeNote, biaTokenize, biaHref, biaSearch };
}
