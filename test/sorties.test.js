// Réglages propres à une sortie : couleur de l'écran, taille du texte, avertissement NDI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultProject, normalizeProject, ndiSizeIssue, outputScale, FORMAT_VERSION, makeTitle } from '../src/shared/model.js';
import { computeView, patternGeometry } from '../src/shared/render.js';
import { outputStatus, worstLevel } from '../src/shared/outputstatus.js';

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

test('mire de réglage : elle remplace le surtitre sur les sorties désignées seulement', () => {
  const p = normalizeProject(defaultProject());
  const o1 = p.outputs[0];
  const o2 = { ...o1, id: 'o-b', name: 'Jardin', width: 1920, height: 375 };
  p.outputs = [o1, o2];
  for (const l of p.layouts) l.blocks[o2.id] = l.blocks[o1.id];
  const lang = p.languages[0].id;
  const cue = makeTitle({ [lang]: 'Bonjour' });
  p.cues = [cue];
  const base = { cue, blackout: false, layoutId: null, bgId: null };
  // Sans mire : rien de changé.
  assert.equal(computeView(p, base, o1.id).pattern, null);
  assert.equal(computeView(p, base, o1.id).blocks.length, 1);
  // Mire sur la deuxième sortie seulement.
  const st = { ...base, mire: [o2.id] };
  assert.equal(computeView(p, st, o1.id).pattern, null);
  assert.equal(computeView(p, st, o1.id).blocks.length, 1);
  const v = computeView(p, st, o2.id);
  assert.deepEqual(v.pattern, { name: 'Jardin' });
  assert.equal(v.blocks.length, 0, 'pas de surtitre sous la mire');
  assert.deepEqual([v.width, v.height], [1920, 375]);
  // Au noir aussi (la mire sert au réglage, salle vide).
  assert.deepEqual(computeView(p, { ...st, blackout: true }, o2.id).pattern, { name: 'Jardin' });
  // Identifiant inconnu ou valeur illisible : ignorés.
  assert.equal(computeView(p, { ...base, mire: ['inconnue'] }, o1.id).pattern, null);
  assert.equal(computeView(p, { ...base, mire: 'toutes' }, o1.id).pattern, null);
});

test('mire de réglage : quadrillage carré centré, cercle dans l’image', () => {
  for (const [w, h] of [[1920, 1080], [1920, 375], [1080, 1920], [1280, 720], [3840, 2160], [641, 479]]) {
    const g = patternGeometry(w, h);
    assert.deepEqual([g.cx, g.cy], [w / 2, h / 2]);
    assert.ok(g.radius * 2 < Math.min(w, h), `cercle dans l’image ${w}×${h}`);
    // Mêmes écarts en largeur et en hauteur (des carrés), et une ligne passe par le centre.
    for (const list of [g.xs, g.ys]) for (let i = 1; i < list.length; i++) assert.ok(Math.abs(list[i] - list[i - 1] - g.step) < 0.11);
    assert.ok(g.xs.some((x) => Math.abs(x - g.cx) < 0.11) && g.ys.some((y) => Math.abs(y - g.cy) < 0.11));
    assert.ok(g.xs.every((x) => x >= 0 && x < w) && g.ys.every((y) => y >= 0 && y < h));
    assert.deepEqual(g.margin, { x: Math.round(w * 0.05), y: Math.round(h * 0.05) });
  }
});

test('état réel d’une sortie : écran, fenêtre de test, écran non branché, NDI', () => {
  const displays = [
    { id: 11, index: 1, label: 'Écran intégré', pixels: { width: 3024, height: 1964 } },
    { id: 22, index: 2, label: 'BenQ PJ', pixels: { width: 1920, height: 1080 } },
  ];
  const scr = { id: 'a', name: 'Scène', send: 'screen', width: 1920, height: 1080, display: { id: 22, label: 'BenQ PJ' } };
  const short = (st) => [st.screen && `${st.screen.level}:${st.screen.short}`, st.ndi && `${st.ndi.level}:${st.ndi.short}`];
  // Sorties masquées : tout est arrêté, sans alarme.
  assert.deepEqual(short(outputStatus(scr, { visible: false, displays })), ['off:Écran', null]);
  // Plein écran sur le bon écran.
  const ok = outputStatus(scr, { visible: true, windows: [{ outputId: 'a', displayId: 22 }], displays });
  assert.deepEqual(short(ok), ['ok:Écran 2', null]);
  assert.match(ok.screen.text, /BenQ PJ \(1920 × 1080\)/);
  assert.equal(worstLevel(ok), 'ok');
  // Écran choisi mais débranché : l'image est dans une fenêtre ordinaire.
  const lost = outputStatus(scr, { visible: true, windows: [{ outputId: 'a', displayId: null }], displays });
  assert.deepEqual(short(lost), ['warn:Écran non branché', null]);
  assert.equal(worstLevel(lost), 'warn');
  // Fenêtre fermée à la main.
  assert.deepEqual(short(outputStatus(scr, { visible: true, windows: [], displays })), ['warn:Fenêtre fermée', null]);
  // Aucun écran choisi : fenêtre de test, signalée sans alarme.
  const test = outputStatus({ ...scr, display: null }, { visible: true, windows: [{ outputId: 'a', displayId: null }], displays });
  assert.deepEqual(short(test), ['idle:Fenêtre de test', null]);
  // NDI seul : pas d'état d'écran.
  const ndiOut = { id: 'n', name: 'Régie vidéo', send: 'ndi', width: 1920, height: 1080 };
  const ndi = (e) => ({ loaded: true, error: '', outputs: e ? [{ outputId: 'n', ...e }] : [] });
  assert.deepEqual(short(outputStatus(ndiOut, { visible: false, ndi: ndi() })), [null, 'off:NDI']);
  assert.deepEqual(short(outputStatus(ndiOut, { visible: true, ndi: ndi({ active: true, connections: 2 }) })), [null, 'ok:NDI 2']);
  assert.match(outputStatus(ndiOut, { visible: true, ndi: ndi({ active: true, connections: 2 }) }).ndi.text, /2 récepteurs connectés/);
  assert.deepEqual(short(outputStatus(ndiOut, { visible: true, ndi: ndi({ active: true, connections: 0 }) })), [null, 'idle:NDI 0']);
  assert.deepEqual(short(outputStatus(ndiOut, { visible: true, ndi: ndi({ active: false, connections: 0 }) })), [null, 'warn:NDI arrêté']);
  assert.deepEqual(short(outputStatus(ndiOut, { visible: true, ndi: ndi({ active: false, error: 'port occupé' }) })), [null, 'warn:NDI en erreur']);
  assert.deepEqual(short(outputStatus(ndiOut, { visible: true, ndi: { loaded: false, error: 'bibliothèque absente', outputs: [] } })), [null, 'warn:NDI indisponible']);
  // Taille qui n'est pas une taille vidéo : signalée même quand un récepteur est connecté.
  const odd = outputStatus({ ...ndiOut, height: 375 }, { visible: true, ndi: ndi({ active: true, connections: 1 }) });
  assert.equal(odd.ndi.level, 'idle');
  assert.match(odd.ndi.text, /taille impaire/);
  // Écran + NDI : les deux états.
  const both = outputStatus({ ...scr, send: 'both' }, { visible: true, windows: [{ outputId: 'a', displayId: 22 }], displays, ndi: { loaded: true, outputs: [{ outputId: 'a', active: true, connections: 1 }] } });
  assert.deepEqual(short(both), ['ok:Écran 2', 'ok:NDI 1']);
});
