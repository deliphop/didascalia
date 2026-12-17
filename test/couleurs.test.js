import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMarkup,
  stripMarkup,
  stripColorTags,
  lineLengths,
  applyColor,
  balanceTags,
  splitMarkupAt,
  resolveColor,
  runsToMarkup,
  colorAt,
  hasMarkup,
  rawIndexForVisible,
  renameColorTag,
  markupToHtml,
} from '../src/shared/markup.js';
import { balanceLines, splitText } from '../src/shared/split.js';
import { computeView } from '../src/shared/render.js';
import { defaultProject, normalizeProject, addLanguage, removeLanguage, makeTitle, nextPlayableIndex, prevPlayableIndex } from '../src/shared/model.js';
import { estimatedSegments, buildSrt } from '../src/shared/srt.js';

const palette = [
  { name: 'Jaune', color: '#ffe14d' },
  { name: 'jaune chanson', color: '#ffcc00' },
];

test('Balise de couleur : lecture, longueur, retrait', () => {
  const t = 'Il <c=jaune chanson>chante <i>fort</i></c> ce soir';
  const runs = parseMarkup(t)[0];
  assert.deepEqual(
    runs.map((r) => [r.text, r.c, r.i]),
    [
      ['Il ', null, false],
      ['chante ', 'jaune chanson', false],
      ['fort', 'jaune chanson', true],
      [' ce soir', null, false],
    ],
  );
  assert.equal(stripMarkup(t), 'Il chante fort ce soir');
  assert.deepEqual(lineLengths(t), [22]);
  assert.equal(stripColorTags(t), 'Il chante <i>fort</i> ce soir');
});

test('Couleur : nom de la palette (sans tenir compte des majuscules) ou code', () => {
  assert.equal(resolveColor('JAUNE', palette), '#ffe14d');
  assert.equal(resolveColor(' jaune chanson ', palette), '#ffcc00');
  assert.equal(resolveColor('#ABC', palette), '#aabbcc');
  assert.equal(resolveColor('Inconnue', palette), null);
  assert.equal(resolveColor('', palette), null);
});

test('Colorer une sélection, même à cheval sur une autre couleur', () => {
  const t = 'Une corne de brume.';
  const r = applyColor(t, 4, 9, 'Jaune'); // « corne »
  assert.equal(r.text, 'Une <c=Jaune>corne</c> de brume.');
  assert.equal(r.text.slice(r.start, r.end), 'corne');
  // Nouvelle couleur sur « corne de » : chevauche la précédente
  const r2 = applyColor(r.text, r.start, r.text.indexOf(' brume'), '#7fdcff');
  assert.equal(r2.text, 'Une <c=#7fdcff>corne de</c> brume.');
  // Retirer la couleur
  const r3 = applyColor(r2.text, 0, r2.text.length, null);
  assert.equal(r3.text, 'Une corne de brume.');
  // Sur deux lignes, l'italique est gardé
  const src4 = '<i>Écoute…</i>\nTu entends ?';
  const r4 = applyColor(src4, 0, src4.length, 'Jaune');
  assert.equal(r4.text, '<c=Jaune><i>Écoute…</i></c>\n<c=Jaune>Tu entends ?</c>');
});

test('Balises refermées et rouvertes quand un texte est coupé', () => {
  assert.deepEqual(balanceTags(['<c=Jaune>Il chante', 'encore</c> ici']), ['<c=Jaune>Il chante</c>', '<c=Jaune>encore</c> ici']);
  const [a, b] = splitMarkupAt('Il <c=jaune chanson>chante encore</c>.', 8); // dans la balise
  assert.equal(stripMarkup(a) + stripMarkup(b), 'Il chante encore.');
  assert.ok(!/<c=jaune$/.test(a), 'balise jamais coupée');
  const [c, d] = splitMarkupAt('Il <c=Jaune>chante encore</c>.', 'Il <c=Jaune>chante'.length);
  assert.equal(c, 'Il <c=Jaune>chante</c>');
  assert.equal(d, '<c=Jaune> encore</c>.');
});

test('Découpage et rééquilibrage gardent les balises de couleur (noms avec espaces)', () => {
  const t = 'Alors <c=jaune chanson>attendons-le ensemble, jusqu’au matin s’il le faut</c>, dit-elle.';
  const out = balanceLines(t, 40, 2);
  assert.equal(stripMarkup(out).replace(/\n/g, ' '), stripMarkup(t));
  for (const line of out.split('\n')) assert.ok(!/<c=jaune$|^chanson>/.test(line));
  const res = splitText('<c=Jaune>' + 'mot '.repeat(40).trim() + '</c>', { maxChars: 30, maxLines: 2 });
  assert.ok(res.items.length > 1);
  for (const it of res.items) {
    const opens = (it.text.match(/<c=Jaune>/g) || []).length;
    const closes = (it.text.match(/<\/c>/g) || []).length;
    assert.equal(opens, closes, it.text);
    assert.ok(opens >= 1, 'chaque surtitre reste en couleur');
  }
});

