import test from 'node:test';
import assert from 'node:assert/strict';
import { ShowEngine } from '../src/main/show.js';
import { defaultProject, normalizeProject, makeTitle, makeMarker } from '../src/shared/model.js';

function engineWith(cues) {
  const p = normalizeProject({ ...defaultProject(), cues });
  const e = new ShowEngine();
  e.setProject(p, { reset: true });
  return { e, p };
}

test('Régie : GO et Précédent sautent les surtitres désactivés ; « Aller au n° » les montre', () => {
  const { e, p } = engineWith([
    makeMarker('scene', 'Scène 1'),
    makeTitle({ fr: 'un' }),
    { ...makeTitle({ fr: 'deux (désactivé)' }), cut: true },
    makeTitle({ fr: 'trois' }),
  ]);
  e.go();
  assert.equal(e.snapshot().number, 1);
  assert.equal(e.snapshot().nextNumber, 3, 'le suivant annoncé saute le désactivé');
  e.go();
  assert.equal(e.snapshot().number, 3, 'le n° 2 est désactivé, il garde son numéro');
  e.back();
  assert.equal(e.snapshot().number, 1);
  assert.ok(e.gotoNumber(2));
  const s = e.snapshot();
  assert.equal(s.number, 2);
  assert.equal(s.cue.cut, true, 'la régie sait qu’il est désactivé');
  e.go();
  assert.equal(e.snapshot().number, 3);
  void p;
});

test('Régie : le suivant automatique saute aussi les désactivés', async () => {
  const { e } = engineWith([{ ...makeTitle({ fr: 'un' }), autoNext: 0.05 }, { ...makeTitle({ fr: 'deux' }), cut: true }, makeTitle({ fr: 'trois' })]);
  e.go();
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(e.snapshot().number, 3);
  e.clearAuto();
});

test('Régie : la couleur des cellules part vers les sorties', () => {
  const { e } = engineWith([{ ...makeTitle({ fr: 'un' }), colors: { fr: 'Jaune' } }]);
  e.go();
  assert.deepEqual(e.snapshot().cue.colors, { fr: 'Jaune' });
});

test('Clic droit : orthographe, presse-papiers et mise en forme de la cellule', async () => {
  const { contextTemplate, swatchPng } = await import('../src/main/context-menu.js');
  const calls = [];
  const t = contextTemplate({
    params: { misspelledWord: 'Marthee', dictionarySuggestions: ['Marthe'], isEditable: true, editFlags: { canCut: true, canCopy: true, canPaste: true } },
    ctx: { cell: { id: 't1', lang: 'fr', start: 0, end: 4, hasSelection: true, review: true, cut: false } },
    palette: [{ name: 'Jaune', color: '#ffe14d' }],
    act: (a, arg) => calls.push([a, arg]),
    spell: { replace: (w) => calls.push(['replace', w]), learn: (w) => calls.push(['learn', w]) },
  });
  const labels = t.map((i) => i.label || i.type);
  assert.deepEqual(labels.slice(0, 2), ['Marthe', 'Ajouter « Marthee » au dictionnaire']);
  for (const l of ['Couper', 'Copier', 'Coller', 'Italique', 'Gras', 'Couleur des mots sélectionnés', 'Couleur de la cellule', 'À revoir', 'Désactivé (le GO passe par-dessus)'])
    assert.ok(labels.includes(l), l);
  t.find((i) => i.label === 'Marthe').click();
  t.find((i) => i.label === 'Couleur des mots sélectionnés').submenu.find((i) => i.label === 'Jaune').click();
  t.find((i) => i.label === 'Couleur de la cellule').submenu.find((i) => /par défaut/.test(i.label || '')).click();
  assert.deepEqual(calls, [['replace', 'Marthe'], ['color-words', 'Jaune'], ['color-cell', null]]);
  assert.equal(t.find((i) => i.label === 'À revoir').checked, true);
  // Hors d'une cellule (un champ des réglages) : seulement le presse-papiers.
  const t2 = contextTemplate({ params: { isEditable: true, editFlags: {} }, ctx: null, act: () => {}, spell: {} });
  assert.deepEqual(t2.map((i) => i.label), ['Couper', 'Copier', 'Coller', 'Tout sélectionner']);
  // Pastille : un vrai PNG
  assert.equal(swatchPng('#ffe14d').subarray(1, 4).toString(), 'PNG');
});
