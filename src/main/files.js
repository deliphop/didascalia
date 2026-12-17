// Lecture et écriture des projets, copies de secours, sauvegarde automatique, réglages.

import fs from 'node:fs/promises';
import fss from 'node:fs';
import path from 'node:path';
import { FORMAT, LEGACY_FORMATS, FILE_EXTENSION, normalizeProject } from '../shared/model.js';

let userDir = '';
export function setUserDir(dir) {
  userDir = dir;
}

const pad = (n) => String(n).padStart(2, '0');
function stamp(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}h${pad(d.getMinutes())}m${pad(d.getSeconds())}`;
}

/** Lit un projet. info.version reçoit le numéro de format du fichier (pour signaler un fichier plus récent). */
export async function readProject(file, info = {}) {
  const raw = await fs.readFile(file, 'utf8');
  let data;
  try {
    data = JSON.parse(raw.replace(/^﻿/, ''));
  } catch {
    throw new Error("Ce fichier n'est pas un projet Didascalia lisible (contenu JSON invalide).");
  }
  if (!data || (data.format !== FORMAT && !LEGACY_FORMATS.includes(data.format) && !Array.isArray(data.cues))) {
    throw new Error("Ce fichier n'est pas un projet Didascalia.");
  }
  info.version = Number(data.version) || 1;
  return normalizeProject(data);
}

/** Écriture sûre : fichier temporaire puis renommage, et copie de l'ancienne version. */
export async function writeProject(file, project) {
  const data = JSON.stringify(project, null, 1);
  if (fss.existsSync(file)) await backup(file).catch((e) => console.error('Copie de secours impossible', e));
  const tmp = `${file}.tmp-${process.pid}`;
  const fh = await fs.open(tmp, 'w');
  try {
    await fh.writeFile(data, 'utf8');
    await fh.sync();
  } finally {
    await fh.close();
  }
  await fs.rename(tmp, file);
}

export function backupDir(file) {
  const base = path.basename(file).replace(/\.[^.]+$/, '');
  return path.join(userDir, 'Copies de secours', base);
}

async function backup(file) {
  const dir = backupDir(file);
  await fs.mkdir(dir, { recursive: true });
  const base = path.basename(file).replace(/\.[^.]+$/, '');
  await fs.copyFile(file, path.join(dir, `${base} ${stamp()}.${FILE_EXTENSION}`));
  // Les copies .surt d'avant le changement de nom comptent dans la rotation.
  const list = (await fs.readdir(dir)).filter((f) => /\.(dida|surt)$/.test(f)).sort();
  const keep = 30;
  for (const old of list.slice(0, Math.max(0, list.length - keep))) await fs.unlink(path.join(dir, old)).catch(() => {});
}

const autosaveFile = () => path.join(userDir, 'recuperation.json');

export async function writeAutosave(project, filePath) {
  const tmp = autosaveFile() + '.tmp';
  await fs.writeFile(tmp, JSON.stringify({ filePath, savedAt: new Date().toISOString(), project }), 'utf8');
  await fs.rename(tmp, autosaveFile());
}

export async function readAutosave() {
  try {
    const data = JSON.parse(await fs.readFile(autosaveFile(), 'utf8'));
    if (!data || !data.project) return null;
    return { filePath: data.filePath || null, savedAt: data.savedAt, project: normalizeProject(data.project) };
  } catch {
    return null;
  }
}

export function clearAutosaveSync() {
  try {
    fss.unlinkSync(autosaveFile());
  } catch {}
}

const settingsFile = () => path.join(userDir, 'reglages.json');
let settingsCache = null;

export function loadSettings() {
  if (settingsCache) return settingsCache;
  try {
    settingsCache = JSON.parse(fss.readFileSync(settingsFile(), 'utf8'));
  } catch {
    settingsCache = {};
  }
  settingsCache.recent = Array.isArray(settingsCache.recent) ? settingsCache.recent : [];
  return settingsCache;
}

export function saveSettings(patch) {
  const s = { ...loadSettings(), ...patch };
  settingsCache = s;
  try {
    fss.mkdirSync(userDir, { recursive: true });
    fss.writeFileSync(settingsFile(), JSON.stringify(s, null, 2));
  } catch (e) {
    console.error('Réglages', e);
  }
  return s;
}

export function addRecent(file) {
  const s = loadSettings();
  const recent = [file, ...s.recent.filter((f) => f !== file)].slice(0, 10);
  saveSettings({ recent, lastFile: file });
}

const sessionFile = () => path.join(userDir, 'position.json');
let sessionTimer = null;
export function saveSessionSoon(data) {
  clearTimeout(sessionTimer);
  sessionTimer = setTimeout(() => {
    fs.writeFile(sessionFile(), JSON.stringify(data)).catch(() => {});
  }, 300);
}
export function readSession() {
  try {
    return JSON.parse(fss.readFileSync(sessionFile(), 'utf8'));
  } catch {
    return null;
  }
}
