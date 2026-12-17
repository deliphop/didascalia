import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitText, balanceLines, tokenize } from '../src/shared/split.js';
import { lineLengths, parseMarkup, stripMarkup, toggleTag, runsToMarkup } from '../src/shared/markup.js';

const titles = (r) => r.items.filter((i) => i.type === 'title').map((i) => i.text);

test('un texte court donne un seul surtitre', () => {
  const r = splitText('Bonjour à tous.', { maxChars: 40, maxLines: 2 });
  assert.deepEqual(titles(r), ['Bonjour à tous.']);
});

test('aucune ligne ne dépasse la limite quand une coupure est possible', () => {
  const text =
    "Il était une fois, dans un royaume lointain, un roi qui avait trois filles. La plus jeune était la plus belle, mais aussi la plus têtue. Un jour, elle décida de partir seule à travers la forêt, malgré les avertissements de son père et de ses sœurs.";
  const r = splitText(text, { maxChars: 40, maxLines: 2, tolerance: 0 });
  for (const t of titles(r)) {
    const lens = lineLengths(t);
    assert.ok(lens.length <= 2, `trop de lignes : ${t}`);
    for (const l of lens) assert.ok(l <= 40, `ligne trop longue (${l}) : ${t}`);
  }
  // Le texte complet est conservé, dans l'ordre.
  const joined = titles(r).join(' ').replace(/\s+/g, ' ').replace(/ /g, ' ');
  assert.equal(joined, text);
});

test('coupe de préférence en fin de phrase', () => {
  const text = 'Je suis venu te voir hier soir. Tu n’étais pas là, alors je suis reparti sans rien dire à personne.';
  const r = splitText(text, { maxChars: 40, maxLines: 2 });
  assert.equal(titles(r)[0].replace(/\n/g, ' '), 'Je suis venu te voir hier soir.');
});

test('tolérance : ne laisse pas un mot seul avant le point', () => {
  // 80 caractères de capacité : la phrase en fait 84, le dernier mot dépasse.
  const text = 'Nous partirons demain matin à la première heure pour rejoindre la ville au loin.';
  const sans = splitText(text, { maxChars: 40, maxLines: 2, tolerance: 0 });
  const avec = splitText(text, { maxChars: 40, maxLines: 2, tolerance: 3 });
  assert.ok(titles(sans).length >= 1);
  assert.equal(titles(avec).length, 1, 'avec tolérance, la phrase reste entière');
});

test('la ponctuation française reste collée au mot', () => {
  const tokens = tokenize('Vraiment ? Tu crois : « oui » !');
  assert.ok(tokens.some((t) => t.startsWith('Vraiment ?')));
  assert.ok(tokens.some((t) => t.includes('« oui')));
  const lines = balanceLines('Est-ce que tu viendras demain avec nous au théâtre ?', 30, 2).split('\n');
  assert.ok(!lines[1].startsWith('?'));
});

test('équilibrage des lignes', () => {
  const t = balanceLines('Je ne sais pas ce que tu veux dire par là, mon ami.', 40, 2);
  const [a, b] = t.split('\n');
  assert.ok(Math.abs(a.length - b.length) < 20, t);
});

test('détection des personnages et des didascalies', () => {
  const text = [
    'HAMLET. — Être ou ne pas être, telle est la question.',
    '(Il sort.)',
    'OPHÉLIE',
    'Mon seigneur, comment allez-vous ?',
    'Je vais bien.',
  ].join('\n');
  const r = splitText(text, { detectCharacters: true, directionsAsMarkers: true });
  assert.deepEqual(r.characters, ['Hamlet', 'Ophélie']);
  assert.equal(r.items[0].character, 'Hamlet');
  assert.ok(r.items[0].text.startsWith('Être'));
  assert.equal(r.items.find((i) => i.type === 'marker').label, 'Il sort.');
  const oph = r.items.filter((i) => i.character === 'Ophélie');
  assert.equal(oph.length, 2);
});

test('une phrase qui commence en majuscules n’est pas un personnage', () => {
  const r = splitText('JE PARS demain matin.', { detectCharacters: true });
  assert.equal(r.items[0].character, null);
});

test('les balises italiques coupées entre deux surtitres sont réparées', () => {
  const long = '<i>' + 'mot '.repeat(40).trim() + '</i>';
  const r = splitText(long, { maxChars: 30, maxLines: 2 });
  for (const t of titles(r)) {
    assert.ok(t.startsWith('<i>') && t.endsWith('</i>'), t);
    const lines = parseMarkup(t);
    assert.ok(lines.every((l) => l.every((s) => s.i)));
  }
});

test('balises : analyse, retrait, bascule', () => {
  assert.equal(stripMarkup('a <i>b</i> <B>c</B>'), 'a b c');
  const lines = parseMarkup('un <i>deux\ntrois</i> quatre');
  assert.equal(lines.length, 2);
  assert.deepEqual(lines[1], [{ text: 'trois', i: true, b: false, c: null }, { text: ' quatre', i: false, b: false, c: null }]);
  const on = toggleTag('abc def', 4, 7, 'i');
  assert.equal(on.text, 'abc <i>def</i>');
  const off = toggleTag(on.text, on.start, on.end, 'i');
  assert.equal(off.text, 'abc def');
  assert.equal(runsToMarkup([{ text: 'a ' }, { text: 'b', italic: true }, { text: 'c', italic: true }]), 'a <i>bc</i>');
});

test('performance : 15 000 lignes découpées en moins de 3 secondes', () => {
  const para = 'Voici une réplique assez longue pour être découpée, avec des virgules, des points. Et une suite.';
  const text = Array.from({ length: 5000 }, () => para).join('\n');
  const t0 = Date.now();
  const r = splitText(text, { maxChars: 40, maxLines: 2 });
  const ms = Date.now() - t0;
  assert.ok(r.items.length >= 10000, `${r.items.length} surtitres`);
  assert.ok(ms < 3000, `${ms} ms`);
});
