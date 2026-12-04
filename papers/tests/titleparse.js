/* Reference title parsing (agent-hq #139): the title taken from a pasted
 * reference must be the title, not the venue or a preprint label. No network.
 * Run: node tests/titleparse.js */
'use strict';
const { makeSandbox, harness } = require('./_sandbox.js');
const { ok, done } = harness();
const sb = makeSandbox();
const parse = (s) => sb.vpParseReference(s);

console.log('— ACL-style "Title. In Editors (eds.), Venue" —');
{
  const ref = 'Roi Cohen, Mor Geva, Jonathan Berant, and Amir Globerson. Crawling the internal knowledgebase of language models. ' +
    'In Andreas Vlachos and Isabelle Augenstein (eds.), Findings of the Association for Computational Linguistics: EACL 2023, ' +
    'pp. 1856-1869, Dubrovnik, Croatia, May 2023. Association for Computational Linguistics';
  const p = parse(ref);
  ok('eds. venue is not the title', p.title === 'Crawling the internal knowledgebase of language models', p.title);
  ok('authors still parsed', p.authors[0] === 'Cohen' && p.year === 2023, JSON.stringify(p.authors) + ' ' + p.year);
  ok('title matches the registry record', sb.vpCompareTitle(p.title, 'Crawling the Internal Knowledge-Base of Language Models').status !== 'mismatch');

  const p2 = parse('Stephanie Lin, Jacob Hilton, and Owain Evans. TruthfulQA: Measuring how models mimic human falsehoods. ' +
    'In Smaranda Muresan, Preslav Nakov, and Aline Villavicencio (eds.), Proceedings of the 60th Annual Meeting of the Association ' +
    'for Computational Linguistics (Volume 1: Long Papers), pp. 3214-3252, Dublin, Ireland, May 2022. Association for Computational Linguistics.');
  ok('title with a colon, eds. venue', p2.title === 'TruthfulQA: Measuring how models mimic human falsehoods', p2.title);

  const p3 = parse('Kim, J. (2020). Learning to rank with noisy labels. In A. Smith & B. Jones (Eds.), Advances in Ranking Research (pp. 10-20). Springer.');
  ok('APA "(Eds.)" book chapter', p3.title === 'Learning to rank with noisy labels', p3.title);
}

console.log('— "In: Proceedings of ..." —');
{
  const p = parse('Jane Doe and John Roe. A collaborative system for text corpora annotation. In: Proceedings of the International Conference on Recent Advances in Natural Language Processing (RANLP 2019). Varna, Bulgaria: INCOMA Ltd., Sept. 2019, pp. 711-719.');
  ok('"In:" venue is not the title', p.title === 'A collaborative system for text corpora annotation', p.title);
}

console.log('— "arXiv preprint" / preprint labels —');
{
  const p = parse('Jiang, A., Sablayrolles, A., et al. (2023). Mistral 7B. arXiv preprint arXiv:2310.06825. https://arxiv.org/abs/2310.06825');
  ok('arXiv preprint is not the title', p.title === 'Mistral 7B', p.title);
  ok('year and authors kept', p.year === 2023 && p.authors[0] === 'Jiang', p.year + ' ' + JSON.stringify(p.authors));

  const q = parse('Yang, A., Yang, B., Zhang, B., Hui, B., Zheng, B., Yu, B., Li, C., Liu, D., Huang, F., Wei, H., Lin, H., & al., et. (2025). Qwen2.5 Technical Report. arXiv preprint arXiv:2412.15115. https://doi.org/10.48550/arXiv.2412.15115');
  ok('garbled "& al., et." and arXiv preprint', q.title === 'Qwen2.5 Technical Report', q.title);

  const r = parse('Ashwin K Vijayakumar, Michael Cogswell, and Dhruv Batra. Diverse beam search: Decoding diverse solutions from neural sequence models. arXiv, 1610.02424, 2018');
  ok('"arXiv, <id>, <year>" is not part of the title', r.title === 'Diverse beam search: Decoding diverse solutions from neural sequence models', r.title);

  const s = parse('Smith, J. and Lee, K. (2021). Sparse attention for long documents. CoRR, abs/2101.00001.');
  ok('CoRR label is not the title', s.title === 'Sparse attention for long documents', s.title);

  const t = parse('Brown, T. (2020). Language models are few-shot learners. bioRxiv preprint.');
  ok('bioRxiv preprint label is not the title', t.title === 'Language models are few-shot learners', t.title);
}

