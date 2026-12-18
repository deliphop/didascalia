// Processus principal de Didascalia : fenêtres, fichiers, moteur de spectacle,
// pilotage (OSC, MIDI, télécommande web) et exports.

import { app, BrowserWindow, ipcMain, dialog, Menu, shell, session, screen, nativeImage, net } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { defaultProject, FILE_EXTENSION, PROJECT_EXTENSIONS, isProjectFile, APP_NAME, findById, normalizeProject, newerFormatNotice } from '../shared/model.js';
import { stripMarkup } from '../shared/markup.js';
import { ShowEngine } from './show.js';
import { OscServer, oscToCommand } from './osc.js';
import { RemoteServer } from './remote.js';
import { OutputManager, listDisplays } from './outputs.js';
import {
  setUserDir,
  readProject,
  writeProject,
  writeAutosave,
  readAutosave,
  clearAutosaveSync,
  loadSettings,
  saveSettings,
  addRecent,
  saveSessionSoon,
  readSession,
  backupDir,
} from './files.js';
import { readImportFile, IMPORT_FILTERS } from './importers.js';
import { readGlypheoFile, isGlypheoFile, GLYPHEO_EXTENSION } from './glypheo.js';
import { runExport, EXPORT_FORMATS } from './exporters.js';
import { Recorder } from './recorder.js';
import { NdiManager } from './ndi.js';
import { Updater } from './updater.js';
import { contextTemplate, swatchPng } from './context-menu.js';
import { planSends, planTest } from '../shared/oscout.js';
import { segmentsFromRecording, estimatedSegments, buildSrt } from '../shared/srt.js';

const DIST = __dirname;
const PRELOAD = path.join(DIST, 'preload.cjs');

/** Variables d'environnement de test : DIDASCALIA_… (ou SURTITREUR_…, l'ancien nom). */
const env = (k) => process.env[`DIDASCALIA_${k}`] ?? process.env[`SURTITREUR_${k}`];

if (env('NO_SANDBOX')) app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.setName(APP_NAME);

// --- État global -------------------------------------------------------------

let project = defaultProject();
let filePath = null;
let dirty = false;
let mainWin = null;
let midiWin = null;
let quitting = false;
let restoredNotice = '';
let midiLearn = null;
let midiStatus = { devices: [], error: '', lastMessage: '' };

const engine = new ShowEngine();
const outputs = new OutputManager({
  preload: PRELOAD,
  htmlFile: path.join(DIST, 'output.html'),
  identifyFile: path.join(DIST, 'identify.html'),
  regieDisplay: () => (mainWin && !mainWin.isDestroyed() ? screen.getDisplayMatching(mainWin.getBounds()).id : null),
  onChange: () => {
    // Sorties masquées : la mire de réglage s'arrête avec elles.
    if (!outputs.isVisible()) clearMire();
    sendOutputsState();
    ndi.sync(project, outputs.isVisible());
    remote.broadcast(remoteState(engine.snapshot()));
    buildMenu();
  },
});
const ndi = new NdiManager({
  preload: PRELOAD,
  htmlFile: path.join(DIST, 'output.html'),
  onStatus: () => sendStatusSoon(),
});
/** Envoie un message à toutes les sorties : fenêtres à l'écran et rendus NDI. */
function broadcastOutputs(channel, payload) {
  outputs.broadcast(channel, payload);
  ndi.broadcast(channel, payload);
}
/** Ouvre, ferme ou ajuste les sorties à l'écran et les sources NDI. */
function syncOutputs() {
  outputs.sync(project);
  ndi.sync(project, outputs.isVisible());
  sendOutputsState();
}
/** État réel des sorties pour la régie : affichées ou non, et fenêtres ouvertes (sur quel écran). */
const outputsState = () => ({ visible: outputs.isVisible(), windows: outputs.status() });
function sendOutputsState() {
  sendMain('outputs:state', outputsState());
}

// --- Mire de réglage ---------------------------------------------------------------------------
// Elle remplace le surtitre sur les sorties désignées (écrans, NDI, aperçus de la régie). Elle ne passe pas par le
// moteur de spectacle : ni REC, ni OSC, ni télécommande. Toute commande de spectacle (GO, Précédent, Aller à, NOIR…),
// le masquage des sorties et l'ouverture d'un spectacle l'arrêtent.
let mire = null; // identifiants des sorties qui affichent la mire, ou null
const showState = (s = engine.snapshot()) => (mire ? { ...s, mire } : s);
function pushShowState() {
  const s = showState();
  sendMain('show:state', s);
  broadcastOutputs('show:state', s);
}
function setMire(ids) {
  const known = new Set(((project && project.outputs) || []).map((o) => o.id));
  const list = Array.isArray(ids) ? [...new Set(ids.filter((id) => known.has(id)))] : [];
  mire = list.length ? list : null;
  pushShowState();
  return mire || [];
}
function clearMire() {
  if (!mire) return;
  mire = null;
  pushShowState();
}
const osc = new OscServer((msg) => {
  const c = oscToCommand(msg);
  if (c) runCommand(c.cmd, c.arg);
});
const remote = new RemoteServer({ staticDir: DIST, onCommand: (cmd, arg) => runCommand(cmd, arg) });
osc.onStatus = () => sendStatusSoon();
remote.onStatus = () => sendStatusSoon();

function sendMain(channel, payload) {
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send(channel, payload);
}

const configOf = (p) => {
  const { cues, ...rest } = p;
  void cues;
  return rest;
};

// --- Moteur de spectacle -----------------------------------------------------

let recorder = null; // créé au démarrage, une fois le dossier utilisateur connu
let lastOscState = null; // dernier état vu par l'envoi OSC (surtitre affiché, noir)
engine.on('state', (s) => {
  if (recorder) recorder.record(s);
  // Une commande de spectacle arrête la mire de réglage : le surtitre reprend sa place.
  if (mire && s.cause !== 'update') mire = null;
  sendMain('show:state', showState(s));
  broadcastOutputs('show:state', showState(s));
  remote.broadcast(remoteState(s));
  saveSessionSoon({ projectId: project.id, currentId: s.currentId });
  // Envoi OSC : messages des événements et du surtitre qui s'affiche (rien si l'envoi n'est pas armé).
  try {
    for (const m of planSends(project, lastOscState, s)) sendOsc(m);
  } catch (err) {
    console.error('Envoi OSC', err);
  }
  lastOscState = { currentId: s.currentId, blackout: s.blackout };
});

