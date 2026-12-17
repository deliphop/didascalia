// Cellule du tableau au repos : le texte comme sur scène (italique, gras, couleurs), sans les balises.
// Les balises ne réapparaissent que dans la cellule où l'on écrit (voir grid.jsx).
import { parseMarkup, resolveColor, escapeHtml } from '../../shared/markup.js';

// Surface des colonnes du tableau : la référence de lisibilité (le fond de page, plus sombre, est plus favorable).
const SURFACE = [0x1b, 0x14, 0x28];

function luminance([r, g, b]) {
  const f = (c) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function rgb(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Contraste d'une couleur de scène sur la surface du tableau (1 à 21). */
export function contrastOnUi(hex) {
  const c = rgb(hex);
  if (!c) return 0;
  const a = luminance(c);
  const b = luminance(SURFACE);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Lisible telle quelle dans l'interface (3:1, le minimum pour du texte de cette taille en gras ou en couleur de repère). */
export const readableOnUi = (hex) => contrastOnUi(hex) >= 3;

/**
 * Couleur de base d'une cellule, dans l'ordre de la scène : cellule, personnage, langue, couleur générale.
 * (Les mots en couleur passent devant, dans cellHtml.)
 */
export function baseColor({ cue, lang, character, palette, styleColor }) {
  return (
    resolveColor(cue.colors && cue.colors[lang.id], palette) ||
    resolveColor(character && character.color, palette) ||
    resolveColor(lang.color, palette) ||
    resolveColor(styleColor, palette) ||
    '#ffffff'
  );
}

/** HTML d'une cellule : mots en couleur dans leur couleur si elle est lisible, sinon soulignés de leur couleur. */
export function cellHtml(text, palette) {
  return parseMarkup(text)
    .map((line) =>
      line
        .map((seg) => {
          let h = escapeHtml(seg.text);
          if (seg.i) h = `<i>${h}</i>`;
          if (seg.b) h = `<b>${h}</b>`;
          const hex = seg.c ? resolveColor(seg.c, palette) : null;
          if (hex) {
            h = readableOnUi(hex)
              ? `<span class="wc" style="color:${hex}">${h}</span>`
              : `<span class="wc lowc" style="text-decoration-color:${hex}" title="Couleur ${escapeHtml(seg.c)} (trop sombre pour l’interface)">${h}</span>`;
          }
          return h;
        })
        .join(''),
    )
    .join('\n');
}
