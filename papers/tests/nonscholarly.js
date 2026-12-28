/* "Not a scholarly source" display category: web pages, software, model cards
 * and standards (base NOT_A_SCHOLARLY_RECORD) get their own category instead of
 * sharing "Cannot be determined" with unresolved references. Every other
 * category mapping must be unchanged. No network.
 * Run: node papers/tests/nonscholarly.js */
'use strict';
const fs = require('fs');
const path = require('path');
const { makeSandbox, harness } = require('./_sandbox');
const { ok, done } = harness();

const mk = (base, label, extra) => Object.assign({ claim: 'x', base, label: label || base, title: '', authors: [], venue: '', year: '', doi: '', arxiv_id: '', note: '' }, extra || {});
const sb = makeSandbox();
const cat = (e) => sb.vpDisplayCategory(e);

console.log('— category mapping —');
ok('NOT_A_SCHOLARLY_RECORD -> nonScholarly', cat(mk('NOT_A_SCHOLARLY_RECORD')) === 'nonScholarly');
ok('UNVERIFIED still cannotDetermine', cat(mk('UNVERIFIED')) === 'cannotDetermine');
ok('ID_NOT_FOUND still notFound', cat(mk('ID_NOT_FOUND')) === 'notFound');
ok('ID_NOT_FOUND_TITLE_FOUND still fieldMismatch', cat(mk('ID_NOT_FOUND_TITLE_FOUND')) === 'fieldMismatch');
ok('INVALID_DOI still fieldMismatch', cat(mk('INVALID_DOI')) === 'fieldMismatch');
ok('RATE_LIMITED still retrievalFailed', cat(mk('RATE_LIMITED')) === 'retrievalFailed');
ok('CITED still matched', cat(mk('CITED')) === 'matched');
ok('CITED with details mismatch still fieldMismatch', cat(mk('CITED', 'CITED', { fieldcmp: { detailsMismatch: true } })) === 'fieldMismatch');
ok('CITED [CHIMERIC] still fieldMismatch', cat(mk('CITED', 'CITED [CHIMERIC:author-mismatch]')) === 'fieldMismatch');
ok('a record-based problem tag wins over the non-scholarly category',
  cat(mk('NOT_A_SCHOLARLY_RECORD', 'NOT_A_SCHOLARLY_RECORD [CHIMERIC:author-mismatch]')) === 'fieldMismatch');

console.log('— engine: only no-record references with web/software/standard text get the label —');
(async () => {
  const noRecord = async () => ({ doi: null, arxiv_id: null, via: 'none', answered: ['openalex'] });
  const run = async (ref) => {
    const s = makeSandbox(async () => ({ ok: false, status: 404 }));
    s.bibliographicLookup = noRecord;
    const ev = await s.groundDraft('Claim [1].\n\n## References\n\n[1] ' + ref + '\n', {}, null);
    return { s, e: ev[0] };
  };
  const web = await run('Wolf, T. Transformers library. https://github.com/huggingface/transformers. 2020.');
  ok('github reference -> nonScholarly', web.e.base === 'NOT_A_SCHOLARLY_RECORD' && web.s.vpDisplayCategory(web.e) === 'nonScholarly', web.e.base);
  const std = await run('NIST SP 800-53 Rev. 5. Security and privacy controls. 2020.');
  ok('standard -> nonScholarly', std.s.vpDisplayCategory(std.e) === 'nonScholarly', std.e.base);
  const bad = await run('Nobody, A. A title no database knows at all. NeurIPS 2020.');
  ok('plain unresolved article reference stays cannotDetermine', bad.s.vpDisplayCategory(bad.e) === 'cannotDetermine', bad.e.base);
  const badId = await run('Nobody, A. A title no database knows. 2020. doi:10.9999/nothing.here');
  ok('unresolved DOI reference stays notFound', badId.s.vpDisplayCategory(badId.e) === 'notFound', badId.e.base);

  const book = await run('Knuth, D. E. The Art of Computer Programming. Addison-Wesley, 1968. ISBN 978-0-201-89683-1.');
  ok('ISBN book -> nonScholarly', book.s.vpDisplayCategory(book.e) === 'nonScholarly', book.e.base);
  const thesis = await run('Doe, J. A study of things. Doctoral dissertation, State University, 2019.');
  ok('dissertation -> nonScholarly', thesis.s.vpDisplayCategory(thesis.e) === 'nonScholarly', thesis.e.base);
  const patent = await run('Smith, A. Widget. U.S. Patent 9,123,456, 2015.');
  ok('patent -> nonScholarly', patent.s.vpDisplayCategory(patent.e) === 'nonScholarly', patent.e.base);

  console.log('— report output —');
  const items = [mk('CITED'), mk('UNVERIFIED'), mk('NOT_A_SCHOLARLY_RECORD'), mk('NOT_A_SCHOLARLY_RECORD'), mk('ID_NOT_FOUND')];
  const html = sb.renderReport(items);
  const m = html.match(/Matched (\d+) · Field mismatch (\d+) · Not found (\d+) · Cannot be determined (\d+) · Retrieval failed (\d+) · Not a scholarly source (\d+)/);
  ok('html category line has the new count', !!m && +m[1] === 1 && +m[3] === 1 && +m[4] === 1 && +m[6] === 2, m && m.slice(1).join(','));
  ok('html per-item category shows the new name', /Category: <b>Not a scholarly source<\/b>/.test(html));
  const md = sb.vpReportMarkdown(items);
  ok('markdown category line has the new count', /Cannot be determined 1 · Retrieval failed 0 · Not a scholarly source 2/.test(md), (md.match(/- Category:.*/) || [''])[0]);
  ok('markdown still lists NOT_A_SCHOLARLY_RECORD', /- NOT_A_SCHOLARLY_RECORD: 2/.test(md));

  console.log('— wording and cache —');
  ok('service worker cache bumped to v43 or later', /veripaper-v(4[3-9]|[5-9]\d)/.test(fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8')));
  done();
})();
