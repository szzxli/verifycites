/* Author comparison and full-name author parsing (agent-hq #175):
 * surnames only, order ignored, only listed names compared. A separate
 * author-mismatch signal fires when the cited first-author surname is
 * absent from the record, or when at least two surnames are compared
 * and fewer than half appear in the record. Placeholder names only.
 * No network. Run: node tests/authorcmp.js */
'use strict';
const { makeSandbox, harness } = require('./_sandbox.js');
const { ok, done } = harness();
const sb = makeSandbox();
const parse = (s) => sb.vpParseReference(s);
const cmp = (cited, rec) => sb.vpCompareAuthors(cited, rec);

console.log('— full-name author list is not the title (Mistral 7B regression) —');
{
  const names = ['Albert Q. Marlow', 'Alexander Sabre', 'Arthur Mendell', 'Chris Bamber',
    'Devendra Singh Chaplin', 'Diego de las Casas', 'Florian Bresson', 'Gianna Lengford',
    'Guillaume Lamprey', 'Lucile Saunier', 'Lélio Renard Lavaud', 'Marie-Anne Lachford',
    'Pierre Stockwell', 'Teven Le Scavo', 'Thibault Lavrin', 'Thomas Waverly', 'Timothée Lacroy',
    'William El Sayed'];
  const ref = names.join(', ').replace(/, ([^,]*)$/, ', and $1') +
    '. Mistral 7B. arXiv preprint arXiv:2310.06825, 2023.';
  const p = parse(ref);
  ok('title is Mistral 7B, not the author string', p.title === 'Mistral 7B', p.title);
  ok('authors parsed from the full-name list', p.authors.length === 18 && p.authors[0] === 'Marlow',
    JSON.stringify(p.authors));
  const rec = { title: 'Mistral 7B', authors: names, year: 2023 };
  const f = sb.vpCompareFields(p, rec);
  ok('matching full-name record gives no author mismatch',
    f.authors.status === 'match' && f.detailsMismatch === false, f.line);
}

console.log('— wrong co-authors are flagged (P3-R55 / P3-R57 patterns) —');
{
  const rec = ['Anna Marlow', 'Brian Sabre', 'Carol Mendell', 'David Bamber'];
  const r55 = cmp(['Marlow', 'Wrongone', 'Wrongtwo', 'Wrongthree'], rec);
  ok('first surname matches but most co-authors wrong: flagged',
    r55.status === 'mismatch' && r55.authorMismatch === true, r55.label);
  const r57 = cmp(['Marlow', 'Wrongone', 'Wrongtwo', 'Wrongthree', 'Sabre'], rec);
  ok('fewer than half of the compared surnames in record: flagged',
    r57.status === 'mismatch' && r57.authorMismatch === true, r57.label);
  const half = cmp(['Marlow', 'Sabre', 'Wrongone', 'Wrongtwo'], rec);
  ok('exactly half in record: not flagged', half.status === 'partial', half.label);
  const f = sb.vpCompareFields(parse('Marlow, A., Wrongone, B., Wrongtwo, C. A study of citation parsing. 2023.'),
    { title: 'A study of citation parsing', authors: rec, year: 2023 });
  ok('author mismatch does not override the title verdict',
    f.title.status === 'match' && f.authors.status === 'mismatch' && f.detailsMismatch === true, f.line);
}

console.log('— first-author surname absent is flagged even when others match —');
{
  const rec = ['Anna Marlow', 'Brian Sabre', 'Carol Mendell'];
  const r = cmp(['Stranger', 'Marlow', 'Sabre'], rec);
  ok('first-author surname absent: flagged', r.status === 'mismatch' && r.authorMismatch === true, r.label);
}

console.log('— truncated and reordered lists are not penalised —');
{
  const rec = ['Anna Marlow', 'Brian Sabre', 'Carol Mendell', 'David Bamber'];
  const et = sb.vpCompareFields(parse('Marlow, A., et al. (2023). A study of citation parsing. arXiv preprint arXiv:2310.06825.'),
    { title: 'A study of citation parsing', authors: rec, year: 2023 });
  ok('et al. list matching on listed names: no flag', et.authors.status === 'match', et.line);
  const shuffled = cmp(['Mendell', 'Marlow', 'Sabre'], rec);
  ok('order-shuffled matching list: no flag', shuffled.status === 'match', shuffled.label);
  const tail = cmp(['Marlow', 'Sabre'], rec);
  ok('listed subset of a longer record list: no flag', tail.status === 'match', tail.label);
}

console.log('— name forms: diacritics, initials, particles —');
{
  const dia = cmp(['Côté', 'Lavaud'], ['Anais Cote', 'Lelio Renard Lavaud']);
  ok('diacritics stripped on both sides: no flag', dia.status === 'match', dia.label);
  const ini = cmp(['Marlow', 'Sabre'], ['Anna Marlow', 'Brian Sabre']);
  ok('initials-only cited surnames vs full record names: no flag', ini.status === 'match', ini.label);
  const recForm = cmp(['Marlow', 'Sabre'], ['Marlow, A.', 'Sabre, B.']);
  ok('record in Lastname, F. form: no flag', recForm.status === 'match', recForm.label);
  const particle = cmp(['van Beethoven'], ['Ludwig van Beethoven']);
  ok('surname particle kept: no flag', particle.status === 'match', particle.label);
}

console.log('— skipped checks —');
{
  const corp = cmp(['Marlow'], ['Example Research Consortium']);
  ok('corporate record author: check skipped', corp.status === 'not-compared', corp.label);
  const corpCited = cmp(['Example Research Consortium'], ['Anna Marlow']);
  ok('corporate cited author: check skipped', corpCited.status === 'not-compared', corpCited.label);
  const noRec = cmp(['Marlow'], []);
  ok('record with no authors: no flag', noRec.status === 'not-compared', noRec.label);
  const noCited = cmp([], ['Anna Marlow']);
  ok('reference names no authors: no flag', noCited.status === 'not-compared', noCited.label);
}

console.log('— truncated registry record and particle surnames —');
{
  const cited17 = ['Marlow', 'Sabre', 'Mendell', 'Bamber', 'Chaplin', 'Casas', 'Bresson',
    'Lengford', 'Lamprey', 'Saunier', 'Lavaud', 'Lachford', 'Stockwell', 'Scavo', 'Lavrin',
    'Waverly', 'Lacroy'];
  const rec8 = cited17.slice(0, 8).map(s => 'A. ' + s);
  const trunc = cmp(cited17, rec8);
  ok('record truncated to 8 vs 17 cited authors: no flag', trunc.status !== 'mismatch', trunc.label);
  const truncBad = cmp(['Wrongfirst'].concat(cited17.slice(1)), rec8);
  ok('truncated record, wrong first author still flags', truncBad.status === 'mismatch', truncBad.label);
  const particle2 = cmp(['Giambattista', 'Heibi'], ['Di Giambattista, Chiara', 'Heibi, I.']);
  ok('particle surname matches on last token: no flag', particle2.status === 'match', particle2.label);
  const particle3 = cmp(['Di Giambattista'], ['Chiara Giambattista']);
  ok('cited particle surname vs bare record surname: no flag', particle3.status === 'match', particle3.label);
}

done();