test('Excel → balises : couleurs de mots, italique', () => {
  const m = runsToMarkup([
    { text: 'Il ' },
    { text: 'chante', color: '#ffe14d', italic: true },
    { text: ' fort\net ', color: '#ffe14d' },
    { text: 'longtemps' },
  ]);
  assert.equal(m, 'Il <c=#ffe14d><i>chante</i> fort</c>\n<c=#ffe14d>et </c>longtemps');
});

test('Renommer une couleur de la palette dans le texte', () => {
  assert.equal(renameColorTag('<c=JAUNE>a</c> <c=Vert>b</c>', 'Jaune', 'Soleil'), '<c=Soleil>a</c> <c=Vert>b</c>');
});

test('HTML : couleur appliquée ou simple repère (PDF)', () => {
  assert.equal(markupToHtml('<c=Jaune>a</c>', { palette, colors: 'apply' }), '<span style="color:#ffe14d">a</span>');
  assert.match(markupToHtml('<c=Jaune>a</c>', { palette, colors: 'mark' }), /class="colored"/);
  assert.equal(markupToHtml('<c=Jaune>a</c>'), 'a');
  const evil = markupToHtml('<c="><script>x</c><c=red;background:url(x)>y</c>', { palette, colors: 'apply' });
  assert.doesNotMatch(evil, /<script|url\(/, 'rien d’exécutable ni de style injecté');
});

function demo() {
  let p = normalizeProject(defaultProject());
  p = addLanguage(p, { id: 'de', name: 'Deutsch', color: '', sizeScale: 1, italic: false });
  p = addLanguage(p, { id: 'en', name: 'English', color: '', sizeScale: 1, italic: false });
  return p;
}

test('Priorité des couleurs : mot > cellule > personnage > langue > générale', () => {
  let p = demo();
  p.palette = [{ id: 'j', name: 'Jaune', color: '#ffe14d' }];
  p.languages = p.languages.map((l) => (l.id === 'de' ? { ...l, color: '#00ff00' } : l));
  p.characters = [{ id: 'c1', name: 'MARTHE', color: '#0000ff' }];
  const cue = { ...makeTitle({ fr: 'Bonjour <c=#ff0000>toi</c>', de: 'Hallo', en: 'Hello' }), colors: { en: 'Jaune' } };
  const view = (c) => {
    const v = computeView(p, { cue: c, blackout: false }, 'o1');
    return Object.fromEntries(v.blocks.flatMap((b) => b.items).map((it) => [it.lang, it.color]));
  };
  assert.deepEqual(view(cue), { fr: '#ffffff', de: '#00ff00', en: '#ffe14d' });
  // Le personnage passe devant la langue, la cellule devant le personnage.
  assert.deepEqual(view({ ...cue, character: 'c1' }), { fr: '#0000ff', de: '#0000ff', en: '#ffe14d' });
  // La palette résout les mots pour le rendu.
  assert.equal(computeView(p, { cue, blackout: false }, 'o1').palette.jaune, '#ffe14d');
});

test('Langues par sortie : filtre appliqué quelle que soit la mise en page', () => {
  let p = demo();
  p.outputs = [
    { ...p.outputs[0], langs: ['fr'] },
    { ...p.outputs[0], id: 'o2', name: 'Sortie 2', langs: ['fr', 'en'] },
    { ...p.outputs[0], id: 'o3', name: 'Sortie 3', langs: ['de'] },
  ];
  p = normalizeProject(p);
  const cue = makeTitle({ fr: 'Bonjour', de: 'Hallo', en: 'Hello' });
  const langsOf = (o, layout) => computeView(p, { cue, blackout: false, layoutId: layout }, o).blocks.flatMap((b) => b.items.map((i) => i.lang));
  for (const layout of ['lay-stack', 'lay-side']) {
    assert.deepEqual(langsOf('o1', layout), ['fr'], layout);
    assert.deepEqual(langsOf('o2', layout), ['fr', 'en'], layout);
    assert.deepEqual(langsOf('o3', layout), ['de'], layout);
  }
  // Une langue ajoutée ensuite n'arrive pas sur une sortie limitée…
  const p2 = addLanguage(p, { id: 'it', name: 'Italiano', color: '', sizeScale: 1, italic: false });
  const cue2 = makeTitle({ fr: 'Bonjour', de: 'Hallo', en: 'Hello', it: 'Ciao' });
  assert.deepEqual(computeView(p2, { cue: cue2, blackout: false }, 'o3').blocks.flatMap((b) => b.items.map((i) => i.lang)), ['de']);
  // …et supprimer la seule langue d'une sortie la fait repasser à « toutes » plutôt que de la laisser noire.
  const p3 = removeLanguage(p, 'de');
  assert.equal(p3.outputs.find((o) => o.id === 'o3').langs, null);
  assert.deepEqual(normalizeProject({ ...p, outputs: [{ ...p.outputs[0], langs: [] }] }).outputs[0].langs, null);
});

test('Projet : couleurs de cellule, désactivé et « à revoir » survivent à l’enregistrement', () => {
  const p = demo();
  p.cues = [{ ...makeTitle({ fr: 'a' }), colors: { fr: 'Jaune', xx: 'Rouge' }, cut: true, review: { at: '2026-12-03T20:15:00Z', source: 'spectacle' } }];
  const q = normalizeProject(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(q.cues[0].colors, { fr: 'Jaune' });
  assert.equal(q.cues[0].cut, true);
  assert.deepEqual(q.cues[0].review, { at: '2026-12-03T20:15:00Z', source: 'spectacle' });
  assert.ok(q.palette.length >= 1, 'palette par défaut');
  // Noms de palette nettoyés et uniques
  const r = normalizeProject({ ...p, palette: [{ name: 'Jaune<>', color: '#FFE14D' }, { name: 'jaune', color: '#ffcc00' }, { name: 'X', color: 'rouge' }] });
  assert.deepEqual(r.palette.map((c) => [c.name, c.color]), [['Jaune', '#ffe14d'], ['jaune 2', '#ffcc00']]);
});

test('Désactivés : le GO passe par-dessus, la numérotation et le SRT suivent', () => {
  const cues = [makeTitle({ fr: '1' }), { ...makeTitle({ fr: '2' }), cut: true }, { ...makeTitle({ fr: '3' }), cut: true }, makeTitle({ fr: '4' })];
  assert.equal(nextPlayableIndex(cues, 0), 3);
  assert.equal(prevPlayableIndex(cues, 3), 0);
  const p = { ...demo(), cues };
  const seg = estimatedSegments(p);
  assert.deepEqual(seg.map((s) => s.texts.fr), ['1', '4']);
  const srt = buildSrt([{ start: 0, end: 1000, texts: { fr: '<c=Jaune>Il <i>chante</i></c>' } }], ['fr']);
  assert.match(srt, /Il <i>chante<\/i>/);
  assert.doesNotMatch(srt, /<c=/);
});

test('Couleur actuelle des mots sélectionnés (pour cocher la bonne couleur)', () => {
  const t = 'Un <c=Vert>mot vert</c> et <c=#ff0000>rouge</c>';
  const at = (word) => [t.indexOf(word), t.indexOf(word) + word.length];
  assert.equal(colorAt(t, ...at('mot vert')), 'Vert');
  assert.equal(colorAt(t, ...at('Un')), null);
  assert.equal(colorAt(t, ...at('rouge')), '#ff0000');
  // Sélection à cheval : couleur mélangée
  assert.equal(colorAt(t, 0, t.indexOf('vert') + 4), undefined);
  // Les espaces ne comptent pas
  assert.equal(colorAt(t, t.indexOf('mot'), t.indexOf('</c>') + 5), 'Vert');
  assert.equal(colorAt(t, 3, 3), undefined);
});

test('Projet 0.4 : la touche R n’est donnée à « à revoir » que si elle est libre', () => {
  const p = defaultProject();
  const keys04 = { ...p.control.keys };
  delete keys04.review;
  const libre = normalizeProject({ ...p, control: { ...p.control, keys: keys04 } });
  assert.deepEqual(libre.control.keys.review, ['KeyR']);
  const prise = normalizeProject({ ...p, control: { ...p.control, keys: { ...keys04, black: ['KeyB', 'KeyR'] } } });
  assert.deepEqual(prise.control.keys.review, []);
  assert.deepEqual(prise.control.keys.black, ['KeyB', 'KeyR']);
});

test('Cellule rendue : clic dans le texte affiché → curseur au bon endroit du texte balisé', () => {
  const t = 'Un <c=Vert>mot</c> vert';
  // texte affiché : « Un mot vert »
  assert.equal(rawIndexForVisible(t, 0), 0);
  assert.equal(rawIndexForVisible(t, 3), 3, 'avant « mot » : hors de la couleur (style du caractère précédent)');
  assert.equal(t.slice(0, rawIndexForVisible(t, 4)), 'Un <c=Vert>m', 'au milieu du mot');
  assert.equal(t.slice(0, rawIndexForVisible(t, 6)), 'Un <c=Vert>mot', 'juste après « mot » : dans la couleur');
  assert.equal(rawIndexForVisible(t, 99), t.length, 'au-delà : fin du texte');
  const it = '<i>Bonjour</i>';
  assert.equal(rawIndexForVisible(it, 0), 3, 'début : dans l’italique du premier caractère');
  assert.equal(rawIndexForVisible(it, 7), 10, 'fin : avant la balise fermante');
  const two = 'Ligne\n<b>deux</b>';
  assert.equal(rawIndexForVisible(two, 6), two.indexOf('deux'), 'début de ligne : style du caractère suivant');
  assert.equal(rawIndexForVisible('', 3), 0);
  assert.ok(hasMarkup('a <i>b</i>') && hasMarkup('<c=Jaune>x</c>') && !hasMarkup('a < b > c') && !hasMarkup('texte'));
});
