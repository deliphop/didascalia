// Menu du clic droit dans l'éditeur : orthographe, presse-papiers, mise en forme des cellules.
// Le modèle de menu est construit ici sans dépendre d'Electron, pour pouvoir le tester.

import zlib from 'node:zlib';
import { normalizeHex } from '../shared/markup.js';

// --- Pastille de couleur (PNG 14 × 14) pour les entrées de la palette --------------

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** PNG d'un carré de couleur avec un fin contour gris (visible sur fond clair comme sombre). */
export function swatchPng(hex, size = 14) {
  const h = normalizeHex(hex) || '#ffffff';
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    raw[row] = 0; // pas de filtre
    for (let x = 0; x < size; x++) {
      const edge = x === 0 || y === 0 || x === size - 1 || y === size - 1;
      const o = row + 1 + x * 4;
      raw[o] = edge ? 128 : r;
      raw[o + 1] = edge ? 128 : g;
      raw[o + 2] = edge ? 128 : b;
      raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // 8 bits par canal
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Modèle du menu contextuel.
 * params : paramètres de l'événement « context-menu » d'Electron.
 * ctx : contexte fourni par l'éditeur ({ cell: { id, lang, start, end, hasSelection, review, cut, size } } ou null).
 * palette : couleurs du spectacle. act(action, arg) : envoie l'action à l'éditeur.
 * spell : { replace(word), learn(word) }. icon(hex) : image de pastille (ou null).
 */
export function contextTemplate({ params, ctx, palette = [], act, spell, icon = () => undefined }) {
  const t = [];
  const sep = () => t.length && t[t.length - 1].type !== 'separator' && t.push({ type: 'separator' });
  if (params.misspelledWord) {
    const sug = (params.dictionarySuggestions || []).slice(0, 6);
    for (const w of sug) t.push({ label: w, click: () => spell.replace(w) });
    if (!sug.length) t.push({ label: 'Aucune suggestion', enabled: false });
    t.push({ label: `Ajouter « ${params.misspelledWord} » au dictionnaire`, click: () => spell.learn(params.misspelledWord) });
    sep();
  }
  const f = params.editFlags || {};
  if (params.isEditable) {
    t.push({ role: 'cut', label: 'Couper', enabled: !!f.canCut });
    t.push({ role: 'copy', label: 'Copier', enabled: !!f.canCopy });
    t.push({ role: 'paste', label: 'Coller', enabled: !!f.canPaste });
    t.push({ role: 'selectAll', label: 'Tout sélectionner' });
  } else if (params.selectionText) {
    t.push({ role: 'copy', label: 'Copier' });
  }
  const cell = ctx && ctx.cell;
  if (cell) {
    const colors = (kind, none) => [
      ...palette.map((c) => ({ label: c.name, icon: icon(c.color), click: () => act(kind, c.name) })),
      ...(palette.length ? [{ type: 'separator' }] : []),
      { label: 'Autre couleur…', click: () => act(`${kind}-custom`) },
      { label: none, click: () => act(kind, null) },
    ];
    sep();
    t.push({ label: 'Italique', click: () => act('italic') });
    t.push({ label: 'Gras', click: () => act('bold') });
    t.push({
      label: 'Couleur des mots sélectionnés',
      enabled: !!cell.hasSelection,
      submenu: colors('color-words', 'Retirer la couleur des mots'),
    });
    t.push({ label: 'Couleur de la cellule', submenu: colors('color-cell', 'Couleur de la langue (par défaut)') });
    const size = Number(cell.size) || 100;
    const sizes = [70, 80, 90, 100, 110, 125, 150];
    if (!sizes.includes(size)) sizes.push(size);
    t.push({
      label: 'Taille de la cellule',
      submenu: sizes
        .sort((a, b) => a - b)
        .map((n) => ({ label: n === 100 ? '100 % (taille de la langue)' : `${n} %`, type: 'radio', checked: n === size, click: () => act('size-cell', n) })),
    });
    sep();
    t.push({ label: 'À revoir', type: 'checkbox', checked: !!cell.review, click: () => act('review') });
    t.push({ label: 'Désactivé (le GO passe par-dessus)', type: 'checkbox', checked: !!cell.cut, click: () => act('cut') });
  }
  while (t.length && t[t.length - 1].type === 'separator') t.pop();
  return t;
}
