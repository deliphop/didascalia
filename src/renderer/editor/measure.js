// Largeur réelle des lignes à l'écran, mesurée avec la police des surtitres : taille générale × langue × cellule,
// italique de la langue, italique et gras des mots. Sert à trouver les lignes les plus longues et à vérifier
// qu'elles tiennent dans leur zone sur chaque sortie.

import { parseMarkup } from '../../shared/markup.js';
import { cssFontFamily } from '../../shared/render.js';
import { cellScale, resolveLayout, findById, numberTitles, outputScale } from '../../shared/model.js';

let ctx = null;
const cache = new Map();

function context() {
  if (!ctx) ctx = document.createElement('canvas').getContext('2d');
  return ctx;
}

function fontSpec(style, size, italic, bold) {
  return `${italic ? 'italic ' : ''}${bold ? 700 : style.fontWeight} ${Math.round(size * 10) / 10}px ${cssFontFamily(style.fontFamily)}`;
}

/** Charge les polices du spectacle avant de mesurer : sinon c'est la police de secours qui serait mesurée. */
export async function loadMeasureFonts(style) {
  if (typeof document === 'undefined' || !document.fonts) return;
  const fam = cssFontFamily(style.fontFamily);
  const specs = [`${style.fontWeight} 40px ${fam}`, `italic ${style.fontWeight} 40px ${fam}`, `700 40px ${fam}`, `italic 700 40px ${fam}`];
  try {
    await Promise.all(specs.map((s) => document.fonts.load(s, 'AÉaé')));
  } catch {
    // une police introuvable : la mesure se fait avec celle de secours, comme à l'écran
  }
}

/** Largeur (en pixels de la sortie) et nombre de caractères de chaque ligne d'un texte balisé. */
export function lineWidths(text, style, size, italic) {
  const c = context();
  const ls = Number(style.letterSpacing) || 0;
  if (cache.size > 60000) cache.clear();
  return parseMarkup(text).map((line) => {
    let width = 0;
    let chars = 0;
    for (const seg of line) {
      const font = fontSpec(style, size, italic || seg.i, seg.b);
      const key = `${font}|${seg.text}`;
      let w = cache.get(key);
      if (w === undefined) {
        c.font = font;
        w = c.measureText(seg.text).width;
        cache.set(key, w);
      }
      width += w;
      chars += seg.text.length;
    }
    return { width: width + ls * chars, chars, text: line.map((s) => s.text).join('') };
  });
}

const sizeFor = (style, lang, cue, langId) => style.fontSize * (Number(lang.sizeScale) || 1) * cellScale(cue, langId);

/**
 * Les surtitres d'une langue dont la ligne la plus large est la plus large (un surtitre n'apparaît qu'une fois).
 * Les surtitres désactivés ne comptent pas.
 */
export function longestLines(project, langId, n = 5) {
  const lang = findById(project.languages, langId);
  if (!lang) return [];
  const style = project.style;
  const numbers = numberTitles(project.cues);
  const best = [];
  for (const cue of project.cues) {
    if (cue.type !== 'title' || cue.cut) continue;
    const text = cue.texts[langId] || '';
    if (!text.trim()) continue;
    const widths = lineWidths(text, style, sizeFor(style, lang, cue, langId), !!lang.italic);
    let top = widths[0];
    for (const w of widths) if (w.width > top.width) top = w;
    if (best.length < n || top.width > best[best.length - 1].width) {
      best.push({ cueId: cue.id, number: numbers.get(cue.id), langId, width: top.width, chars: top.chars, text: top.text, size: cue.sizes && cue.sizes[langId] });
      best.sort((a, b) => b.width - a.width);
      if (best.length > n) best.pop();
    }
  }
  return best;
}

/** Largeur utile d'une zone : sa largeur moins les marges du fond (sauf sans fond). */
function usableWidth(style, block) {
  const pad = style.bgMode === 'none' ? 0 : 2 * (Number(style.padX) || 0);
  return Math.max(1, block.w - pad);
}

/**
 * Pour chaque sortie : la ligne qui prend la plus grande part de la largeur de sa zone (mise en page du surtitre,
 * langues de la sortie), et le nombre de surtitres dont une ligne ne tient pas (elle passera à la ligne à l'écran).
 */
export function widestPerOutput(project) {
  const style = project.style;
  const numbers = numberTitles(project.cues);
  return project.outputs.map((o) => {
    const only = Array.isArray(o.langs) && o.langs.length ? new Set(o.langs) : null;
    let best = null;
    let over = 0;
    for (const cue of project.cues) {
      if (cue.type !== 'title' || cue.cut) continue;
      const layout = resolveLayout(project, cue, null);
      let cueOver = false;
      for (const b of (layout && layout.blocks[o.id]) || []) {
        const avail = usableWidth(style, b);
        for (const langId of b.langs) {
          if (only && !only.has(langId)) continue;
          const text = cue.texts[langId] || '';
          if (!text.trim()) continue;
          const lang = findById(project.languages, langId);
          if (!lang) continue;
          for (const w of lineWidths(text, style, sizeFor(style, lang, cue, langId) * outputScale(o), !!lang.italic)) {
            const ratio = w.width / avail;
            if (ratio > 1) cueOver = true;
            if (!best || ratio > best.ratio) best = { cueId: cue.id, number: numbers.get(cue.id), langId, langName: lang.name, ratio, chars: w.chars, text: w.text };
          }
        }
      }
      if (cueOver) over++;
    }
    return { output: o, best, over };
  });
}
