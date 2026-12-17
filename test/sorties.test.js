// Réglages propres à une sortie : couleur de l'écran, taille du texte, avertissement NDI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultProject, normalizeProject, ndiSizeIssue, outputScale, FORMAT_VERSION, makeTitle } from '../src/shared/model.js';
import { computeView } from '../src/shared/render.js';

test('sortie : couleur de l’écran et taille du texte normalisées', () => {
  const p = defaultProject();
  const o = p.outputs[0];
  const n = normalizeProject({ ...p, outputs: [{ ...o, screenColor: '#ABC', textScale: 5 }, { ...o, id: 'o2', screenColor: 'rouge', textScale: 900 }, { ...o, id: 'o3' }] });
  assert.deepEqual(
    n.outputs.map((x) => [x.screenColor, x.textScale]),
    [
      ['#aabbcc', 20],
      ['', 500],
      ['', 100],
    ],
  );
  assert.equal(outputScale({ textScale: 75 }), 0.75);
  assert.equal(outputScale({}), 1);
  assert.equal(FORMAT_VERSION, 4);
});

test('rendu : la couleur de la sortie passe avant celle du fond, la taille de la sortie s’applique', () => {
  const p = normalizeProject(defaultProject());
  const lang = p.languages[0].id;
  const cue = makeTitle({ [lang]: 'Bonjour' });
  p.cues = [cue];
  const state = { cue, blackout: false, layoutId: null, bgId: null };
  const plain = computeView(p, state, p.outputs[0].id);
  assert.equal(plain.canvasColor, '#000000');
  const size = plain.blocks[0].items[0].fontSize;
  p.outputs[0] = { ...p.outputs[0], screenColor: '#003366', textScale: 50 };
  const v = computeView(p, state, p.outputs[0].id);
  assert.equal(v.canvasColor, '#003366');
  assert.equal(v.blocks[0].items[0].fontSize, Math.round(size * 0.5 * 10) / 10);
  // Un fond forcé en direct garde la couleur propre de la sortie autour du texte.
  const forced = computeView(p, { ...state, bgId: 'bg-rouge' }, p.outputs[0].id);
  assert.equal(forced.canvasColor, '#003366');
});

test('NDI : tailles vidéo, tailles impaires, sorties écran', () => {
  const o = (send, width, height) => ({ send, width, height });
  assert.equal(ndiSizeIssue(o('screen', 1920, 375)), null, 'une sortie écran n’est pas concernée');
  assert.equal(ndiSizeIssue(o('ndi', 1920, 1080)), null);
  assert.equal(ndiSizeIssue(o('both', 1080, 1920)), null, 'portrait');
  assert.equal(ndiSizeIssue(o('ndi', 1920, 375)), 'odd');
  assert.equal(ndiSizeIssue(o('ndi', 1920, 376)), 'nonstandard');
  assert.equal(ndiSizeIssue(o('both', 1429, 375)), 'odd');
});
