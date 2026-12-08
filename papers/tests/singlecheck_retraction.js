/* The homepage single-identifier box detects retractions the same way the
 * full-reference checker (ground.js) does:
 *  - title prefixes via ground.js's RETRACTED_RE (RETRACTED:, RETRACTED ARTICLE:, WITHDRAWN:)
 *  - Crossref `updated-by` retraction / withdrawal / removal notices
 *  - when the record gives no signal, OpenAlex's is_retracted for the DOI
 * Fixtures and mocks only; no live network. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { resp, harness, SRC } = require('./_sandbox');
const { ok, done } = harness();

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes("getElementById('doi-input')"));

const crossref = (title, updatedBy) => resp(200, { message: Object.assign({
  title: [title], author: [{ given: 'A', family: 'Author' }], 'container-title': ['Journal of Tests'],
  'published-print': { 'date-parts': [[2019]] } }, updatedBy ? { 'updated-by': updatedBy } : {}) });
const openalex = (isRetracted) => resp(200, { id: 'https://openalex.org/W1', title: 'Some Title', publication_year: 2019,
  authorships: [], primary_location: {}, is_retracted: isRetracted });

async function run(input, fetchImpl) {
  const els = {};
  const calls = [];
  const el = (id) => (els[id] = els[id] || { value: '', innerHTML: '', textContent: '', disabled: false, addEventListener(t, f) { this['on' + t] = f; } });
  const sb = { console, navigator: {}, window: {}, location: { href: '' }, document: { getElementById: el, readyState: 'complete', addEventListener() {} },
    fetch: async (u, i) => { calls.push(String(u)); return fetchImpl(String(u), i); }, URLSearchParams, URL, AbortController, setTimeout, clearTimeout,
    DOMParser: function () { this.parseFromString = () => ({ querySelector: () => null }); } };
  vm.createContext(sb);
  vm.runInContext(SRC, sb, { filename: 'ground.js' });          // the page loads ground.js first
  vm.runInContext(inline, sb, { filename: 'index-inline.js' });
  el('doi-input').value = input;
  await el('doi-btn').onclick();
  return { out: el('verify-result').innerHTML, calls };
}
const flagged = (h) => /label l-unverified">RETRACTED</.test(h) && /has been retracted/.test(h);
const DOI = '10.1234/test.2019.1';

(async () => {
  console.log('— shared detection —');
  ok('single box has no private copy of the prefix regex', !/RETR_RE/.test(html));
  ok('single box reuses ground.js helpers', /isRetractedTitle\(/.test(inline) && /crossrefRetractionUpdates\(/.test(inline) && /openalexWork\(/.test(inline));

  console.log('— Crossref updated-by —');
  {
    const r = await run(DOI, async (u) => u.includes('crossref') ? crossref('A Perfectly Normal Title', [{ type: 'retraction', DOI: '10.1234/notice', label: 'Retraction', source: 'retraction-watch' }]) : resp(404, {}));
    ok('updated-by retraction -> RETRACTED', flagged(r.out), r.out);
    ok('still labelled CITED with the same copy', /label l-cited">CITED</.test(r.out) && /Source exists\./.test(r.out));
    ok('no OpenAlex request needed once Crossref flags it', !r.calls.some(c => c.includes('openalex')), r.calls.join(' '));
    const w = await run(DOI, async (u) => u.includes('crossref') ? crossref('Another Title', [{ type: 'withdrawal' }]) : resp(404, {}));
    ok('updated-by withdrawal -> RETRACTED', flagged(w.out), w.out);
    const rm = await run(DOI, async (u) => u.includes('crossref') ? crossref('Another Title', [{ type: 'removal' }]) : resp(404, {}));
    ok('updated-by removal -> RETRACTED', flagged(rm.out), rm.out);
    const c = await run(DOI, async (u) => u.includes('crossref') ? crossref('A Corrected Paper', [{ type: 'correction' }, { type: 'expression_of_concern' }]) : u.includes('openalex') ? openalex(false) : resp(404, {}));
    ok('correction / expression of concern only -> not RETRACTED', !flagged(c.out) && /CITED/.test(c.out), c.out);
  }

  console.log('— OpenAlex is_retracted fallback —');
  {
    const r = await run(DOI, async (u) => u.includes('crossref') ? crossref('A Perfectly Normal Title') : u.includes('openalex') ? openalex(true) : resp(404, {}));
    ok('Crossref no signal + OpenAlex is_retracted -> RETRACTED', flagged(r.out), r.out);
    ok('OpenAlex asked for this DOI', r.calls.some(c => c.includes('api.openalex.org/works/doi:') && c.includes(encodeURIComponent(DOI))), r.calls.join(' '));
    const d = await run(DOI, async (u) => u.includes('crossref') ? resp(404, {}) : u.includes('datacite') ? resp(200, { data: { attributes: { titles: [{ title: 'A Dataset' }], creators: [{ name: 'X' }], publisher: 'P', publicationYear: 2020 } } }) : u.includes('openalex') ? openalex(true) : resp(404, {}));
    ok('record found only at DataCite + OpenAlex is_retracted -> RETRACTED', flagged(d.out), d.out);
    const f = await run(DOI, async (u) => u.includes('crossref') ? crossref('A Perfectly Normal Title') : u.includes('openalex') ? resp(500, {}) : resp(404, {}));
    ok('OpenAlex failure is no signal: still CITED, not RETRACTED, no error shown', !flagged(f.out) && /CITED/.test(f.out) && !/RATE_LIMITED/.test(f.out), f.out);
    const n = await run(DOI, async (u) => u.includes('crossref') ? crossref('A Perfectly Normal Title') : u.includes('openalex') ? resp(404, {}) : resp(404, {}));
    ok('OpenAlex has no record: still CITED, not RETRACTED', !flagged(n.out) && /CITED/.test(n.out), n.out);
    const m = await run(DOI, async () => resp(404, {}));
    ok('nothing found anywhere: ID_NOT_FOUND unchanged', /ID_NOT_FOUND/.test(m.out), m.out);
  }

  console.log('— title prefix —');
  for (const t of ['RETRACTED: A Normal Title', 'Retracted: A Normal Title', 'WITHDRAWN: A Normal Title', 'RETRACTED ARTICLE: A Normal Title']) {
    const r = await run(DOI, async (u) => u.includes('crossref') ? crossref(t) : resp(404, {}));
    ok('prefix "' + t.split(':')[0] + ':" -> RETRACTED', flagged(r.out), r.out);
  }
  {
    const r = await run(DOI, async (u) => u.includes('crossref') ? crossref('The Retracted Paper Problem: a survey') : u.includes('openalex') ? openalex(false) : resp(404, {}));
    ok('"retracted" inside a title is not a prefix match', !flagged(r.out), r.out);
  }

  console.log('— clean record —');
  {
    const r = await run(DOI, async (u) => u.includes('crossref') ? crossref('A Perfectly Normal Title') : u.includes('openalex') ? openalex(false) : resp(404, {}));
    ok('clean record -> no RETRACTED warning', !flagged(r.out) && !/RETRACTED/.test(r.out), r.out);
    ok('clean record keeps the existing CITED copy', /label l-cited">CITED</.test(r.out) && /Source exists\./.test(r.out) && /A Perfectly Normal Title/.test(r.out));
    ok('clean record: OpenAlex was consulted', r.calls.some(c => c.includes('openalex')));
  }

  console.log('— cache —');
  ok('service worker cache is v45 or later', /veripaper-v(4[5-9]|[5-9]\d)/.test(fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8')));
  done();
})();
