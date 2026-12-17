// Document imprimable (PDF régie) : texte numéroté, langues côte à côte, repères de scène.

import { markupToHtml, escapeHtml, resolveColor } from './markup.js';
import { MARKER_KINDS, numberTitles, findById } from './model.js';

export function buildPrintHtml(project, opts = {}) {
  const langs = (opts.langs && opts.langs.length ? opts.langs : project.languages.map((l) => l.id))
    .map((id) => findById(project.languages, id))
    .filter(Boolean);
  const showCharacters = opts.showCharacters !== false && project.characters.length > 0;
  const showNotes = !!opts.showNotes;
  const showMarkers = opts.showMarkers !== false;
  const fontSize = Number(opts.fontSize) || 10;
  const numbers = numberTitles(project.cues);
  const palette = project.palette || [];
  const cols = 1 + (showCharacters ? 1 : 0) + langs.length + (showNotes ? 1 : 0);
  // Colonne des numéros élargie s'il y a des surtitres désactivés : la mention tient sur une ligne.
  const anyCut = project.cues.some((c) => c.type === 'title' && c.cut);
  const date = new Date().toLocaleDateString('fr-CH', { day: 'numeric', month: 'long', year: 'numeric' });

  const rows = [];
  for (const c of project.cues) {
    if (c.type === 'marker') {
      if (!showMarkers) continue;
      const kind = (MARKER_KINDS.find((k) => k.id === c.kind) || {}).label || '';
      rows.push(
        `<tr class="marker ${c.kind}"><td colspan="${cols}"><span class="kind">${escapeHtml(kind)}</span> ${escapeHtml(c.label)}</td></tr>`,
      );
      continue;
    }
    const ch = c.character ? findById(project.characters, c.character) : null;
    // Désactivé : barré, avec la mention, pour que le texte de la régie suive les coupes.
    let tr = `<tr${c.cut ? ' class="cut"' : ''}><td class="num">${numbers.get(c.id)}${c.cut ? '<span class="cut-label">désactivé</span>' : ''}</td>`;
    if (showCharacters) tr += `<td class="char">${ch ? escapeHtml(ch.name) : ''}</td>`;
    for (const l of langs) {
      // Couleurs : pas de texte en couleur sur papier blanc (illisible), mais un repère :
      // pastille pour la couleur de la cellule, soulignement pointillé pour les mots.
      const cell = resolveColor(c.colors && c.colors[l.id], palette);
      const swatch = cell ? `<span class="swatch" style="background:${cell}"></span>` : '';
      // Taille propre à la cellule : une mention discrète devant le texte.
      const size = c.sizes && Number(c.sizes[l.id]);
      const sizeMark = size ? `<span class="size-mark">${size} %</span>` : '';
      tr += `<td>${swatch}${sizeMark}${markupToHtml(c.texts[l.id] || '', { palette, colors: 'mark' })}</td>`;
    }
    if (showNotes) tr += `<td class="note">${escapeHtml(c.note || '')}</td>`;
    rows.push(tr + '</tr>');
  }

  // Charte, thème « Document » : fond blanc, texte #1a1426, violet pour les repères. Pas de tungstène :
  // rien n'est « à l'écran » sur papier. Polices et symbole fournis par le processus principal (opts.brand).
  const brand = opts.brand || {};
  const display = brand.fontFaces ? "'Didascalia UI', Helvetica, Arial, sans-serif" : 'Helvetica, Arial, sans-serif';
  const mono = brand.fontFaces ? "'Didascalia Mono', Menlo, Consolas, monospace" : 'Menlo, Consolas, monospace';
  const lockup = brand.symbol
    ? `<div class="lockup">${brand.symbol}<span>didascalia</span></div>`
    : '<div class="lockup"><span>didascalia</span></div>';

  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><title>${escapeHtml(project.title)}</title>
<style>
  ${brand.fontFaces || ''}
  @page { margin: 12mm 10mm 14mm 10mm; }
  body { font-family: ${display}; font-size: ${fontSize}pt; color: #1a1426; margin: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  header { display: flex; justify-content: space-between; align-items: flex-start; gap: 8mm; margin-bottom: 4mm; padding-bottom: 3mm; border-bottom: 0.8pt solid #dcd3ee; }
  h1 { font-size: ${fontSize + 10}pt; line-height: 1.15; font-weight: 700; letter-spacing: -0.01em; margin: 0 0 1.5mm; }
  .meta { color: #5a4d73; }
  .meta .n { font-family: ${mono}; font-weight: 500; }
  .lockup { display: flex; align-items: center; gap: 1.6mm; flex: none; color: #1a1426; }
  .lockup svg { width: 6.4mm; height: 6.4mm; display: block; }
  .lockup span { font-weight: 500; font-size: 13pt; line-height: 1; }
  table { border-collapse: collapse; width: 100%; table-layout: fixed; }
  thead { display: table-header-group; }
  th { text-align: left; border-bottom: 1.2pt solid #1a1426; padding: 1.5mm 2mm; font-size: ${fontSize - 2}pt; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: #5a4d73; }
  td { vertical-align: top; padding: 1.2mm 2mm; border-bottom: 0.4pt solid #dcd3ee; word-wrap: break-word; }
  tr { page-break-inside: avoid; }
  th.num, td.num { width: ${anyCut ? 18 : 12}mm; text-align: right; }
  td.num { font-family: ${mono}; font-weight: 500; font-size: ${fontSize - 0.5}pt; font-variant-numeric: tabular-nums; }
  th.char, td.char { width: 26mm; }
  td.char { font-size: ${fontSize - 1}pt; font-weight: 600; color: #5a4d73; }
  td.note { color: #5a4d73; }
  tr.marker td { background: #f6f3fb; font-weight: 600; padding-top: 2.5mm; border-bottom: 0.8pt solid #8c7bb0; }
  tr.marker.act td { background: #ece6f7; font-size: ${fontSize + 2}pt; font-weight: 700; }
  tr.marker.direction td { background: none; font-weight: 400; font-style: italic; color: #5a4d73; border-bottom-color: #dcd3ee; }
  tr.cut td { color: #8c7bb0; text-decoration: line-through; text-decoration-color: #8c7bb0; }
  tr.cut td.num { text-decoration: none; }
  .cut-label { display: block; white-space: nowrap; font-family: ${display}; font-size: ${fontSize - 3}pt; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: #5a4d73; }
  .colored { text-decoration: underline dotted; text-decoration-thickness: 1.4pt; text-underline-offset: 1.5pt; }
  .size-mark { display: inline-block; font-size: ${fontSize - 3}pt; font-weight: 600; color: #5a4d73; border: 0.5pt solid #8c7bb0; border-radius: 1mm; padding: 0 0.8mm; margin-right: 1.2mm; vertical-align: 0.2mm; }
  .swatch { display: inline-block; width: 2.4mm; height: 2.4mm; margin-right: 1.2mm; vertical-align: 0.1mm; border: 0.4pt solid #5a4d73; }
  .kind { font-size: ${fontSize - 2}pt; font-weight: 600; font-style: normal; text-transform: uppercase; letter-spacing: 0.05em; color: #5b3fa8; margin-right: 2mm; }
</style></head><body>
<header>
  <div>
    <h1>${escapeHtml(project.title)}</h1>
    <div class="meta"><span class="n">${numbers.size}</span> surtitres · ${langs.map((l) => escapeHtml(l.name)).join(', ')} · ${escapeHtml(date)}</div>
  </div>
  ${lockup}
</header>
<table><thead><tr><th class="num">N°</th>${showCharacters ? '<th class="char">Personnage</th>' : ''}${langs
    .map((l) => `<th>${escapeHtml(l.name)}</th>`)
    .join('')}${showNotes ? '<th>Note</th>' : ''}</tr></thead>
<tbody>${rows.join('\n')}</tbody></table>
</body></html>`;
}
