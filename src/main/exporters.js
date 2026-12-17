// Exports : PDF régie, tableur (.xlsx, .csv) et texte (.txt).

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import { BrowserWindow } from 'electron';
import { buildPrintHtml } from '../shared/print.js';
import { parseMarkup, stripMarkup, resolveColor } from '../shared/markup.js';
import { MARKER_KINDS, numberTitles, findById } from '../shared/model.js';

export const EXPORT_FORMATS = {
  pdf: { name: 'PDF', extensions: ['pdf'] },
  xlsx: { name: 'Tableur Excel', extensions: ['xlsx'] },
  csv: { name: 'CSV', extensions: ['csv'] },
  txt: { name: 'Texte', extensions: ['txt'] },
};

/** Colonnes communes aux exports tableur ; l'import les reconnaît automatiquement. */
function tableRows(project, langIds) {
  const langs = langIds.map((id) => findById(project.languages, id)).filter(Boolean);
  const numbers = numberTitles(project.cues);
  const header = ['N°', 'Personnage', ...langs.map((l) => l.name), 'Note', 'Repère'];
  const rows = project.cues.map((c) => {
    if (c.type === 'marker') {
      const kind = (MARKER_KINDS.find((k) => k.id === c.kind) || {}).label || 'Repère';
      return { marker: true, cells: ['', '', ...langs.map(() => ''), '', `${kind} : ${c.label}`] };
    }
    const ch = c.character ? findById(project.characters, c.character) : null;
    return {
      marker: false,
      cut: !!c.cut,
      cellColors: langs.map((l) => resolveColor(c.colors && c.colors[l.id], project.palette || [])),
      cells: [numbers.get(c.id), ch ? ch.name : '', ...langs.map((l) => c.texts[l.id] || ''), c.note || '', ''],
    };
  });
  return { header, rows, langCount: langs.length };
}

const argb = (hex) => 'FF' + hex.slice(1).toUpperCase();

/**
 * Texte balisé → cellule Excel : italique, gras, mots en couleur (texte enrichi), couleur de la cellule.
 * L'import relit tout cela : couleur de police de la cellule = couleur de la cellule, mots colorés = <c=…>.
 */
function markupToRichText(text, cellHex, palette, cut = false) {
  const runs = [];
  let styled = false;
  parseMarkup(text).forEach((line, idx) => {
    if (idx > 0) runs.push({ text: '\n', font: cellHex || cut ? { ...(cellHex ? { color: { argb: argb(cellHex) } } : {}), ...(cut ? { strike: true } : {}) } : undefined });
    for (const s of line) {
      const wordHex = s.c ? resolveColor(s.c, palette) : null;
      if (s.i || s.b || wordHex) styled = true;
      const font = {};
      if (s.i) font.italic = true;
      if (s.b) font.bold = true;
      if (cut) font.strike = true; // Excel applique la police de chaque passage, pas celle de la cellule
      if (wordHex || cellHex) font.color = { argb: argb(wordHex || cellHex) };
      runs.push({ text: s.text, font: Object.keys(font).length ? font : undefined });
    }
  });
  if (!styled) return stripMarkup(text);
  return { richText: runs };
}