// --- Envoi OSC -------------------------------------------------------------------------------------------------
// État par destination : dernier envoi, nombre de messages, dernière erreur détectable de notre côté
// (l'UDP ne dit jamais si le message a été reçu).
const oscOutStatus = {};
const OSC_ERRORS = {
  ENOTFOUND: 'adresse introuvable',
  EAI_AGAIN: 'adresse introuvable (pas de réseau ?)',
  EHOSTUNREACH: 'machine injoignable',
  ENETUNREACH: 'réseau injoignable',
  EADDRNOTAVAIL: 'adresse non disponible',
  EACCES: 'envoi refusé (adresse de diffusion ?)',
  ERR_SOCKET_BAD_PORT: 'port invalide',
};
function oscErrorText(err) {
  if (!err) return '';
  return OSC_ERRORS[err.code] || err.message || String(err);
}
function sendOsc(m, done = () => {}) {
  osc.send(m.dest.host, m.dest.port, m.address, m.args, (err) => {
    const st = oscOutStatus[m.dest.id] || { count: 0 };
    oscOutStatus[m.dest.id] = { count: st.count + 1, at: Date.now(), error: oscErrorText(err), last: m.address };
    sendStatusSoon();
    done(err);
  });
}
ipcMain.handle('oscout:test', (_e, message) => {
  const plan = planTest(project, engine.snapshot(), message);
  if (plan.error) return { ok: false, error: plan.error };
  return new Promise((resolve) => {
    sendOsc(plan, (err) =>
      resolve({ ok: !err, error: oscErrorText(err), address: plan.address, args: plan.args.map((a) => a.value), dest: plan.dest.name }),
    );
  });
});

function remoteState(s) {
  const langs = project.languages.map((l) => ({ id: l.id, name: l.name }));
  const pack = (cue) =>
    cue ? langs.map((l) => ({ name: l.name, text: stripMarkup(cue.texts[l.id] || '') })) : null;
  const layout = s.layoutId ? findById(project.layouts, s.layoutId) : null;
  const bg = s.bgId ? findById(project.backgrounds, s.bgId) : null;
  return {
    title: project.title,
    number: s.number,
    total: s.total,
    blackout: s.blackout,
    // Ce que le public voit vraiment : sorties affichées et pas au noir.
    onAir: outputs.isVisible() && !s.blackout && !!s.cue,
    current: pack(s.cue),
    next: pack(s.next),
    nextNumber: s.nextNumber,
    layout: layout ? layout.name : '',
    bg: bg ? bg.name : '',
  };
}

function runCommand(cmd, arg) {
  switch (cmd) {
    case 'go':
      return engine.go();
    case 'back':
      return engine.back();
    case 'goto':
      return engine.gotoNumber(arg);
    case 'gotoId':
      return engine.gotoId(arg);
    case 'black':
      return engine.black(arg);
    case 'first':
      return engine.first();
    case 'layout':
      return engine.setLayout(arg);
    case 'bg':
      return engine.setBackground(arg);
    case 'rec':
      return toggleRecording(arg);
    case 'review':
      return markReview();
    default:
      return false;
  }
}

/**
 * « À revoir » pendant un filage : marque le surtitre en cours (même au noir).
 * C'est l'éditeur qui enregistre la marque dans le projet (annulable, comme toute modification).
 */
function markReview() {
  const s = engine.snapshot();
  if (!s.currentId) {
    sendMain('review:mark', { cueId: null });
    return false;
  }
  sendMain('review:mark', { cueId: s.currentId, number: s.number, at: new Date().toISOString() });
  return true;
}

/** REC : arg absent = bascule, vrai = démarrer, faux = arrêter. */
function toggleRecording(arg) {
  if (!recorder) return false;
  const want = arg === undefined || arg === null ? !recorder.isRecording() : !!arg && arg !== '0';
  if (want && !recorder.isRecording()) {
    recorder.start(project);
    recorder.record(engine.snapshot());
  } else if (!want && recorder.isRecording()) {
    const rec = recorder.stop();
    if (rec) sendMain('rec:finished', rec);
  }
  buildMenu();
  return true;
}

// --- Pilotage ---------------------------------------------------------------

let statusTimer = null;
function sendStatusSoon() {
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => sendMain('control:status', controlStatus()), 50);
}
function controlStatus() {
  return { osc: osc.status, remote: remote.status, midi: midiStatus, ndi: ndi.status(), oscOut: { ...oscOutStatus } };
}

let appliedControl = null;
function applyControl(force = false) {
  const c = project.control;
  const prev = appliedControl || {};
  if (force || prev.oscEnabled !== c.oscEnabled || prev.oscPort !== c.oscPort) {
    if (c.oscEnabled) osc.start(Number(c.oscPort) || 9010);
    else osc.stop();
  }
  if (force || prev.remoteEnabled !== c.remoteEnabled || prev.remotePort !== c.remotePort || prev.remotePin !== c.remotePin) {
    if (c.remoteEnabled) remote.start(Number(c.remotePort) || 8090, c.remotePin);
    else remote.stop();
    remote.broadcast(remoteState(engine.snapshot()));
  }
  appliedControl = { ...c };
  sendStatusSoon();
}

function handleMidi(m) {
  const kind = m.status & 0xf0;
  const channel = (m.status & 0x0f) + 1;
  let ev = null;
  if (kind === 0x90 && m.data2 > 0) ev = { type: 'note', channel, number: m.data1, on: true };
  else if (kind === 0xb0) ev = { type: 'cc', channel, number: m.data1, on: m.data2 >= 64 };
  else if (kind === 0xc0) ev = { type: 'pc', channel, number: m.data1, on: true };
  if (!ev) return;
  const names = { note: 'Note', cc: 'CC', pc: 'Programme' };
  midiStatus.lastMessage = `${m.device} — ${names[ev.type]} ${ev.number}, canal ${channel}`;
  sendStatusSoon();
  if (!ev.on) return;
  if (midiLearn) {
    sendMain('midi:learned', { action: midiLearn, binding: { type: ev.type, channel, number: ev.number, device: m.device } });
    midiLearn = null;
    return;
  }
  const c = project.control;
  if (c.midiDevice && c.midiDevice !== m.device) return;
  for (const [action, b] of Object.entries(c.midi || {})) {
    if (b && b.type === ev.type && b.channel === channel && b.number === ev.number) runCommand(action);
  }
}

