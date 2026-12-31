/* VerifyCites papers: false-positive regressions (BEC-81 style cases).
 *  1. SPECIFIC-NOT-IN-ABSTRACT / POSSIBLE-MISATTRIBUTION read the clause
 *     attached to one citation marker, not the whole paragraph; running
 *     headers, section numbers, venue names and Unicode code points are not
 *     claim specifics; confidence levels and the citing paper's own results
 *     are informational. Real misattribution is still flagged.
 *  2. Registry author lists are no longer cut to 8 names; a registry record
 *     that lists fewer authors, all matching in order, is labeled a
 *     truncated registry record, not a partial match.
 *  3. A +/-1 year difference between an arXiv/preprint record and the venue
 *     version is labeled a preprint/published year difference, not an error.
 * Mocked network, no network access. Run: node papers/tests/falsepos.js */
'use strict';
const { makeSandbox, harness } = require('./_sandbox.js');
const { ok, done } = harness();

const J = (obj) => ({ status: 200, ok: true, headers: { get: () => null }, json: async () => obj });
const MISS = { status: 404, ok: false, headers: { get: () => null }, json: async () => ({}) };

/* Registry fixture keyed by DOI. */
const RECORDS = {
  '10.1000/victim': { title: 'A Study of Contrastive Methods', authors: [['J', 'Jones']], abstract: 'We study contrastive methods for representation learning at scale.' },
  '10.1000/loganomaly': { title: 'LogAnomaly: Unsupervised Detection of Sequential and Quantitative Anomalies in Unstructured Logs',
    authors: [['Weibin', 'Meng'], ['Ying', 'Liu'], ['Yichen', 'Zhu'], ['Shenglin', 'Zhang'], ['Dan', 'Pei'], ['Yuqing', 'Liu'], ['Yihao', 'Chen'], ['Ruizhi', 'Zhang'], ['Shimin', 'Tao'], ['Pei', 'Sun'], ['Rong', 'Zhou']],
    venue: 'IJCAI', year: 2019 },
  '10.1000/judging': { title: 'Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena',
    authors: [['Lianmin', 'Zheng'], ['Wei-Lin', 'Chiang'], ['Ying', 'Sheng'], ['Siyuan', 'Zhuang'], ['Zhanghao', 'Wu'], ['Yonghao', 'Zhuang'], ['Zi', 'Lin'], ['Zhuohan', 'Li'], ['Dacheng', 'Li'], ['Eric', 'Xing'], ['Hao', 'Zhang'], ['Joseph', 'Gonzalez'], ['Ion', 'Stoica']],
    venue: 'NeurIPS', year: 2023 },
  '10.48550/arxiv.2310.12815': { title: 'Formalizing and Benchmarking Prompt Injection Attacks and Defenses',
    authors: [['Yupei', 'Liu'], ['Yuqi', 'Jia'], ['Runpeng', 'Geng'], ['Jinyuan', 'Jia'], ['Neil Zhenqiang', 'Gong']], venue: 'arXiv', year: 2023, datacite: true },
};
function fetchImpl(judgeVerdict, chainRefs) {
  return async (url, init) => {
    if (url.includes('openrouter.ai')) return J({ choices: [{ message: { content: 'VERDICT: ' + judgeVerdict + '\nREASON: Mocked judge.' } }] });
    if (url.includes('api.openalex.org/works/https')) return J({ referenced_works: ['https://openalex.org/W111'] });
    if (url.includes('api.openalex.org/works?')) return J({ results: chainRefs || [] });
    const m = /(?:crossref\.org\/works|datacite\.org\/dois)\/([^?#]+)/.exec(url);
    if (m) {
      const doi = decodeURIComponent(m[1]).toLowerCase();
      const r = RECORDS[doi];
      if (!r) return MISS;
      if (url.includes('datacite')) {
        if (!r.datacite) return MISS;
        return J({ data: { attributes: { titles: [{ title: r.title }], creators: r.authors.map(a => ({ name: a[0] + ' ' + a[1] })),
          publisher: 'arXiv', publicationYear: r.year, descriptions: [] } } });
      }
      if (r.datacite) return MISS;
      return J({ message: { title: [r.title], author: r.authors.map(a => ({ given: a[0], family: a[1] })),
        'container-title': [r.venue || 'Proc X'], DOI: doi, issued: { 'date-parts': [[r.year || 2020]] },
        abstract: r.abstract ? '<jats:p>' + r.abstract + '</jats:p>' : undefined } });
    }
    if (url.includes('semanticscholar.org')) {
      return J({ abstract: 'We study contrastive methods for representation learning at scale.' });
    }
    return MISS;
  };
}
const mk = (judge, chain) => makeSandbox(fetchImpl(judge || 'SUPPORTED', chain));

(async () => {
  const sb = mk();

  console.log('— 1a. claim scope: one marker, its own clause —');
  {
    const para = 'Production SOCs run signature engines such as Sigma [20] in parallel with unsupervised log anomaly detectors such as PCA [25], LogCluster [14], DeepLog [6], and LogAnomaly [17].';
    const s20 = sb.vpClaimScope(para, '[20]', '20', 'numeric');
    ok('[20] scope does not include PCA from the next citation', !/PCA/.test(s20) && /Sigma/.test(s20), s20);
    const s14 = sb.vpClaimScope(para, '[14]', '14', 'numeric');
    ok('[14] scope is its own list item', /LogCluster/.test(s14) && !/PCA|DeepLog|Sigma/.test(s14), s14);
    const grp = 'Prior work studied adversarial evasion attacks on deep-learning log AD [11,15] and defenses [24].';
    const s11 = sb.vpClaimScope(grp, '[11]', '11', 'numeric');
    ok('grouped marker [11,15] is located for id 11', /log AD \[11,15\]/.test(s11) && !/defenses/.test(s11), s11);
    const tail = 'We use them on benchmark corpora [26] where Drain-based neural AD models are standard [6,16,12]; we do not claim obfuscation occurs in HPC jobs.';
    const s26 = sb.vpClaimScope(tail, '[26]', '26', 'numeric');
    ok('text after the marker that leads to the next marker is not borrowed', !/HPC/.test(s26), s26);
    const guide = 'Following ML-for-security methodology guidelines [1,21], train and test splits are disjoint (BGL testing uses the later portion).';
    ok('a comma right after the marker ends its clause', !/BGL/.test(sb.vpClaimScope(guide, '[1]', '1', 'numeric')), sb.vpClaimScope(guide, '[1]', '1', 'numeric'));
  }

  console.log('— 1b. PDF running headers and numbered headings —');
  {
    const txt = 'Intro text here [1].\n\f2\n[Authors TBD]\n\nMore text [2].\n\fCross-Paradigm Coupling in SOC Pipelines\n\nNext [3].\n\f4\n[Authors TBD]\n\nAgain [4].\n\fCross-Paradigm Coupling in SOC Pipelines\n\nLast [5].\n\fCross-Paradigm Coupling in SOC Pipelines\n\n## References\n\n[1] A. 2020.\n';
    const stripped = sb.vpStripRunningHeaders(txt);
    ok('repeated running header removed', !/Cross-Paradigm/.test(stripped), stripped);
    ok('[Authors TBD] header removed', !/Authors TBD/.test(stripped), stripped);
    ok('body text kept', /Intro text here \[1\]/.test(stripped) && /Last \[5\]/.test(stripped));
    ok('a DOI tail on its own line is not dropped as a page number', /dsn\.2007\.\n103/.test(sb.vpStripRunningHeaders('doi 10.1109/dsn.2007.\n103\n18. Next entry')));
    ok('numbered section heading does not start a reference block in the body',
      sb.vpIsReferenceLineStart('4. Leak-Free Protocol, Rule-Failure Taxonomy, and DoS Bounds.') === false);
    ok('numbered reference entry still recognised in the body',
      sb.vpIsReferenceLineStart('4. Boucher, N., Shumailov, I.: Bad characters. IEEE S&P (2022).') === true);
    ok('numbered corporate entry recognised inside the reference list',
      sb.vpIsReferenceLineStart('18. Open Threat Research Forge: OTRF/Security-Datasets', true) === true);
    const split = sb.splitSentences('Pipelines first parse logs with Drain [9] and model sequences (DeepLog [6], LogAnomaly [16]). Prior work studied evasion of SIEM rules [22].');
    ok('sentence end before a closing parenthesis splits sentences', split.length === 2, JSON.stringify(split));
  }

  console.log('— 1c. specifics: section numbers, code points, venue names, inserted quotes —');
  {
    const sp = (t) => JSON.stringify(sb.extractSpecifics(t));
    ok('section number 2.1 is not a specific', sb.extractSpecifics('2 Background 2.1 Dual-Paradigm SOC Pipelines [9].').every(x => x !== '2.1'), sp('2.1 Dual-Paradigm'));
    ok('Unicode code point U+200B is not a specific', !sb.extractSpecifics('zero-width characters (U+200B--U+200D) [4]').some(x => /200B/.test(x)), sp('U+200B'));
    ok('venue names IEEE / USENIX / ACSAC are not specifics', sb.extractSpecifics('Published at IEEE S&P, USENIX Security and ACSAC [3].').length === 0, sp('IEEE USENIX ACSAC'));
    ok('inserted quotes inside a word do not yield a quoted phrase', !sb.extractSpecifics('asymmetric substring quoting "po"wer"sh"ell [4]').includes('wer'), sp('"po"wer"sh"ell'));
    ok('a real quoted phrase is still extracted', sb.extractSpecifics('We use "exact quoted phrase" here.').includes('exact quoted phrase'));
    ok('a real percentage is still a specific', sb.extractSpecifics('Our method cuts error by 37.5%.').includes('37.5%'));
    ok('record title counts as part of the record', sb.specificsMissingFromAbstract('evasion of SIEM rules [22]', 'Security systems collect events.', 'Detecting Evasions of SIEM Rules').length === 0);
  }

  console.log('— 1d. end to end: paragraph no longer flags; real cases still flagged —');
  {
    const s1 = mk('SUPPORTED', []);
    const draft = 'We compare PCA baselines [1] with contrastive methods [2].\n\n## References\n\n[1] Jones, J. A Study of Contrastive Methods. 2020. doi:10.1000/victim\n\n[2] Jones, J. A Study of Contrastive Methods. 2020. doi:10.1000/victim\n';
    const ev = await s1.groundDraft(draft, {}, null);
    ok('the citation whose own clause has no missing specific is not flagged', !/SPECIFIC-NOT-IN-ABSTRACT|POSSIBLE-MISATTRIBUTION/.test(ev[1].label), JSON.stringify(ev.map(e => e.label)));
    ok('PCA attached to [1] is still checked for [1]', /SPECIFIC-NOT-IN-ABSTRACT/.test(ev[0].label), JSON.stringify(ev.map(e => e.label)));

    const s2 = mk('SUPPORTED', [{ title: 'Contrastive Pretraining at Scale', doi: '10.1000/origin' }]);
    const ev2 = await s2.groundDraft('The "contrastive pretraining" method reaches 95.2% accuracy [doi:10.1000/victim].', { apiKey: 'k' }, null);
    ok('real misattribution still tagged POSSIBLE-MISATTRIBUTION', ev2[0].label.includes('[POSSIBLE-MISATTRIBUTION]'), ev2[0].label);

    const s3 = mk('SUPPORTED', []);
    const ev3 = await s3.groundDraft('Our method cuts error by 37.5% [doi:10.1000/victim].', { apiKey: 'k' }, null);
    ok('real thin support still tagged SPECIFIC-NOT-IN-ABSTRACT', ev3[0].label.includes('[SPECIFIC-NOT-IN-ABSTRACT]'), ev3[0].label);

    const s4 = mk('SUPPORTED', []);
    const ev4 = await s4.groundDraft('We use Wilson 95% confidence intervals [doi:10.1000/victim].', { apiKey: 'k' }, null);
    ok('confidence level is informational, not flagged', !/SPECIFIC-NOT-IN-ABSTRACT/.test(ev4[0].label) && /Informational: 95%/.test(ev4[0].note), ev4[0].label + ' | ' + ev4[0].note);
  }

  console.log('— 2. author lists —');
  {
    const loganomaly = ['Meng', 'Liu', 'Zhu', 'Zhang', 'Pei', 'Liu', 'Chen', 'Zhang', 'Tao', 'Sun', 'Zhou'];
    const rec = await sb.verifyDoi('10.1000/loganomaly');
    ok('Crossref author list is not cut to 8', rec.authors.length === 11, String(rec.authors.length));
    const c = sb.vpCompareAuthors(loganomaly, rec.authors);
    ok('LogAnomaly 11 cited vs 11 record authors: match', c.status === 'match', c.label);

    const judging = ['Zheng', 'Chiang', 'Sheng', 'Zhuang', 'Wu', 'Zhuang', 'Lin', 'Li', 'Li', 'Xing', 'Zhang', 'Gonzalez', 'Stoica'];
    const rec2 = await sb.verifyDoi('10.1000/judging');
    const c2 = sb.vpCompareAuthors(judging, rec2.authors);
    ok('Judging LLM-as-a-Judge 13 authors: match (was partial 7 of 11)', c2.status === 'match', c2.label);

    const cited = ['Zheng', 'Chiang', 'Sheng', 'Zhuang', 'Wu', 'Zhuang', 'Lin', 'Li', 'Li', 'Xing', 'Zhang'];
    const trunc = sb.vpCompareAuthors(cited, rec2.authors.slice(0, 7));
    ok('registry record with fewer authors, all matching in order: match, labeled truncated registry record',
      trunc.status === 'match' && /truncated registry record/.test(trunc.label), trunc.label);
    const truncBad = sb.vpCompareAuthors(cited, ['Chiang, W.', 'Zheng, L.', 'Sheng, Y.', 'Zhuang, S.']);
    ok('fewer record authors out of order is not called truncated', !/truncated registry record/.test(truncBad.label), truncBad.label);
    const wrong = sb.vpCompareAuthors(['Lu', 'Zhang', 'Li', 'Zhang'], ['Yamei Ju', 'Guoliang Wei', 'Wangyan Li']);
    ok('real wrong authors still mismatch', wrong.status === 'mismatch', wrong.label);
  }

  console.log('— 3. preprint vs published year —');
  {
    const cited = sb.vpParseReference('[@liu2024formalizing] Liu, Y., Jia, Y., Geng, R., Jia, J., Gong, N. Z. Formalizing and Benchmarking Prompt Injection Attacks and Defenses. 33rd USENIX Security Symposium, 2024. doi:10.48550/arXiv.2310.12815');
    const f = sb.vpCompareFields(cited, { title: 'Formalizing and Benchmarking Prompt Injection Attacks and Defenses', authors: ['Liu, Yupei', 'Jia, Yuqi'], venue: 'arXiv', year: 2023, doi: '10.48550/arXiv.2310.12815' });
    ok('2024 venue vs 2023 arXiv: preprint/published year difference', f.year.status === 'off-by-1' && /preprint\/published year difference/.test(f.year.label) && /not an error/.test(f.year.label), f.year.label);
    ok('year difference is not a year mismatch', f.year.status === 'off-by-1', f.line);
    ok('truncated author record in the same comparison is labeled, not a mismatch', f.authors.status === 'match' && /truncated registry record/.test(f.authors.label), f.authors.label);
    const g = sb.vpCompareFields(sb.vpParseReference('[1] Smith, J. A paper title here. Journal of Things, 2020.'), { title: 'A paper title here', authors: ['Smith, J.'], venue: 'Journal of Things', year: 2019 });
    ok('off by 1 without a preprint signal is still allowed and says not an error', g.year.status === 'off-by-1' && /not an error/.test(g.year.label) && g.detailsMismatch === false, g.year.label);
    const h = sb.vpCompareFields(sb.vpParseReference('[1] Smith, J. A paper title here. arXiv preprint, 2020.'), { title: 'A paper title here', authors: ['Smith, J.'], venue: 'Journal', year: 2017 });
    ok('a gap of more than 1 year is still a mismatch', h.year.status === 'mismatch' && h.detailsMismatch === true, h.year.label);
  }

  done();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
