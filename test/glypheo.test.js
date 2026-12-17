// Import des fichiers Glypheo : lecture de l'archive Apple, modèle simple, conversion en spectacle et rapport.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readGlypheoFile, parseBplist, unarchive, glypheoModel, runsOf, colorOf, isGlypheoFile } from '../src/main/glypheo.js';
import { glypheoToProject, glypheoSummary, defaultPanelSlots, fontInfo, cssFamily, colorNameFr, glypheoNumber, reportText } from '../src/shared/glypheo.js';
import { normalizeProject, numberTitles } from '../src/shared/model.js';

const FIX = new URL('./fixtures/', import.meta.url).pathname;
const kinds = (report, kind) => report.filter((r) => r.kind === kind).map((r) => r.text);
const titles = (p) => p.cues.filter((c) => c.type === 'title');

test('lecture : refuse ce qui n’est pas un fichier Glypheo', () => {
  assert.throws(() => parseBplist(Buffer.from('{"pas":"un plist"}'.padEnd(64, ' '))), /pas un fichier Glypheo/);
  const good = fs.readFileSync(FIX + 'glypheo-simple.glypheo');
  assert.throws(() => parseBplist(good.subarray(0, good.length - 10)), /abîmé|Glypheo/);
  assert.throws(() => unarchive({ $archiver: 'Autre', $objects: [] }), /archive Apple/);
  assert.throws(() => glypheoModel({ root: { $class: 'Autre' } }), /projet Glypheo/);
  assert.ok(isGlypheoFile('/a/Spectacle.GLYPHEO') && !isGlypheoFile('a.dida'));
});

