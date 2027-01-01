/* VerifyCites papers: two leftover false positives.
 *  1. A DOI, arXiv ID or URL broken by a PDF line wrap is rejoined, and only
 *     the identifier token of the next line is joined (Hendler [10], Oliner [17]).
 *  2. A title-cased BibTeX title containing "and" is not mistaken for an
 *     author list, so the venue/booktitle is not reported as the title
 *     (liu2024formalizing). Full-name author lists are still recognised.
 * Run: node papers/tests/linebreak_bibtitle.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { makeSandbox, harness } = require('./_sandbox.js');
const { ok, done } = harness();

(async () => {
  const sb = makeSandbox();
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'bibtex.js'), 'utf8'), sb, { filename: 'bibtex.js' });
  const { parseReferences, vpRejoinBrokenIdentifiers, vpParseReference, bibToDraft } = sb;

  console.log('-- DOI / URL line breaks --');
  const refs = [
    'References',
    '10. Hendler, D., Kels, S., Rubin, A.: Detecting malicious PowerShell commands using',
    'deep neural networks. In: Proceedings of the 2018 on Asia Conference on Computer',
    'and Communications Security. pp. 187-197 (2018). https://doi.org/10.1145/',
    '3196494.3196511',
    '11. Herath, J.D., Yang, P., Yan, G.: Real-Time evasion attacks. In: CODASPY. pp. 29-40 (2021). https://doi.org/10.1145/3422337.3447833',
    '14. Liu, F.T., Ting, K.M., Zhou, Z.H.: Isolation forest. In: ICDM. pp. 413-422 (2008). https://doi.org/10.',
    '1109/icdm.2008.17',
    '17. Oliner, A., Stearley, J.: What supercomputers say: A study of five system logs.',
    'In: DSN. pp. 575-584 (2007). https://doi.org/10.1109/dsn.2007.',
    '103',
    '18. Open Threat Research Forge: OTRF/Security-Datasets. https://github.com/OTRF/Security-Datasets (2023).',
    '23. Wilson, E.B.: Probable inference. JASA 22, 209-212 (1927). https:',
    '//doi.org/10.1080/01621459.1927.10502953',
    '26. Zhu, J., He, S.: Loghub. In: ISSRE. pp. 355-366 (2023). https://doi.',
    'org/10.1109/issre59848.2023.00071',
    '27. Doe, J.: A paper with an arXiv id. arXiv:2310.',
    '12815 (2023).',
    '28. Roe, R.: A complete DOI followed by prose. doi:10.1000/xyz123',
    'Some following words that must stay separate.',
    '29. Poe, P.: A DOI ending a line before the next entry. doi:10.1000/abc456',
    '30. Next, N.: Next entry title. Journal (2020).',
  ].join('\n');
  const rm = parseReferences(refs);
  const doi = k => rm.numeric[k] && rm.numeric[k].doi;
  ok('Hendler [10]: DOI split after the slash is rejoined', doi('10') === '10.1145/3196494.3196511', String(doi('10')));
  ok('Oliner [17]: DOI split after a dot is rejoined', doi('17') === '10.1109/dsn.2007.103', String(doi('17')));
  ok('[14]: DOI split after "10." is rejoined', doi('14') === '10.1109/icdm.2008.17', String(doi('14')));
  ok('[23]: "https:" / "//doi.org/..." is rejoined', doi('23') === '10.1080/01621459.1927.10502953', String(doi('23')));
  ok('[26]: "https://doi." / "org/..." is rejoined', doi('26') === '10.1109/issre59848.2023.00071', String(doi('26')));
  ok('[27]: arXiv id split after the dot is rejoined', rm.numeric['27'] && rm.numeric['27'].arxiv_id === '2310.12815', rm.numeric['27'] && String(rm.numeric['27'].arxiv_id));
  ok('[11] unchanged', doi('11') === '10.1145/3422337.3447833', String(doi('11')));
  ok('following words are not glued onto a complete DOI', rm.numeric['28'] && /10\.1000\/xyz123 Some following words/.test(rm.numeric['28'].raw), rm.numeric['28'] && rm.numeric['28'].raw);
  ok('the next numbered entry is not glued onto a DOI', doi('29') === '10.1000/abc456' && !!rm.numeric['30'], String(doi('29')) + ' / ' + !!rm.numeric['30']);
  ok('[18] stays its own entry', !!rm.numeric['18']);
  const url = vpRejoinBrokenIdentifiers('See https://www.usenix.org/conference/usenixsecurity22/\npresentation/arp for details');
  ok('URL split after a slash is rejoined', /usenixsecurity22\/presentation\/arp/.test(url) && !/arp for/.test(url), url);
  const prose = vpRejoinBrokenIdentifiers('The results are shown in Table 2.\n3. Next section starts here');
  ok('ordinary lines are not joined', prose.split('\n').length === 2, prose);

  console.log('-- BibTeX title vs venue --');
  const bib = [
    '@inproceedings{liu2024formalizing,',
    '  author = {Yupei Liu and Yuqi Jia and Runpeng Geng and Jinyuan Jia and Neil Zhenqiang Gong},',
    '  title = {Formalizing and Benchmarking Prompt Injection Attacks and Defenses},',
    '  booktitle = {33rd USENIX Security Symposium (USENIX Security 24)},',
    '  year = {2024}',
    '}',
    '@inproceedings{liu2024formalizingarxiv,',
    '  author = {Yupei Liu and Yuqi Jia and Runpeng Geng and Jinyuan Jia and Neil Zhenqiang Gong},',
    '  title = {Formalizing and Benchmarking Prompt Injection Attacks and Defenses},',
    '  booktitle = {33rd USENIX Security Symposium (USENIX Security 24)},',
    '  year = {2024},',
    '  doi = {10.48550/arXiv.2310.12815}',
    '}',
    '@inproceedings{hendler2018powershell,',
    '  author = {D. Hendler and S. Kels and A. Rubin},',
    '  title = {Detecting Malicious PowerShell Commands using Deep Neural Networks},',
    '  booktitle = {Proceedings of the 2018 on Asia Conference on Computer and Communications Security},',
    '  year = {2018}',
    '}',
  ].join('\n');
  const d = bibToDraft(bib);
  const rm2 = parseReferences(d.draft);
  for (const k of ['liu2024formalizing', 'liu2024formalizingarxiv']) {
    const p = vpParseReference(rm2.citekey[k].raw);
    ok(k + ': title is the title, not the booktitle', p.title === 'Formalizing and Benchmarking Prompt Injection Attacks and Defenses', p.title);
    ok(k + ': authors parsed', p.authors.join(',') === 'Liu,Jia,Geng,Jia,Gong', JSON.stringify(p.authors));
  }
  const ph = vpParseReference(rm2.citekey['hendler2018powershell'].raw);
  ok('hendler2018powershell: title is the title', ph.title === 'Detecting Malicious PowerShell Commands using Deep Neural Networks', ph.title);
  const mistral = vpParseReference('Albert Q. Marlow, Alexander Sabre, Devendra Singh Chaplin, Diego de las Casas, and William El Sayed. Mistral 7B. arXiv preprint arXiv:2310.06825, 2023.');
  ok('full-name author list is still not taken as the title', mistral.title === 'Mistral 7B', mistral.title);
  done();
})().catch(e => { console.error(e); process.exit(1); });