// --- Projet ------------------------------------------------------------------

function updateTitle() {
  if (!mainWin || mainWin.isDestroyed()) return;
  const name = filePath ? path.basename(filePath) : 'non enregistré';
  mainWin.setTitle(`${dirty ? '• ' : ''}${project.title} — ${name} — ${APP_NAME}`);
  if (process.platform === 'darwin') {
    mainWin.setDocumentEdited(dirty);
    if (filePath) mainWin.setRepresentedFilename(filePath);
  }
  sendMain('project:status', { filePath, dirty });
}

function setDirty(v) {
  if (dirty === v) return;
  dirty = v;
  updateTitle();
}

function initPayload() {
  return {
    project,
    filePath,
    dirty,
    show: showState(),
    outputsVisible: outputs.isVisible(),
    outputWindows: outputs.status(),
    status: controlStatus(),
    platform: process.platform,
    version: app.getVersion(),
    notice: restoredNotice,
    rec: recorder ? recorder.status() : { recording: false },
    pendingRecordings: recorder ? recorder.pendingFor(project.id) : [],
  };
}

/**
 * Un projet .surt (ancien nom du logiciel) s'enregistre désormais en .dida à côté de l'original,
 * qui reste intact. Renvoie la destination d'enregistrement et le message à afficher.
 */
function legacySaveTarget(file) {
  if (!file || !/\.surt$/i.test(file)) return null;
  const target = file.replace(/\.surt$/i, `.${FILE_EXTENSION}`);
  if (fs.existsSync(target)) {
    return {
      target: null,
      notice: `Projet au format .surt. Un fichier « ${path.basename(target)} » existe déjà à côté : choisissez où enregistrer celui-ci.`,
    };
  }
  return {
    target,
    notice: `Projet au format .surt : il sera enregistré en « ${path.basename(target)} ». Le fichier d'origine reste intact.`,
  };
}

function loadProject(p, file, { markDirty = false, newer = '' } = {}) {
  project = p;
  filePath = file;
  dirty = markDirty;
  restoredNotice = newer;
  mire = null; // un autre spectacle : la mire de réglage s'arrête
  const legacy = legacySaveTarget(file);
  if (legacy) {
    filePath = legacy.target;
    restoredNotice = [restoredNotice, legacy.notice].filter(Boolean).join(' ');
  }
  engine.setProject(project, { reset: true });
  const sess = readSession();
  if (sess && sess.projectId === project.id && sess.currentId && engine.restore(sess.currentId)) {
    const s = engine.snapshot();
    restoredNotice = [
      restoredNotice,
      `Position de spectacle restaurée au surtitre n° ${s.number}, en noir. Appuyez sur NOIR pour le réafficher ou sur GO pour continuer.`,
    ].filter(Boolean).join(' ');
  }
  broadcastOutputs('show:config', configOf(project));
  syncOutputs();
  applyControl(true);
  updateTitle();
  buildMenu();
  sendMain('project:loaded', initPayload());
}

async function confirmDiscard() {
  if (!dirty) return true;
  const { response } = await dialog.showMessageBox(mainWin, {
    type: 'warning',
    buttons: ['Enregistrer', 'Ne pas enregistrer', 'Annuler'],
    defaultId: 0,
    cancelId: 2,
    message: 'Enregistrer les modifications ?',
    detail: `Le projet « ${project.title} » contient des modifications non enregistrées.`,
  });
  if (response === 2) return false;
  if (response === 0) return save(false);
  return true;
}

async function save(saveAs) {
  let file = filePath;
  if (!file || saveAs) {
    const res = await dialog.showSaveDialog(mainWin, {
      title: 'Enregistrer le projet',
      defaultPath: (filePath ? path.dirname(filePath) + path.sep : '') + `${project.title || 'Spectacle'}.${FILE_EXTENSION}`,
      filters: [{ name: `Projet ${APP_NAME}`, extensions: [FILE_EXTENSION] }],
    });
    if (res.canceled || !res.filePath) return false;
    // Toujours .dida : un nom tapé en .surt (ancien format) est corrigé plutôt que doublé (« x.surt.dida »).
    file = `${res.filePath.replace(/\.(dida|surt)$/i, '')}.${FILE_EXTENSION}`;
  }
  try {
    await writeProject(file, project);
  } catch (e) {
    dialog.showErrorBox('Enregistrement impossible', String(e.message || e));
    return false;
  }
  filePath = file;
  dirty = false;
  addRecent(file);
  clearAutosaveSync();
  // Les enregistrements REC désormais enregistrés dans le fichier n'ont plus besoin d'être gardés à part.
  if (recorder) for (const r of project.recordings || []) recorder.ack(r.id);
  updateTitle();
  buildMenu();
  return true;
}

/**
 * Un fichier Glypheo ne s'ouvre pas directement : l'interface montre d'abord les panneaux et le rapport
 * d'import, puis demande « glypheo:open » avec le spectacle converti.
 */
async function openGlypheo(file) {
  try {
    sendMain('glypheo:show', await readGlypheoFile(file));
    return true;
  } catch (e) {
    dialog.showErrorBox('Ouverture impossible', `${file}\n\n${e.message || e}`);
    return false;
  }
}

async function pickGlypheo() {
  const res = await dialog.showOpenDialog(mainWin, {
    title: 'Ouvrir un fichier Glypheo',
    properties: ['openFile'],
    filters: [{ name: 'Fichier Glypheo', extensions: [GLYPHEO_EXTENSION] }],
  });
  if (res.canceled || !res.filePaths[0]) return false;
  return openGlypheo(res.filePaths[0]);
}