test('fichier réel (panneaux de tailles différentes) : modèle et conversion', async () => {
  const r = await readGlypheoFile(FIX + 'glypheo-panneaux.glypheo');
  const g = r.data;
  assert.equal(r.title, 'glypheo-panneaux');
  assert.deepEqual(g.unknown, []);
  assert.equal(g.tracks.length, 1);
  assert.equal(g.tracks[0].name, 'Track 1');
  assert.deepEqual(g.tracks[0].style.color, { r: 1, g: 1, b: 1, a: 1 });
  assert.equal(g.tracks[0].style.align, 2);
  assert.deepEqual(g.panels.map((p) => [p.slot, p.width, p.height, p.zoom]), [[0, 1024, 200, 200], [1, 1024, 301, 200], [2, 762, 200, 200], [3, 1024, 200, 200]]);
  assert.deepEqual(glypheoSummary(g), { tracks: 1, panels: 4, groups: 1, titles: 5, disabled: 0, intermediates: 0, transitions: 0 });
  assert.deepEqual(defaultPanelSlots(g), [0, 1, 2, 3]);

  const { project: p, report, outputs } = glypheoToProject(g, { title: r.title });
  assert.equal(p.title, 'glypheo-panneaux');
  // Pas d'écran dans le fichier : chaque panneau tient dans une sortie 1920 × 1080, à sa taille.
  assert.deepEqual(p.outputs.map((o) => [o.name, o.width, o.height, o.textScale, o.screenColor]), [
    ['Panel 1', 1920, 1080, 100, ''],
    ['Panel 2', 1920, 1080, 100, ''],
    ['Panel 3', 1920, 1080, 100, ''],
    ['Panel 4', 1920, 1080, 100, ''],
  ]);
  assert.deepEqual(outputs.map((o) => o.slot), [0, 1, 2, 3]);
  assert.equal(p.style.fontSize, 26); // Helvetica 13 × zoom 200 %
  assert.equal(p.style.fontFamily, 'Helvetica, Arial, sans-serif');
  assert.equal(p.defaultBackground, 'bg-transp');
  assert.equal(p.defaultLayout, 'lay-glypheo');
  const lid = p.languages[0].id;
  assert.ok(p.outputs.every((o) => o.langs.length === 1 && o.langs[0] === lid));
  // Alignements 0 / 0 : panneau en haut à gauche de l'écran, texte calé en haut du panneau.
  const b = p.layouts[0].blocks.o3[0];
  assert.deepEqual([b.x, b.w, b.vAnchor, b.align, b.y], [0, 762, 'top', 'center', 0]);
  assert.deepEqual(titles(p).map((c) => c.texts[lid]), ['bvcx', 'bvxcbx', 'bbvx vcx', 'bvx', 'b vx']);
  assert.ok(titles(p).every((c) => !c.cut && !c.note && !c.transition));
  assert.equal(p.cues.filter((c) => c.type === 'marker').length, 0, 'un seul groupe : pas de repère');
  assert.ok(kinds(report, 'check').some((t) => /Position/.test(t)));
  assert.ok(kinds(report, 'info').some((t) => /zoom du panneau/.test(t)));
  assert.ok(kinds(report, 'info').some((t) => /Track 1.*renommer/.test(t)));
  assert.equal(kinds(report, 'lost').length, 0);
  // Le projet produit est déjà normalisé : le relire ne change rien d'important.
  const again = normalizeProject(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(again.layouts, p.layouts);
  assert.deepEqual(again.outputs, p.outputs);
});

test('fichier riche : styles par mot, intermédiaire, désactivé, transitions, tailles, groupes', async () => {
  const r = await readGlypheoFile(FIX + 'glypheo-riche.glypheo');
  const g = r.data;
  assert.deepEqual(g.unknown, []);
  assert.deepEqual(g.panels.map((p) => p.slot), [0, 2, 3], 'emplacements vides sautés');
  const { project: p, report } = glypheoToProject(g, { title: r.title });
  const [FR, EN] = p.languages;
  assert.deepEqual([FR.name, EN.name], ['Français', 'English']);
  assert.ok(FR.id.startsWith('fr-') && EN.id.startsWith('en-'), 'langues reconnues');
  assert.deepEqual([EN.color, EN.sizeScale, EN.italic], ['#ffe000', 0.85, true]);
  assert.deepEqual(p.outputs.map((o) => [o.name, o.width, o.height, o.langs.length, o.textScale, o.screenColor]), [
    ['Cour', 1920, 1080, 2, 100, ''],
    ['Jardin', 1920, 1080, 1, 75, ''],
    ['Retour régie', 1920, 1080, 1, 100, '#00004d'],
  ]);
  assert.equal(p.style.fontSize, 26);
  const retour = p.layouts[0].blocks.o3[0];
  assert.deepEqual([retour.x, retour.w, retour.y, retour.vAnchor], [448, 1024, 1080, 'bottom'], 'centré, en bas');
  assert.deepEqual(p.layouts[0].blocks.o1[0].langs, [FR.id, EN.id]);

  assert.deepEqual(p.cues.filter((c) => c.type === 'marker').map((m) => [m.kind, m.label]), [['act', 'Acte 1'], ['act', 'Acte 2']]);
  const t = titles(p);
  assert.equal(t.length, 7);
  assert.equal(t[0].texts[FR.id], 'Élise : « Bonjour ! »');
  assert.equal(t[1].texts[FR.id], 'Il dit <b>non</b> et <i>part</i>, <c=Rouge>furieux</c>.');
  assert.equal(t[1].texts[EN.id], 'He says no and leaves.');
  assert.ok(p.palette.some((c) => c.name === 'Rouge' && c.color === '#ff3333'));
  assert.equal(t[2].cut, true);
  assert.equal(t[3].texts[FR.id], 'Intermédiaire 🎭 ajouté', 'longueurs UTF-16 (emoji) respectées');
  assert.equal(t[3].note, 'Glypheo n° 3.1');
  assert.deepEqual(t[3].transition, { type: 'fade', ms: 1500 });
  assert.equal(t[4].note, 'Glypheo n° 4');
  assert.equal(t[4].texts[FR.id], 'Première ligne\nDeuxième ligne');
  assert.deepEqual(t[5].sizes, { [FR.id]: 150 });
  assert.equal(t[6].texts[FR.id], 'Souligné et machine\nretour', 'séparateur de ligne Apple → retour à la ligne');
  assert.equal(p.style.transition, 'cut', 'une seule transition : pas de transition du spectacle');

  const lost = kinds(report, 'lost').join('\n');
  assert.match(lost, /Souligné.*n° 7/);
  assert.match(lost, /Autre police.*n° 7/);
  assert.match(lost, /Passage droit.*n° 2/);
  assert.doesNotMatch(lost, /Fonds différents/, 'un fond par sortie maintenant');
  const check = kinds(report, 'check').join('\n');
  assert.match(check, /Numéros Glypheo/);
  assert.match(check, /Transitions/);
  assert.match(check, /Retour régie » centré, en bas/);
  assert.match(reportText('x.glypheo', report), /^Import Glypheo — x\.glypheo\n\nÀ vérifier :\n- /);
  // Numérotation Didascalia continue, intermédiaire compris.
  const nums = numberTitles(p.cues);
  assert.equal(nums.get(t[3].id), 4);
});

test('choix des panneaux, panneau sans piste, aucun panneau', async () => {
  const { data: g } = await readGlypheoFile(FIX + 'glypheo-riche.glypheo');
  const one = glypheoToProject(g, { panels: [3] });
  assert.equal(one.project.outputs.length, 1);
  assert.equal(one.project.outputs[0].name, 'Retour régie');
  assert.equal(one.project.outputs[0].width, 1920);
  assert.equal(one.project.defaultBackground, 'bg-transp');
  assert.equal(one.project.outputs[0].screenColor, '#00004d', 'fond du panneau → couleur de l’écran de la sortie');
  assert.equal(one.project.style.fontSize, 22, 'taille de référence : English (11 × 200 %)');
  assert.ok(kinds(one.report, 'info').some((t) => /Français.*aucune sortie/.test(t)));

  const none = glypheoToProject(g, { panels: [] });
  assert.equal(none.project.outputs.length, 1);
  assert.equal(none.project.outputs[0].langs, null);
  assert.deepEqual(none.project.layouts[0].blocks[none.project.outputs[0].id][0].langs, none.project.languages.map((l) => l.id));
  assert.ok(kinds(none.report, 'adapt').some((t) => /Aucun panneau/.test(t)));

  const empty = structuredClone(g);
  empty.panels[0].tracks = [];
  const res = glypheoToProject(empty);
  assert.equal(res.project.outputs.length, 2);
  assert.ok(kinds(res.report, 'lost').some((t) => /Cour.*aucune piste/.test(t)));
});

test('transition sur tous les surtitres → transition du spectacle ; limites des alertes calées sur le fichier', async () => {
  const { data } = await readGlypheoFile(FIX + 'glypheo-simple.glypheo');
  const g = structuredClone(data);
  for (const s of g.groups[0].surtitles) {
    s.transition = true;
    s.transitionMs = 800;
  }
  const long = 'Une très longue ligne de surtitre qui dépasse nettement les quarante caractères';
  const tid = g.tracks[0].id;
  g.groups[0].surtitles[1].texts[tid] = { string: `${long}\nb\nc`, runs: [{ text: `${long}\nb\nc`, style: g.tracks[0].style }], runsError: false, defaultStyle: true };
  const { project: p, report } = glypheoToProject(g);
  assert.equal(p.style.transition, 'fade');
  assert.equal(p.style.fadeMs, 800);
  assert.ok(titles(p).every((c) => !c.transition));
  assert.equal(p.split.maxChars, [...long].length);
  assert.equal(p.split.maxLines, 3);
  assert.ok(kinds(report, 'adapt').some((t) => /Limites des alertes portées à \d+ caractères par ligne et 3 lignes/.test(t)));
});

test('surtitre au style de sa piste : attributs enregistrés (anciens) ignorés et signalés', async () => {
  const { data } = await readGlypheoFile(FIX + 'glypheo-simple.glypheo');
  const g = structuredClone(data);
  const tid = g.tracks[0].id;
  const st = g.groups[0].surtitles[2].texts[tid];
  st.runs = [{ text: st.string, style: { ...st.runs[0].style, size: 20, color: { r: 1, g: 0, b: 0, a: 1 } } }];
  assert.equal(st.defaultStyle, true);
  const { project: p, report } = glypheoToProject(g);
  const c = titles(p)[2];
  assert.equal(c.texts[p.languages[0].id], 'bbvx vcx');
  assert.ok(!c.sizes && !Object.keys(c.colors).length, 'ni taille ni couleur de cellule');
  assert.ok(kinds(report, 'check').some((t) => /style de leur piste.*n° 3/.test(t)));
  // Le même surtitre avec son propre style : la taille et la couleur sont reprises.
  st.defaultStyle = false;
  const p2 = glypheoToProject(g).project;
  const own = titles(p2)[2];
  assert.equal(own.sizes[p2.languages[0].id], 154);
  assert.ok(Object.values(own.colors)[0], 'couleur de cellule');
});

test('texte stylé : informations de passages incohérentes → texte gardé sans styles', () => {
  const attrs = [{ NSFont: { name: 'Helvetica', size: 13 } }, { NSFont: { name: 'Helvetica-Bold', size: 13 } }];
  const okRuns = runsOf({ string: 'abcdef', attributes: attrs, info: Buffer.from([3, 0, 3, 1]) });
  assert.equal(okRuns.runsError, false);
  assert.deepEqual(okRuns.runs.map((r) => [r.text, r.style.font]), [['abc', 'Helvetica'], ['def', 'Helvetica-Bold']]);
  const bad = runsOf({ string: 'abcdef', attributes: attrs, info: Buffer.from([3, 0, 9, 1]) });
  assert.equal(bad.runsError, true);
  assert.deepEqual(bad.runs.map((r) => r.text), ['abcdef']);
  const big = runsOf({ string: 'x'.repeat(300), attributes: attrs, info: Buffer.from([0xac, 0x02, 1]) });
  assert.equal(big.runsError, false, 'entier sur deux octets (300)');
});

test('modèle : clés et classes inconnues signalées', () => {
  const g = glypheoModel({
    root: { $class: 'TCProject', tracks: [], slots: [], groups: [{ $class: 'TCGroup', name: 'G', surtitles: [{ $class: 'TCSurtitle', index: 0, parentIndex: -1, enable: true, cue: 3, trackSurtitles: {} }] }], uid: 1 },
    classes: ['TCProject', 'TCGroup', 'TCSurtitle', 'TCMidiMap'],
  });
  assert.deepEqual(g.unknown, ['TCMidiMap', 'TCSurtitle.cue']);
  const { report } = glypheoToProject(g);
  assert.ok(kinds(report, 'check').some((t) => /inconnus.*TCMidiMap, TCSurtitle\.cue/.test(t)));
});

test('polices, couleurs, numéros', () => {
  assert.deepEqual(fontInfo('Helvetica-BoldOblique'), { family: 'Helvetica', bold: true, italic: true });
  assert.deepEqual(fontInfo('TimesNewRomanPSMT'), { family: 'Times New Roman', bold: false, italic: false });
  assert.deepEqual(fontInfo('Arial-ItalicMT'), { family: 'Arial', bold: false, italic: true });
  assert.deepEqual(fontInfo('HelveticaNeue-Medium'), { family: 'Helvetica Neue', bold: false, italic: false });
  assert.equal(fontInfo('GillSans-SemiBold').bold, true);
  assert.equal(fontInfo('.SFNS-Regular').family, 'system-ui');
  assert.equal(cssFamily('Helvetica Neue'), '"Helvetica Neue", Arial, sans-serif');
  assert.equal(cssFamily('Futura'), 'Futura, Arial, sans-serif');
  assert.deepEqual(['#ff3333', '#ffe000', '#33cc33', '#3366ff', '#ffffff', '#808080', '#ff8800', '#cc44cc'].map(colorNameFr), ['Rouge', 'Jaune', 'Vert', 'Bleu', 'Blanc', 'Gris', 'Orange', 'Rose']);
  assert.deepEqual(colorOf({ NSColorSpace: 1, NSRGB: Buffer.from('1 0.5 0\0') }), { r: 1, g: 0.5, b: 0, a: 1 });
  assert.deepEqual(colorOf({ NSColorSpace: 6, NSColor: { NSWhite: Buffer.from('0 1\0') } }), { r: 0, g: 0, b: 0, a: 1 });
  assert.equal(glypheoNumber({ index: 11, parentIndex: -1 }), '12');
  assert.equal(glypheoNumber({ index: 0, parentIndex: 11 }), '12.1');
  assert.equal(glypheoNumber({ index: null, parentIndex: -1 }), null);
});

test('fichier façon compagnie : tailles des surtitres, écran assigné, fausses alertes, couleurs proches, piste vide', async () => {
  const r = await readGlypheoFile(FIX + 'glypheo-ecran.glypheo');
  const g = r.data;
  assert.deepEqual(g.unknown, [], 'TCOutputScreen est connu');
  assert.deepEqual(g.panels[0].screen, { name: 'BenQ PJ (1920x1080)', width: 1920, height: 1080 });
  assert.equal(g.panels[1].screen, null);
  const { project: p, report } = glypheoToProject(g, { title: r.title });
  assert.deepEqual(p.languages.map((l) => [l.name, l.sizeScale, l.color]), [['LANGUAGE ON STAGE', 1, '#00ff00'], ['Deutsch', 1, ''], ['Français', 1, '']], 'Track 5 vide : non reprise');
  assert.equal(p.style.fontSize, 96, '16 × 600 %, en pixels de l’écran');
  assert.deepEqual(p.outputs.map((o) => [o.name, o.width, o.height, o.textScale, o.screenColor]), [['"scène"', 1920, 1080, 100, ''], ['Jardin', 1920, 1080, 50, '#000080']]);
  const main = p.layouts[0].blocks.o1[0];
  assert.deepEqual([main.x, main.w, main.y, main.vAnchor, main.gap], [35, 1850, 1080, 'bottom', 22]);
  const side = p.layouts[0].blocks.o2[0];
  assert.deepEqual([side.x, side.w, side.y, side.vAnchor], [0, 960, 0, 'top']);
  const t = titles(p);
  const [LOS, DE, FR] = p.languages.map((l) => l.id);
  assert.ok(t.every((c) => !c.sizes), 'aucune taille de cellule : la taille des surtitres est la référence');
  assert.equal(t[1].texts[DE], 'Ein Schwarm Schwalben glitt über den Himmel.', 'interlettrage à 0 : rien de perdu, espace final enlevé');
  assert.equal(t[1].texts[FR], 'Un vol d’hirondelles glissait\nsur le ciel bleu.', 'espaces de bord de ligne enlevés');
  assert.equal(t[2].texts[FR], 'quasi souffocata, de catalogues.', 'ligature remplacée');
  assert.equal(t[3].texts[DE], '', 'surtitre « vide » (une espace) : vide');
  assert.equal(t[1].texts[LOS], 'Regarder <c=Jaune 2>lumière</c> puis <c=Jaune 2>GO</c>', 'jaunes proches réunis');
  assert.equal(t[4].texts[LOS], 'Note', 'vert presque identique à celui de la piste : pas de couleur à part');
  assert.equal(p.palette.filter((c) => /^Jaune \d/.test(c.name)).length, 1);
  assert.deepEqual(kinds(report, 'lost'), [], 'interlettrage 0, couleur de contour seule, NSOriginalFont : rien de perdu');
  assert.deepEqual(kinds(report, 'check').length, 1, 'reste la position à vérifier');
  assert.ok(kinds(report, 'adapt').some((x) => /DEUTSCH : 16 au lieu de 55/.test(x)));
  assert.ok(kinds(report, 'adapt').some((x) => /BenQ PJ/.test(x)));
  assert.ok(kinds(report, 'adapt').some((x) => /4 teintes très proches réunies/.test(x)));
  assert.ok(kinds(report, 'info').some((x) => /Track 5 » vide/.test(x)));
  assert.equal(p.split.maxChars, 44, 'limites calculées sur les langues affichées (Deutsch, Français)');
});

test('attributs de texte : seuls les effets visibles comptent', async () => {
  const { styleOf } = await import('../src/main/glypheo.js');
  const st = (a) => styleOf({ NSFont: { name: 'Helvetica', size: 13 }, ...a }).other;
  assert.deepEqual(st({ NSKern: 0, NSStrokeColor: {}, NSOriginalFont: {}, NSLigature: 1 }), []);
  assert.deepEqual(st({ NSKern: -1.5 }), ['NSKern']);
  assert.deepEqual(st({ NSStrokeWidth: 3 }), ['NSStrokeWidth']);
  assert.deepEqual(st({ NSBackgroundColor: { NSRGB: Buffer.from('1 0 0 0\0') } }), []);
  assert.deepEqual(st({ NSBackgroundColor: { NSRGB: Buffer.from('1 0 0 1\0') } }), ['NSBackgroundColor']);
  assert.deepEqual(st({ NSShadow: { $class: 'NSShadow' } }), ['NSShadow']);
});