async function exportXlsx(project, file, opts) {
  const { header, rows, langCount } = tableRows(project, opts.langs);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Didascalia';
  const ws = wb.addWorksheet('Surtitres', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = header.map((h, i) => ({
    header: h,
    width: i === 0 ? 6 : i === 1 ? 16 : i < 2 + langCount ? 48 : 30,
  }));
  ws.getRow(1).font = { bold: true };
  const palette = project.palette || [];
  for (const r of rows) {
    const row = ws.addRow(r.cells.map((v, i) => (i >= 2 && i < 2 + langCount ? markupToRichText(String(v), r.cellColors && r.cellColors[i - 2], palette, !!r.cut) : v)));
    row.alignment = { wrapText: true, vertical: 'top' };
    if (!r.marker) {
      for (let k = 0; k < langCount; k++) {
        const hex = r.cellColors && r.cellColors[k];
        // Désactivé : texte barré (sans couleur, pour ne pas revenir comme couleur de cellule à l'import).
        if (hex || r.cut) row.getCell(3 + k).font = { ...(hex ? { color: { argb: argb(hex) } } : {}), ...(r.cut ? { strike: true } : {}) };
      }
    }
    if (r.marker) {
      row.font = { bold: true };
      row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEEEEE' } };
    }
  }
  await wb.xlsx.writeFile(file);
}

async function exportCsv(project, file, opts) {
  const { header, rows } = tableRows(project, opts.langs);
  const csv = Papa.unparse([header, ...rows.map((r) => r.cells)], { newline: '\r\n' });
  await fs.writeFile(file, '﻿' + csv, 'utf8');
}

async function exportTxt(project, file, opts) {
  const lang = opts.langs[0];
  const numbers = numberTitles(project.cues);
  const out = [];
  for (const c of project.cues) {
    if (c.type === 'marker') {
      out.push(`=== ${c.label} ===`, '');
      continue;
    }
    out.push(`[${numbers.get(c.id)}]`, stripMarkup(c.texts[lang] || ''), '');
  }
  await fs.writeFile(file, out.join(os.EOL === '\r\n' ? '\r\n' : '\n'), 'utf8');
}

/** Polices de la charte en data URL et symbole « clair » pour le PDF régie (thème Document). */
async function printBrand() {
  const dir = __dirname; // dist/ : main.cjs, fonts/, brand/
  const face = async (family, file, weights) => {
    const data = await fs.readFile(path.join(dir, 'fonts', file));
    return `@font-face { font-family: '${family}'; font-weight: ${weights}; font-style: normal; src: url(data:font/woff2;base64,${data.toString('base64')}) format('woff2'); }`;
  };
  try {
    const fontFaces = (
      await Promise.all([
        face('Didascalia UI', 'space-grotesk-latin-wght-normal.woff2', '300 700'),
        face('Didascalia UI', 'space-grotesk-latin-ext-wght-normal.woff2', '300 700'),
        face('Didascalia Mono', 'jetbrains-mono-latin-wght-normal.woff2', '100 800'),
      ])
    ).join('\n');
    const symbol = (await fs.readFile(path.join(dir, 'brand', 'didascalia-symbole-clair.svg'), 'utf8'))
      .replace(/<title>.*?<\/title>/, '')
      .replace(/role="img"/, 'aria-hidden="true"');
    return { fontFaces, symbol };
  } catch (e) {
    console.error('Charte du PDF indisponible, polices système utilisées', e);
    return {};
  }
}

async function exportPdf(project, file, opts) {
  const html = buildPrintHtml(project, { ...opts, brand: await printBrand() });
  const tmp = path.join(os.tmpdir(), `didascalia-impression-${process.pid}.html`);
  await fs.writeFile(tmp, html, 'utf8');
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try {
    await win.loadFile(tmp);
    const pdf = await win.webContents.printToPDF({
      pageSize: 'A4',
      landscape: opts.landscape !== false,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate:
        '<div style="font-size:8px;width:100%;text-align:center;color:#5a4d73;font-family:Helvetica,Arial,sans-serif">didascalia · <span class="pageNumber"></span> / <span class="totalPages"></span></div>',
      margins: { top: 0.45, bottom: 0.55, left: 0.4, right: 0.4 },
    });
    await fs.writeFile(file, pdf);
  } finally {
    win.destroy();
    fs.unlink(tmp).catch(() => {});
  }
}

export async function runExport(format, project, file, opts) {
  const o = { ...opts, langs: opts.langs && opts.langs.length ? opts.langs : project.languages.map((l) => l.id) };
  if (format === 'pdf') return exportPdf(project, file, o);
  if (format === 'xlsx') return exportXlsx(project, file, o);
  if (format === 'csv') return exportCsv(project, file, o);
  if (format === 'txt') return exportTxt(project, file, o);
  throw new Error('Format inconnu');
}
