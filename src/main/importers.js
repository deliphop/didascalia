// Lecture des fichiers à importer : tableurs (.xlsx, .csv, .tsv), Word (.docx),
// texte (.txt) et sous-titres (.srt). L'analyse fine (colonnes, découpage) se fait
// ensuite dans l'interface, avec un aperçu.

import fs from 'node:fs/promises';
import path from 'node:path';
import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import mammoth from 'mammoth';
import { runsToMarkup } from '../shared/markup.js';

export const IMPORT_FILTERS = [
  { name: 'Fichiers pris en charge', extensions: ['xlsx', 'csv', 'tsv', 'txt', 'docx', 'srt', 'glypheo'] },
  { name: 'Tableur', extensions: ['xlsx', 'csv', 'tsv'] },
  { name: 'Glypheo (devient un nouveau spectacle)', extensions: ['glypheo'] },
  { name: 'Word', extensions: ['docx'] },
  { name: 'Texte', extensions: ['txt'] },
  { name: 'Sous-titres SRT', extensions: ['srt'] },
];

/** Décode du texte en UTF-8, ou en Windows-1252 (CSV d'Excel sous Windows) si l'UTF-8 est invalide. */
export function decodeText(buf) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    text = new TextDecoder('windows-1252').decode(buf);
  }
  return text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
}

/**
 * Couleur explicite d'une police Excel (#rrggbb), ou null. Le noir (couleur par défaut d'Excel)
 * et les couleurs de thème (impossibles à résoudre sans le thème du fichier) sont ignorés.
 */
function fontColor(font) {
  const a = font && font.color && font.color.argb;
  if (!a || typeof a !== 'string' || !/^[0-9a-f]{8}$/i.test(a)) return null;
  const hex = '#' + a.slice(2).toLowerCase();
  return hex === '#000000' ? null : hex;
}

/** Couleur de la cellule (police de la cellule, ou couleur commune à tout le texte enrichi). */
function cellColorOf(cell) {
  const own = fontColor(cell.font);
  if (own) return own;
  const v = cell.value;
  if (v && typeof v === 'object' && v.richText) {
    const runs = v.richText.filter((r) => (r.text || '').trim());
    const cols = new Set(runs.map((r) => fontColor(r.font)));
    if (runs.length && cols.size === 1 && !cols.has(null)) return [...cols][0];
  }
  return null;
}

/** Texte barré (police de la cellule, ou tout le texte enrichi) : l'export marque ainsi les surtitres désactivés. */
function isStruck(cell) {
  if (cell.font && cell.font.strike) return true;
  const v = cell.value;
  if (v && typeof v === 'object' && v.richText) {
    const runs = v.richText.filter((r) => (r.text || '').trim());
    return runs.length > 0 && runs.every((r) => r.font && r.font.strike);
  }
  return false;
}

function cellToMarkup(cell) {
  let v = cell.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'object' && v.richText) {
    const cellHex = cellColorOf(cell);
    return runsToMarkup(
      v.richText.map((r) => {
        const c = fontColor(r.font);
        // Un passage de la couleur de la cellule n'a pas besoin de balise : la cellule la porte.
        return { text: r.text || '', italic: !!(r.font && r.font.italic), bold: !!(r.font && r.font.bold), color: c && c !== cellHex ? c : null };
      }),
    ).replace(/\r\n?/g, '\n');
  }
  if (typeof v === 'object' && 'result' in v) v = v.result;
  if (typeof v === 'object' && v && 'text' in v) v = v.text;
  if (v instanceof Date) v = v.toISOString().slice(0, 10);
  if (typeof v === 'object' && v && v.error) v = '';
  let s = String(v ?? '').replace(/\r\n?/g, '\n');
  const f = cell.font || {};
  if (s && f.italic) s = runsToMarkup([{ text: s, italic: true, bold: !!f.bold }]);
  else if (s && f.bold) s = runsToMarkup([{ text: s, bold: true }]);
  return s;
}

function trimRows(rows) {
  const isEmpty = (r) => !r || r.every((c) => !String(c ?? '').trim());
  while (rows.length && isEmpty(rows[rows.length - 1])) rows.pop();
  const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
  // Retire les colonnes vides à droite.
  let w = width;
  while (w > 0 && rows.every((r) => !String(r[w - 1] ?? '').trim())) w--;
  return rows.map((r) => Array.from({ length: w }, (_, i) => String(r[i] ?? '')));
}

async function readXlsx(buf) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const sheets = [];
  wb.eachSheet((ws) => {
    const rows = [];
    const colors = [];
    const strikes = [];
    const colCount = ws.columnCount;
    for (let r = 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const cells = [];
      const cols = [];
      const st = [];
      for (let c = 1; c <= colCount; c++) {
        const cell = row.getCell(c);
        const text = cellToMarkup(cell);
        cells.push(text);
        cols.push(cellColorOf(cell));
        st.push(!!text.trim() && isStruck(cell));
      }
      rows.push(cells);
      colors.push(cols);
      strikes.push(st);
    }
    const trimmed = trimRows(rows);
    // Couleurs de cellule et texte barré, alignés sur les lignes et colonnes gardées.
    const w = trimmed.length ? trimmed[0].length : 0;
    const cellColors = colors.slice(0, trimmed.length).map((r) => r.slice(0, w));
    const struck = strikes.slice(0, trimmed.length).map((r) => r.slice(0, w));
    if (trimmed.length)
      sheets.push({
        name: ws.name,
        rows: trimmed,
        colors: cellColors.some((r) => r.some(Boolean)) ? cellColors : null,
        struck: struck.some((r) => r.some(Boolean)) ? struck : null,
      });
  });
  return sheets;
}

function readCsv(text, ext) {
  const res = Papa.parse(text, { delimiter: ext === '.tsv' ? '\t' : '', skipEmptyLines: false });
  return [{ name: 'Feuille 1', rows: trimRows(res.data.map((r) => r.map((c) => String(c ?? '')))) }];
}

function readSrt(text) {
  const blocks = text.split(/\n\s*\n/);
  const rows = [];
  for (const b of blocks) {
    const lines = b.split('\n').filter((l) => l.trim() !== '');
    const tIdx = lines.findIndex((l) => /-->/.test(l));
    if (tIdx < 0) continue;
    const body = lines.slice(tIdx + 1).join('\n');
    rows.push([body.replace(/<\/?(?!i>|b>|\/i>|\/b>)[^>]+>/g, '')]);
  }
  return [{ name: 'SRT', rows }];
}

export async function readImportFile(file) {
  const ext = path.extname(file).toLowerCase();
  const buf = await fs.readFile(file);
  const fileName = path.basename(file);
  if (ext === '.xlsx') return { kind: 'table', fileName, sheets: await readXlsx(buf) };
  if (ext === '.csv' || ext === '.tsv') return { kind: 'table', fileName, sheets: readCsv(decodeText(buf), ext) };
  if (ext === '.srt') return { kind: 'table', fileName, sheets: readSrt(decodeText(buf)) };
  if (ext === '.docx') {
    const res = await mammoth.convertToHtml({ buffer: buf });
    return { kind: 'html', fileName, html: res.value };
  }
  if (ext === '.txt') return { kind: 'text', fileName, text: decodeText(buf) };
  if (ext === '.xls') throw new Error("L'ancien format .xls n'est pas pris en charge : enregistrez le fichier en .xlsx depuis Excel.");
  if (ext === '.doc') throw new Error("L'ancien format .doc n'est pas pris en charge : enregistrez le fichier en .docx depuis Word.");
  throw new Error(`Format non pris en charge : ${ext || 'inconnu'}`);
}