async function openFile(file) {
  let target = file;
  if (!target) {
    const res = await dialog.showOpenDialog(mainWin, {
      title: 'Ouvrir un projet',
      properties: ['openFile'],
      filters: [
        { name: `Projet ${APP_NAME} ou fichier Glypheo`, extensions: [...PROJECT_EXTENSIONS, 'json', GLYPHEO_EXTENSION] },
        { name: `Projet ${APP_NAME}`, extensions: [...PROJECT_EXTENSIONS, 'json'] },
        { name: 'Fichier Glypheo', extensions: [GLYPHEO_EXTENSION] },
      ],
    });
    if (res.canceled || !res.filePaths[0]) return false;
    target = res.filePaths[0];
  }
  if (isGlypheoFile(target)) return openGlypheo(target);
  if (!(await confirmDiscard())) return false;
  try {
    const info = {};
    const p = await readProject(target, info);
    loadProject(p, target, { newer: newerFormatNotice(info.version) });
    addRecent(target);
    buildMenu();
    return true;
  } catch (e) {
    dialog.showErrorBox('Ouverture impossible', `${target}\n\n${e.message || e}`);
    return false;
  }
}

async function newProject() {
  if (!(await confirmDiscard())) return false;
  loadProject(defaultProject(), null);
  return true;
}

// --- IPC ---------------------------------------------------------------------

ipcMain.handle('app:init', () => initPayload());
ipcMain.handle('app:info', () => ({ version: app.getVersion(), userData: app.getPath('userData') }));

// --- Mises à jour ----------------------------------------------------------------
// Recherche au démarrage puis toutes les 6 heures (désactivable). Téléchargement et installation : sur clic seulement.

let updater = null;
let updateTimer = null;
let updateGen = 0;
const UPDATE_EVERY = 6 * 3600 * 1000;

function bundledText(name) {
  try {
    return fs.readFileSync(path.join(DIST, name), 'utf8');
  } catch {
    return '';
  }
}

/** Réglages de test (DIDASCALIA_MAJ_…) : acceptés seulement vers un serveur de cet ordinateur. */
function updateTestConfig() {
  const url = env('MAJ_URL');
  if (!url) return null;
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    /* adresse illisible */
  }
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(host)) {
    console.error('DIDASCALIA_MAJ_URL ignorée : seul un serveur de test local est accepté.');
    return null;
  }
  let publicKey = '';
  try {
    publicKey = fs.readFileSync(env('MAJ_CLE') || '', 'utf8');
  } catch {
    /* pas de clé de test : mises à jour non configurées */
  }
  return { baseUrl: url, publicKey, depot: env('MAJ_DEPOT') || 'essai/didascalia', version: env('MAJ_VERSION'), simulate: !!env('MAJ_SIMULER') };
}

function updateInfo() {
  const u = loadSettings().updates || {};
  const st = updater ? updater.state : { status: 'disabled', configured: false, current: app.getVersion() };
  return { ...st, auto: u.auto !== false, dismissed: u.dismissed || '', platform: process.platform };
}

/** Avant d'installer : comme en quittant, le spectacle modifié est enregistré ou non (Annuler n'installe rien). */
async function prepareUpdateQuit() {
  if (outputs.isVisible()) return false;
  return confirmDiscard();
}

function quitForUpdate() {
  quitting = true;
  clearAutosaveSync();
  outputs.hide();
  ndi.stopAll();
  app.quit();
}

function setupUpdater() {
  let depot = '';
  try {
    depot = JSON.parse(bundledText('depot.json') || '{}').depot || '';
  } catch {
    /* fichier absent : construction locale, mises à jour non configurées */
  }
  const t = updateTestConfig();
  const dir = path.join(app.getPath('userData'), 'maj');
  updater = new Updater({
    currentVersion: (t && t.version) || app.getVersion(),
    depot: t ? t.depot : depot,
    publicKey: t ? t.publicKey : bundledText('minisign.pub'),
    baseUrl: t ? t.baseUrl : undefined,
    simulate: t ? t.simulate : false,
    fetch: (url, opts) => net.fetch(url, opts),
    dir,
    platform: process.platform,
    arch: process.arch,
    exePath: process.execPath,
    packaged: app.isPackaged,
    busyReason: (what) =>
      outputs.isVisible()
        ? what === 'download'
          ? 'Masquez les sorties pour télécharger : pas de gros téléchargement pendant que les surtitres sont à l’écran.'
          : 'Masquez les sorties avant d’installer : la mise à jour ferme et relance Didascalia.'
        : recorder && recorder.isRecording()
          ? `Arrêtez l’enregistrement REC avant ${what === 'download' ? 'de télécharger' : 'd’installer'}.`
          : '',
    prepareQuit: prepareUpdateQuit,
    quitNow: quitForUpdate,
    relaunch: (execPath, args) => {
      app.relaunch({ execPath, args });
      quitForUpdate();
    },
  });
  // Les téléchargements d'une session précédente ne servent plus (la copie de l'ancienne version Mac est gardée).
  updater.cleanDir(null);
  updater.on('status', () => sendMain('update:status', updateInfo()));
  scheduleUpdateChecks(t ? 1500 : 15000);
}

function scheduleUpdateChecks(delay) {
  const gen = ++updateGen;
  clearTimeout(updateTimer);
  if (!updater || !updater.configured || (loadSettings().updates || {}).auto === false) return;
  updateTimer = setTimeout(async () => {
    if (gen !== updateGen) return;
    await updater.check();
    if (gen === updateGen) scheduleUpdateChecks(UPDATE_EVERY);
  }, delay);
}

ipcMain.handle('update:state', () => updateInfo());
ipcMain.handle('update:check', async () => {
  if (updater) await updater.check();
  return updateInfo();
});
ipcMain.handle('update:download', async () => {
  if (updater) await updater.download();
  return updateInfo();
});
ipcMain.handle('update:cancel', () => {
  if (updater) updater.cancel();
  return updateInfo();
});
ipcMain.handle('update:install', () => (updater ? updater.install() : { error: 'Mises à jour indisponibles.' }));
ipcMain.handle('update:settings', (_e, patch) => {
  const next = { ...(loadSettings().updates || {}) };
  if (patch && typeof patch.auto === 'boolean') next.auto = patch.auto;
  if (patch && typeof patch.dismissed === 'string') next.dismissed = patch.dismissed.slice(0, 40);
  saveSettings({ updates: next });
  if (patch && 'auto' in patch) scheduleUpdateChecks(1000);
  const info = updateInfo();
  sendMain('update:status', info);
  return info;
});
ipcMain.handle('file:new', () => newProject());
ipcMain.handle('file:open', (_e, file) => openFile(file));
ipcMain.handle('file:save', () => save(false));
ipcMain.handle('file:save-as', () => save(true));
// Spectacle converti depuis Glypheo (fenêtre d'import) : nouveau projet, pas encore enregistré.
ipcMain.handle('glypheo:open', async (_e, p, fileName) => {
  if (!(await confirmDiscard())) return false;
  loadProject(normalizeProject(p), null, {
    markDirty: true,
    newer: `Spectacle créé depuis le fichier Glypheo « ${fileName} ». Il n’est pas encore enregistré : Fichier › Enregistrer crée le fichier .${FILE_EXTENSION}. Choisissez ensuite l’écran de chaque sortie (Réglages › Sorties).`,
  });
  return true;
});