console.log('— missing space after the author-list period —');
{
  const p = parse('Richard Socher, Eric H. Huang, Jeffrey Pennin, Christopher D. Manning, and Andrew Y. Ng.Dynamic pooling and unfolding recursive autoencoders for paraphrase detection. In Advances in Neural Information Processing Systems (NeurIPS), volume 24, pp. 801-809, 2011');
  ok('"Ng.Dynamic" does not glue the last author onto the title', p.title === 'Dynamic pooling and unfolding recursive autoencoders for paraphrase detection', p.title);
  const q = parse('Smith, J. (2020). Deep learning for e.g.Foo problems and more. Journal of X, 1(2).');
  ok('abbreviation dots inside a title are not split', /Deep learning/.test(q.title), q.title);
}

console.log('— long author list —');
{
  const names = [];
  for (let i = 0; i < 45; i++) names.push('Firstname' + String.fromCharCode(65 + (i % 26)) + ' Surname' + String.fromCharCode(65 + (i % 26)) + String.fromCharCode(97 + (i % 20)));
  const ref = names.join(', ') + ', and Last Person. The capacity for moral self-correction in large language models. arXiv, 2302.07459, 2023';
  ok('reference is long enough to exercise the window', ref.length > 800, String(ref.length));
  const p = parse(ref);
  ok('title found after a very long author list', p.title === 'The capacity for moral self-correction in large language models', p.title);
  ok('guessEntryTitle agrees', sb.guessEntryTitle(ref) === p.title, sb.guessEntryTitle(ref));
}

console.log('— author particle inside a name —');
{
  const a = sb.vpParseCitedAuthors('Ganguli, D., Amanda Askell, Nicholas Schiefer, and Jared Kaplan.');
  ok('"da" inside "Amanda" is not a surname particle', !a.some(x => /^da\b/.test(x)), JSON.stringify(a));
  const b = sb.vpParseCitedAuthors('van der Berg, J., and de la Cruz, M.');
  ok('real particles still parsed', b[0] === 'van der Berg' || b[0] === 'der Berg', JSON.stringify(b));
}

console.log('— titles that must not change —');
{
  const a = parse('Smith, J. (2020). In search of lost time. Journal of Memory Studies, 1(2), 3-9.');
  ok('title that starts with "In" is kept', a.title === 'In search of lost time', a.title);
  const b = parse('Vaswani, A., Shazeer, N., Parmar, N., Uszkoreit, J., Jones, L., Gomez, A. N., Kaiser, L., & Polosukhin, I. (2017). Attention is all you need. Advances in Neural Information Processing Systems, 30.');
  ok('plain journal-style reference unchanged', b.title === 'Attention is all you need' && b.year === 2017, b.title);
  const c = parse('Devlin, J., Chang, M., Lee, K., Toutanova, K. (2019). BERT: Pre-training of deep bidirectional transformers for language understanding. In Proceedings of NAACL-HLT, pp. 4171-4186.');
  ok('"In Proceedings of" venue is cut off', c.title === 'BERT: Pre-training of deep bidirectional transformers for language understanding', c.title);
}

console.log('— comparison no longer reports a detail mismatch for these formats —');
{
  const rec = { title: 'Crawling the Internal Knowledge-Base of Language Models', authors: ['Roi Cohen', 'Mor Geva', 'Jonathan Berant', 'Amir Globerson'], year: 2023 };
  const cmp = sb.vpCompareFields(parse('Roi Cohen, Mor Geva, Jonathan Berant, and Amir Globerson. Crawling the internal knowledgebase of language models. In Andreas Vlachos and Isabelle Augenstein (eds.), Findings of the Association for Computational Linguistics: EACL 2023, pp. 1856-1869, Dubrovnik, Croatia, May 2023.'), rec);
  ok('eds. reference compares clean', cmp.detailsMismatch === false, cmp.line);
  const rec2 = { title: 'Mistral 7B', authors: ['Albert Q. Jiang', 'Alexandre Sablayrolles'], year: 2023 };
  const cmp2 = sb.vpCompareFields(parse('Jiang, A., Sablayrolles, A., et al. (2023). Mistral 7B. arXiv preprint arXiv:2310.06825.'), rec2);
  ok('arXiv preprint reference compares clean', cmp2.detailsMismatch === false, cmp2.line);
  const cmp3 = sb.vpCompareFields(parse('Jiang, A., Sablayrolles, A., et al. (2023). Mistral 7B. arXiv preprint arXiv:2310.06825.'), { title: 'A Completely Different Paper About Graphs', authors: ['Albert Q. Jiang'], year: 2023 });
  ok('a genuinely different title is still a mismatch', cmp3.title.status === 'mismatch', cmp3.line);
}
done();
