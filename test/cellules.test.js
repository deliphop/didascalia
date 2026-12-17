// Cellules du tableau rendues comme sur scène : couleurs, lisibilité, pas de balises visibles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cellHtml, readableOnUi, baseColor, contrastOnUi } from '../src/renderer/editor/cellview.js';
import { stripMarkup } from '../src/shared/markup.js';

const palette = [
  { id: 'p1', name: 'Jaune', color: '#ffe14d' },
  { id: 'p2', name: 'Nuit', color: '#123456' },
];
const text = (html) => html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

test('Le texte affiché est le texte sans balises, caractère pour caractère', () => {
  for (const t of ['Un <c=Jaune>mot</c> en <i>italique</i>', '<b>Gras</b>\nligne <c=#ff0000>deux</c>', 'a < b & c > d', '']) {
    assert.equal(text(cellHtml(t, palette)), stripMarkup(t));
  }
});

test('Mots en couleur : lisibles en couleur, trop sombres soulignés de leur couleur', () => {
  const h = cellHtml('<c=Jaune>clair</c> <c=Nuit>sombre</c>', palette);
  assert.match(h, /<span class="wc" style="color:#ffe14d">clair<\/span>/);
  assert.match(h, /<span class="wc lowc" style="text-decoration-color:#123456"[^>]*>sombre<\/span>/);
  assert.ok(readableOnUi('#ffffff') && readableOnUi('#ffe14d') && !readableOnUi('#123456') && !readableOnUi('#000000'));
  assert.ok(contrastOnUi('#ffffff') > 15);
});

test('Le HTML d’une cellule ne laisse rien passer', () => {
  const h = cellHtml('<c=Jaune><img src=x onerror=alert(1)></c> <script>x</script>', palette);
  assert.ok(!/<img|<script/i.test(h), h);
});

test('Couleur de base d’une cellule : cellule, puis personnage, puis langue, puis couleur générale', () => {
  const lang = { id: 'fr', color: 'Jaune' };
  const cue = { colors: {} };
  assert.equal(baseColor({ cue, lang: { id: 'fr', color: '' }, character: null, palette, styleColor: '#ffffff' }), '#ffffff');
  assert.equal(baseColor({ cue, lang, character: null, palette, styleColor: '#ffffff' }), '#ffe14d');
  assert.equal(baseColor({ cue, lang, character: { color: '#00ff00' }, palette, styleColor: '#ffffff' }), '#00ff00');
  assert.equal(baseColor({ cue: { colors: { fr: '#ff0000' } }, lang, character: { color: '#00ff00' }, palette, styleColor: '#ffffff' }), '#ff0000');
});