ipcMain.on('project:sync', (_e, msg) => {
  const prev = project;
  if (msg.kind === 'full') project = msg.project;
  else if (msg.kind === 'cue') {
    const i = engine.indexById.get(msg.cue.id);
    if (i === undefined) return;
    const cues = project.cues.slice();
    cues[i] = msg.cue;
    project = { ...project, cues };
  } else if (msg.kind === 'cues') project = { ...project, cues: msg.cues };
  else if (msg.kind === 'meta') project = { ...project, ...msg.patch };
  else return;
  setDirty(true);
  engine.setProject(project);
  if (msg.kind === 'full' || msg.kind === 'meta') {
    broadcastOutputs('show:config', configOf(project));
    syncOutputs();
    if (prev.control !== project.control) applyControl(false);
    if (prev.title !== project.title) updateTitle();
  }
});

ipcMain.handle('show:cmd', (_e, cmd, arg) => runCommand(cmd, arg));
ipcMain.handle('output:init', () => ({ config: configOf(project), state: showState() }));
ipcMain.handle('mire:set', (_e, ids) => setMire(ids));
ipcMain.handle('displays:list', () => listDisplays());
ipcMain.handle('outputs:show', () => outputs.show(project));
ipcMain.handle('outputs:hide', () => outputs.hide());
ipcMain.handle('outputs:identify', () => outputs.identify());
ipcMain.handle('control:status', () => controlStatus());
function openBackups() {
  const dir = filePath ? backupDir(filePath) : path.join(app.getPath('userData'), 'Copies de secours');
  fs.mkdirSync(dir, { recursive: true });
  return shell.openPath(dir);
}
ipcMain.handle('backups:open', () => openBackups());

ipcMain.handle('import:pick', async () => {
  const res = await dialog.showOpenDialog(mainWin, { title: 'Importer', properties: ['openFile'], filters: IMPORT_FILTERS });
  if (res.canceled || !res.filePaths[0]) return null;
  try {
    // Un fichier Glypheo devient un nouveau spectacle : il passe par sa propre fenêtre (panneaux, rapport).
    if (isGlypheoFile(res.filePaths[0])) return { glypheo: await readGlypheoFile(res.filePaths[0]) };
    return await readImportFile(res.filePaths[0]);
  } catch (e) {
    return { error: String(e.message || e) };
  }
});

// Export SRT : un fichier par langue (dans un dossier) ou toutes les langues dans un seul fichier.
ipcMain.handle('export:srt', async (_e, opts = {}) => {
  const rec = opts.recordingId ? (project.recordings || []).find((r) => r.id === opts.recordingId) : null;
  if (opts.recordingId && !rec) return { error: 'Enregistrement introuvable.' };
  const segments = rec ? segmentsFromRecording(rec, { minMs: opts.minMs ?? 200 }) : estimatedSegments(project);
  const langs = (opts.langs || []).map((id) => findById(project.languages, id)).filter(Boolean);
  if (!langs.length) return { error: 'Choisissez au moins une langue.' };
  const o = { offsetMs: Number(opts.offsetMs) || 0, clockStart: rec && opts.origin === 'clock' ? rec.startEpoch : null };
  const safe = (x) => String(x).replace(/[\\/:*?"<>|]/g, '-').trim();
  const base = safe(project.title || 'Spectacle');
  const files = [];
  if (opts.combine || langs.length === 1) {
    const name = opts.combine && langs.length > 1 ? base : `${base} - ${langs[0].name}`;
    const res = await dialog.showSaveDialog(mainWin, {
      title: 'Exporter les sous-titres SRT',
      defaultPath: (filePath ? path.dirname(filePath) + path.sep : '') + `${safe(name)}.srt`,
      filters: [{ name: 'Sous-titres SRT', extensions: ['srt'] }],
    });
    if (res.canceled || !res.filePath) return null;
    fs.writeFileSync(res.filePath, buildSrt(segments, langs.map((l) => l.id), o), 'utf8');
    files.push(res.filePath);
  } else {
    const res = await dialog.showOpenDialog(mainWin, {
      title: 'Choisir le dossier où enregistrer les fichiers SRT',
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: filePath ? path.dirname(filePath) : undefined,
    });
    if (res.canceled || !res.filePaths[0]) return null;
    for (const l of langs) {
      const f = path.join(res.filePaths[0], `${base} - ${safe(l.name)}.srt`);
      fs.writeFileSync(f, buildSrt(segments, [l.id], o), 'utf8');
      files.push(f);
    }
  }
  return { ok: true, files, count: segments.length };
});

// Police à intégrer au projet.
ipcMain.handle('font:pick', async () => {
  const res = await dialog.showOpenDialog(mainWin, {
    title: 'Choisir un fichier de police',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Polices', extensions: ['ttf', 'otf', 'woff', 'woff2'] }],
  });
  if (res.canceled || !res.filePaths.length) return null;
  const formats = { '.ttf': 'truetype', '.otf': 'opentype', '.woff': 'woff', '.woff2': 'woff2' };
  return res.filePaths.map((f) => {
    const ext = path.extname(f).toLowerCase();
    const buf = fs.readFileSync(f);
    return { fileName: path.basename(f), format: formats[ext] || 'truetype', size: buf.length, data: buf.toString('base64') };
  });
});

ipcMain.handle('export:run', async (_e, format, opts = {}) => {
  const f = EXPORT_FORMATS[format];
  if (!f) return { error: 'Format inconnu' };
  const suffix = opts.suffix ? ` ${opts.suffix}` : '';
  const res = await dialog.showSaveDialog(mainWin, {
    title: `Exporter en ${f.name}`,
    defaultPath: (filePath ? path.dirname(filePath) + path.sep : '') + `${project.title || 'Spectacle'}${suffix}.${f.extensions[0]}`,
    filters: [f],
  });
  if (res.canceled || !res.filePath) return null;
  try {
    await runExport(format, project, res.filePath, opts);
    return { ok: true, file: res.filePath };
  } catch (e) {
    return { error: String(e.message || e) };
  }
});

ipcMain.on('midi:devices', (_e, info) => {
  midiStatus = { ...midiStatus, devices: info.devices || [], error: info.error || '' };
  sendStatusSoon();
});
ipcMain.on('midi:message', (_e, m) => handleMidi(m));
ipcMain.on('midi:learn', (_e, action) => {
  midiLearn = action || null;
});

// --- Fenêtres ----------------------------------------------------------------

function createMainWindow() {
  const s = loadSettings();
  const b = s.windowBounds || {};
  mainWin = new BrowserWindow({
    width: b.width || 1440,
    height: b.height || 900,
    x: b.x,
    y: b.y,
    minWidth: 980,
    minHeight: 620,
    backgroundColor: '#0c0912', // « nuit » de la charte : pas d'éclair gris au démarrage
    title: APP_NAME,
    show: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, spellcheck: true },
  });
  if (b.maximized) mainWin.maximize();
  mainWin.loadFile(path.join(DIST, 'editor.html'));
  // Le titre de la fenêtre (spectacle — fichier — Didascalia) ne doit pas être remplacé par celui de la page.
  mainWin.on('page-title-updated', (e) => e.preventDefault());
  mainWin.once('ready-to-show', () => mainWin.show());
  // Clic droit : orthographe, couper/copier/coller, mise en forme de la cellule.
  mainWin.webContents.on('context-menu', async (_e, params) => {
    const wc = mainWin.webContents;
    let ctx = null;
    try {
      ctx = await wc.executeJavaScript('window.__didascaliaContext ? window.__didascaliaContext() : null', true);
    } catch {}
    const template = contextTemplate({
      params,
      ctx,
      palette: project.palette || [],
      act: (action, arg) => sendMain('ctx:action', { action, arg, cell: ctx && ctx.cell }),
      spell: {
        replace: (w) => wc.replaceMisspelling(w),
        learn: (w) => wc.session.addWordToSpellCheckerDictionary(w),
      },
      icon: (hex) => {
        try {
          return nativeImage.createFromBuffer(swatchPng(hex));
        } catch {
          return undefined;
        }
      },
    });
    if (template.length && !mainWin.isDestroyed()) Menu.buildFromTemplate(template).popup({ window: mainWin });
  });
  // Correcteur orthographique de Chromium, dans les langues du spectacle quand c'est possible.
  try {
    const avail = mainWin.webContents.session.availableSpellCheckerLanguages || [];
    const want = ['fr', 'fr-FR', 'de', 'de-DE', 'it', 'it-IT', 'en-US'].filter((l) => avail.includes(l));
    if (want.length && process.platform !== 'darwin') mainWin.webContents.session.setSpellCheckerLanguages(want.slice(0, 3));
  } catch {}
  const saveBounds = () => {
    if (!mainWin || mainWin.isDestroyed()) return;
    saveSettings({ windowBounds: { ...mainWin.getNormalBounds(), maximized: mainWin.isMaximized() } });
  };
  mainWin.on('resize', debounce(saveBounds, 500));
  mainWin.on('move', debounce(saveBounds, 500));
  mainWin.on('close', async (e) => {
    if (quitting) return;
    e.preventDefault();
    // Une sortie qui recouvre la régie cacherait la boîte de dialogue : on la masque d'abord.
    if (outputs.isVisible() && outputs.coversRegie()) outputs.hide();
    if (outputs.isVisible()) {
      const { response } = await dialog.showMessageBox(mainWin, {
        type: 'warning',
        buttons: ['Quitter', 'Annuler'],
        defaultId: 1,
        cancelId: 1,
        message: 'Les sorties sont affichées.',
        detail: `Quitter ${APP_NAME} coupe les surtitres à l’écran.`,
      });
      if (response !== 0) return;
    }
    // Un enregistrement en cours est arrêté et confié à l'interface pour être rangé dans le projet.
    if (recorder && recorder.isRecording()) {
      const rec = recorder.stop();
      if (rec) sendMain('rec:finished', rec);
      await new Promise((r) => setTimeout(r, 300));
    }
    if (!(await confirmDiscard())) return;
    quitting = true;
    clearAutosaveSync();
    outputs.hide();
    ndi.stopAll();
    app.quit();
  });
  mainWin.webContents.on('render-process-gone', (_e, details) => {
    if (quitting || details.reason === 'clean-exit') return;
    console.error('Interface interrompue', details);
    setTimeout(() => mainWin && !mainWin.isDestroyed() && mainWin.reload(), 500);
  });
  // Les liens externes s'ouvrent dans le navigateur.
  mainWin.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

function createMidiWindow() {
  midiWin = new BrowserWindow({
    show: false,
    webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  midiWin.loadFile(path.join(DIST, 'midi.html'));
  midiWin.webContents.on('render-process-gone', () => {
    if (!quitting) setTimeout(() => midiWin && !midiWin.isDestroyed() && midiWin.reload(), 1000);
  });
}

function debounce(fn, ms) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

// --- Menu --------------------------------------------------------------------

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const send = (action, arg) => () => sendMain('menu', { action, arg });
  const recent = loadSettings().recent.filter((f) => fs.existsSync(f));
  const visible = outputs.isVisible();
  const template = [
    ...(isMac
      ? [
          {
            label: APP_NAME,
            submenu: [
              { role: 'about', label: `À propos de ${APP_NAME}` },
              { label: 'Rechercher une mise à jour…', click: send('update') },
              { type: 'separator' },
              { label: 'Réglages…', accelerator: 'Cmd+,', click: send('settings') },
              { type: 'separator' },
              { role: 'hide', label: `Masquer ${APP_NAME}` },
              { role: 'hideOthers', label: 'Masquer les autres' },
              { role: 'unhide', label: 'Tout afficher' },
              { type: 'separator' },
              { role: 'quit', label: `Quitter ${APP_NAME}` },
            ],
          },
        ]
      : []),
    {
      label: 'Fichier',
      submenu: [
        { label: 'Nouveau projet', accelerator: 'CmdOrCtrl+N', click: () => newProject() },
        { label: 'Ouvrir…', accelerator: 'CmdOrCtrl+O', click: () => openFile() },
        { label: 'Ouvrir un fichier Glypheo…', click: () => pickGlypheo() },
        {
          label: 'Ouvrir un projet récent',
          enabled: recent.length > 0,
          submenu: recent.length ? recent.map((f) => ({ label: f, click: () => openFile(f) })) : [{ label: 'Aucun' }],
        },
        { type: 'separator' },
        { label: 'Enregistrer', accelerator: 'CmdOrCtrl+S', click: () => save(false) },
        { label: 'Enregistrer sous…', accelerator: 'CmdOrCtrl+Shift+S', click: () => save(true) },
        { type: 'separator' },
        { label: 'Importer (tableur, Word, texte, SRT, Glypheo)…', click: send('import') },
        {
          label: 'Exporter',
          submenu: [
            { label: 'PDF pour la régie…', click: send('export', 'pdf') },
            { label: 'Tableur Excel (.xlsx)…', click: send('export', 'xlsx') },
            { label: 'CSV…', click: send('export', 'csv') },
            { label: 'Texte (.txt)…', click: send('export', 'txt') },
            { label: 'Sous-titres SRT (captation)…', click: send('export', 'srt') },
          ],
        },
        { type: 'separator' },
        { label: 'Ouvrir le dossier des copies de secours', click: () => openBackups() },
        ...(isMac ? [] : [{ type: 'separator' }, { label: 'Réglages…', accelerator: 'Ctrl+,', click: send('settings') }]),
        ...(isMac ? [] : [{ type: 'separator' }, { label: 'Quitter', accelerator: 'Ctrl+Q', click: () => mainWin && mainWin.close() }]),
      ],
    },
    {
      label: 'Édition',
      submenu: [
        // Sous Windows et Linux, Ctrl+Z / Ctrl+Y sont gérés par l'interface (sinon l'annulation native des
        // champs de texte prendrait le dessus) : le raccourci est seulement affiché dans le menu.
        { label: 'Annuler', accelerator: 'CmdOrCtrl+Z', registerAccelerator: isMac, click: send('undo') },
        { label: 'Rétablir', accelerator: isMac ? 'Cmd+Shift+Z' : 'Ctrl+Y', registerAccelerator: isMac, click: send('redo') },
        { type: 'separator' },
        { role: 'cut', label: 'Couper' },
        { role: 'copy', label: 'Copier' },
        { role: 'paste', label: 'Coller' },
        { role: 'selectAll', label: 'Tout sélectionner' },
        { type: 'separator' },
        { label: 'Rechercher et remplacer…', accelerator: 'CmdOrCtrl+F', click: send('find') },
        { label: 'Alerte suivante', accelerator: 'CmdOrCtrl+E', click: send('next-alert') },
        { type: 'separator' },
        { label: 'Insérer un surtitre', accelerator: 'CmdOrCtrl+Shift+N', click: send('insert-title') },
        { label: 'Insérer un repère', accelerator: 'CmdOrCtrl+Shift+R', click: send('insert-marker') },
        { label: 'Dupliquer', accelerator: 'CmdOrCtrl+D', click: send('duplicate') },
        { label: 'Supprimer les lignes sélectionnées', accelerator: 'CmdOrCtrl+Shift+Backspace', click: send('delete') },
        { type: 'separator' },
        { label: 'Scinder au curseur', accelerator: 'CmdOrCtrl+Enter', click: send('split') },
        { label: 'Fusionner avec le suivant', accelerator: 'CmdOrCtrl+Shift+Enter', click: send('merge') },
        { label: 'Monter', accelerator: 'Alt+Up', click: send('move-up') },
        { label: 'Descendre', accelerator: 'Alt+Down', click: send('move-down') },
        { type: 'separator' },
        { label: 'Italique', accelerator: 'CmdOrCtrl+I', click: send('italic') },
        { label: 'Gras', accelerator: 'CmdOrCtrl+B', click: send('bold') },
        { label: 'Rééquilibrer les lignes', accelerator: 'CmdOrCtrl+L', click: send('rebalance') },
        { label: 'Redécouper la sélection…', click: send('resplit') },
      ],
    },
    {
      label: 'Spectacle',
      submenu: [
        { label: 'Mode édition', accelerator: 'CmdOrCtrl+1', click: send('mode', 'edit') },
        { label: 'Mode spectacle', accelerator: 'CmdOrCtrl+2', click: send('mode', 'show') },
        { type: 'separator' },
        {
          label: visible ? 'Masquer les sorties' : 'Afficher les sorties',
          accelerator: 'CmdOrCtrl+Shift+P',
          click: () => (outputs.isVisible() ? outputs.hide() : outputs.show(project)),
        },
        { label: 'Identifier les écrans', click: () => outputs.identify() },
        { type: 'separator' },
        { label: 'GO (Espace)', click: () => runCommand('go') },
        { label: 'Précédent (←)', click: () => runCommand('back') },
        { label: 'Noir (B)', click: () => runCommand('black') },
        { label: 'Revenir au début', click: () => runCommand('first') },
        { label: 'Marquer « à revoir » (R)', click: () => runCommand('review') },
        { type: 'separator' },
        {
          label: recorder && recorder.isRecording() ? 'Arrêter l’enregistrement (REC)' : 'Démarrer l’enregistrement (REC)',
          click: () => runCommand('rec'),
        },
      ],
    },
    {
      label: 'Affichage',
      submenu: [
        { role: 'zoomIn', label: 'Agrandir' },
        { role: 'zoomOut', label: 'Réduire' },
        { role: 'resetZoom', label: 'Taille réelle' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Plein écran' },
      ],
    },
    {
      label: 'Aide',
      submenu: [
        { label: 'Raccourcis et commandes OSC', click: send('help') },
        ...(isMac
          ? []
          : [
              { label: 'Rechercher une mise à jour…', click: send('update') },
              {
                label: `À propos de ${APP_NAME}`,
                click: () =>
                  dialog.showMessageBox(mainWin, {
                    type: 'info',
                    message: `${APP_NAME} ${app.getVersion()}`,
                    detail: 'Logiciel local de surtitrage pour le théâtre.\n\nNDI® is a registered trademark of Vizrt NDI AB — https://ndi.video',
                  }),
              },
            ]),
        { type: 'separator' },
        { role: 'toggleDevTools', label: 'Outils de développement' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// --- Démarrage ---------------------------------------------------------------

/**
 * Premier lancement sous le nom Didascalia : reprend les réglages, copies de secours,
 * enregistrements REC et la récupération de Surtitreur (copie, l'ancien dossier reste intact).
 */
function migrateUserData() {
  if (env('USER_DIR')) return;
  try {
    const dir = app.getPath('userData');
    const marker = path.join(dir, '.reprise-surtitreur');
    if (fs.existsSync(marker) || fs.existsSync(path.join(dir, 'reglages.json'))) return;
    const old = path.join(app.getPath('appData'), 'Surtitreur');
    if (!fs.existsSync(old)) return;
    fs.mkdirSync(dir, { recursive: true });
    for (const name of ['reglages.json', 'position.json', 'recuperation.json', 'Copies de secours', 'Enregistrements']) {
      const from = path.join(old, name);
      const to = path.join(dir, name);
      if (fs.existsSync(from) && !fs.existsSync(to)) fs.cpSync(from, to, { recursive: true });
    }
    fs.writeFileSync(marker, new Date().toISOString());
  } catch (e) {
    console.error('Reprise des réglages de Surtitreur', e);
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.on('second-instance', (_e, argv) => {
  if (mainWin) {
    if (mainWin.isMinimized()) mainWin.restore();
    mainWin.focus();
  }
  const f = argv.find((a) => isProjectFile(a) || isGlypheoFile(a));
  if (f) openFile(f);
});

let pendingOpen = null;
app.on('open-file', (e, file) => {
  e.preventDefault();
  if (app.isReady() && mainWin) openFile(file);
  else pendingOpen = file;
});

app.whenReady().then(async () => {
  migrateUserData();
  setUserDir(env('USER_DIR') || app.getPath('userData'));
  app.setAboutPanelOptions({
    applicationName: APP_NAME,
    applicationVersion: app.getVersion(),
    credits: 'NDI® is a registered trademark of Vizrt NDI AB — https://ndi.video',
  });
  if (env('USER_DIR')) app.setPath('userData', env('USER_DIR'));
  recorder = new Recorder({
    dir: path.join(app.getPath('userData'), 'Enregistrements'),
    onChange: (st) => sendMain('rec:status', st),
  });
  const crashedRec = recorder.recoverCrashed();

  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'midi' || permission === 'midiSysex'));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'midi' || permission === 'midiSysex');

  // Projet de départ : récupération après un arrêt brutal, fichier passé en argument, ou dernier projet.
  const auto = await readAutosave();
  const argFile = [pendingOpen, ...process.argv.slice(1)].find((a) => a && isProjectFile(a) && fs.existsSync(a));
  // Fichier Glypheo reçu au démarrage : sa fenêtre d'import s'ouvre une fois l'interface prête.
  const startGlypheo = [pendingOpen, ...process.argv.slice(1)].find((a) => a && isGlypheoFile(a) && fs.existsSync(a));
  let loaded = false;
  if (auto) {
    // DIDASCALIA_RECOVERY=recover|ignore : réponse automatique (tests).
    const forced = env('RECOVERY');
    const { response } = forced ? { response: forced === 'recover' ? 0 : 1 } : await dialog.showMessageBox({
      type: 'question',
      buttons: ['Récupérer', 'Ignorer'],
      defaultId: 0,
      cancelId: 1,
      message: `${APP_NAME} ne s’est pas fermé normalement.`,
      detail: `Une copie de travail non enregistrée du projet « ${auto.project.title} » a été trouvée (${new Date(auto.savedAt).toLocaleString('fr-CH')}). Voulez-vous la récupérer ?`,
    });
    if (response === 0) {
      project = auto.project;
      filePath = auto.filePath && fs.existsSync(path.dirname(auto.filePath)) ? auto.filePath : null;
      dirty = true;
      loaded = true;
    } else clearAutosaveSync();
  }
  let startupNewer = '';
  if (!loaded) {
    const last = argFile || loadSettings().lastFile;
    if (last && fs.existsSync(last)) {
      try {
        const info = {};
        project = await readProject(last, info);
        filePath = last;
        loaded = true;
        startupNewer = newerFormatNotice(info.version);
      } catch (e) {
        console.error(e);
      }
    }
  }
  if (!loaded) project = normalizeProject(defaultProject());

  buildMenu();
  createMainWindow();
  createMidiWindow();
  setupUpdater();
  loadProject(project, filePath, { markDirty: dirty, newer: startupNewer });
  if (startGlypheo) mainWin.webContents.once('did-finish-load', () => setTimeout(() => openGlypheo(startGlypheo), 1500));
  if (crashedRec) {
    restoredNotice = [restoredNotice, `Un enregistrement REC interrompu par un arrêt brutal a été récupéré (${crashedRec.name}).`].filter(Boolean).join(' ');
    sendMain('project:loaded', initPayload());
  }

  screen.on('display-added', onDisplaysChanged);
  screen.on('display-removed', onDisplaysChanged);
  screen.on('display-metrics-changed', onDisplaysChanged);

  // Sauvegarde automatique de récupération toutes les 30 secondes.
  setInterval(() => {
    if (dirty) writeAutosave(project, filePath).catch((e) => console.error('Récupération', e));
  }, 30000);
});

function onDisplaysChanged() {
  sendMain('displays:changed', listDisplays());
  syncOutputs();
}

// Cmd+Q (Mac) ou fermeture du système : on passe par la même confirmation que la fermeture de la fenêtre.
app.on('before-quit', (e) => {
  if (quitting) return;
  e.preventDefault();
  if (mainWin && !mainWin.isDestroyed()) mainWin.close();
  else {
    quitting = true;
    app.quit();
  }
});
app.on('window-all-closed', () => app.quit());
