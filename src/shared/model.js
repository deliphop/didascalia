// Modèle de projet : structure, valeurs par défaut, migration et utilitaires.
// Un projet est un objet JSON simple, enregistré tel quel dans un fichier .dida
// (les fichiers .surt de Surtitreur, l'ancien nom du logiciel, s'ouvrent aussi).

import { normalizeOscOut, normalizeOscMessage } from './oscout.js';
import { cleanColorName, normalizeHex } from './markup.js';

export const APP_NAME = 'Didascalia';
export const FORMAT = 'didascalia-projet';
/** Formats reconnus à la lecture (anciennes versions). */
export const LEGACY_FORMATS = ['surtitreur-projet'];
/**
 * 2 : couleurs (palette, cellules, mots), surtitres désactivés, « à revoir », langues par sortie (Didascalia 0.5).
 * 3 : taille par cellule, envoi OSC (destinations, messages, messages attachés aux surtitres) (Didascalia 0.6).
 */
export const FORMAT_VERSION = 4;

/** Tailles proposées pour une cellule, en % de la taille de sa langue. */
export const CELL_SIZES = [70, 80, 90, 100, 110, 125, 150];

/** Facteur de taille d'une cellule (1 = taille de la langue). */
export function cellScale(cue, langId) {
  const v = cue && cue.sizes ? Number(cue.sizes[langId]) : NaN;
  return v > 0 ? v / 100 : 1;
}
/** Taille du texte propre à une sortie (Réglages › Sorties), en facteur : 1 = taille générale. */
export const outputScale = (o) => (o && Number(o.textScale) > 0 ? Number(o.textScale) / 100 : 1);

/** Couleur #rrggbb, ou '' si la valeur n'en est pas une. */
export function hexOrEmpty(v) {
  const m = String(v || '').trim().toLowerCase().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (!m) return '';
  return `#${m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1]}`;
}

/** Tailles d'image vidéo courantes (paysage et portrait), pour le NDI. */
export const VIDEO_SIZES = [
  [1280, 720],
  [1920, 1080],
  [2560, 1440],
  [3840, 2160],
  [720, 1280],
  [1080, 1920],
  [2160, 3840],
];
/**
 * Problème de taille d'une sortie envoyée en NDI : 'odd' (dimension impaire : le NDI perd une ligne ou une colonne),
 * 'nonstandard' (pas une taille vidéo : beaucoup de récepteurs étirent l'image), ou null.
 */
export function ndiSizeIssue(o) {
  if (!o || o.send === 'screen') return null;
  if (o.width % 2 || o.height % 2) return 'odd';
  if (!VIDEO_SIZES.some(([w, h]) => w === o.width && h === o.height)) return 'nonstandard';
  return null;
}
export const FILE_EXTENSION = 'dida';
/** Extensions de projet acceptées à l'ouverture ; la première est celle de l'enregistrement. */
export const PROJECT_EXTENSIONS = ['dida', 'surt'];
export const isProjectFile = (f) => PROJECT_EXTENSIONS.some((e) => String(f).toLowerCase().endsWith(`.${e}`));

let counter = 0;
/** Identifiant court et unique dans la session (et en pratique entre sessions). */
export function uid(prefix = 'x') {
  counter = (counter + 1) % 1679616;
  return (
    prefix +
    Date.now().toString(36).slice(-5) +
    counter.toString(36).padStart(4, '0') +
    Math.random().toString(36).slice(2, 5)
  );
}

export const MARKER_KINDS = [
  { id: 'act', label: 'Acte' },
  { id: 'scene', label: 'Scène' },
  { id: 'direction', label: 'Indication' },
];

export const BG_MODES = [
  { id: 'block', label: 'Rectangle derrière le texte' },
  { id: 'lines', label: 'Bande derrière chaque ligne' },
  { id: 'zone', label: 'Toute la largeur de la zone' },
  { id: 'none', label: 'Aucun fond' },
];

export const DEFAULT_STYLE = {
  fontFamily: 'Arial, Helvetica, sans-serif', // Arial existe sur Mac et sur Windows
  fontSize: 46,
  lineHeight: 1.25,
  fontWeight: 500,
  color: '#ffffff',
  letterSpacing: 0,
  outlineWidth: 0,
  outlineColor: '#000000',
  shadowBlur: 0,
  shadowColor: '#000000',
  bgMode: 'block',
  padX: 24,
  padY: 10,
  radius: 4,
  transition: 'cut', // 'cut' | 'fade' (fondu enchaîné) | 'dip' (fondu par le noir)
  fadeMs: 400,
  blackFadeMs: 0, // durée du fondu de la touche NOIR (0 = coupe)
};

export const DEFAULT_CONTROL = {
  oscEnabled: true,
  oscPort: 9010,
  feedbackHost: '',
  feedbackPort: 0,
  remoteEnabled: true,
  remotePort: 8090,
  remotePin: '',
  midiDevice: '', // vide = tous les appareils
  midi: { go: null, back: null, black: null, first: null, review: null },
  keys: {
    go: ['Space', 'ArrowRight', 'PageDown'],
    back: ['ArrowLeft', 'PageUp'],
    black: ['KeyB', 'Period'],
    first: ['Home'],
    review: ['KeyR'],
  },
  // Envoi OSC (0.6) : désarmé tant qu'on ne l'arme pas ; voir oscout.js.
  oscOut: { armed: false, destinations: [], messages: [] },
};

export const DEFAULT_SPLIT = {
  maxChars: 40,
  maxLines: 2,
  tolerance: 3,
  lineIsParagraph: true,
  detectCharacters: false,
  directionsAsMarkers: true,
};

export const CONTROL_ACTIONS = [
  { id: 'go', label: 'Suivant (GO)' },
  { id: 'back', label: 'Précédent' },
  { id: 'black', label: 'Noir (bascule)' },
  { id: 'first', label: 'Revenir au début' },
  { id: 'review', label: 'Marquer « à revoir »' },
];

/**
 * Palette du spectacle : couleurs nommées, utilisables pour les mots (<c=Jaune>…</c>), les cellules,
 * les langues et les personnages. Changer une couleur de la palette change tout le spectacle.
 * Ce sont des couleurs de surtitres (ce que voit le public), pas celles de l'interface.
 */
export const DEFAULT_PALETTE = [
  { id: 'pal-jaune', name: 'Jaune', color: '#ffe14d' },
  { id: 'pal-cyan', name: 'Cyan', color: '#7fdcff' },
  { id: 'pal-vert', name: 'Vert', color: '#8fe388' },
  { id: 'pal-rose', name: 'Rose', color: '#ff9ecf' },
  { id: 'pal-gris', name: 'Gris', color: '#b8b8b8' },
];

const KNOWN_LANGS = [
  ['fr', 'Français', /^(fr|fra|fre|français|francais|french|französisch|francese)$/i],
  ['de', 'Deutsch', /^(de|deu|ger|deutsch|allemand|german|tedesco)$/i],
  ['it', 'Italiano', /^(it|ita|italiano|italien|italian|italienisch)$/i],
  ['en', 'English', /^(en|eng|english|anglais|englisch|inglese)$/i],
  ['rm', 'Rumantsch', /^(rm|roh|rumantsch|romanche|rätoromanisch|romancio)$/i],
  ['es', 'Español', /^(es|spa|español|espagnol|spanish|spanisch|spagnolo)$/i],
  ['pt', 'Português', /^(pt|por|português|portugais|portuguese)$/i],
];

/** Reconnaît un nom de langue courant dans un en-tête de colonne. */
export function guessLanguage(header) {
  const h = String(header || '').trim();
  for (const [code, name, re] of KNOWN_LANGS) if (re.test(h)) return { code, name };
  return null;
}

export function makeLanguage(name, code) {
  return { id: code ? code + '-' + uid('').slice(-4) : uid('l'), name, color: '', sizeScale: 1, italic: false };
}

export function makeTitle(texts = {}, extra = {}) {
  return {
    id: uid('t'),
    type: 'title',
    texts: { ...texts },
    character: null,
    note: '',
    layout: null,
    bg: null,
    transition: null, // null = transition du spectacle, sinon { type, ms }
    autoNext: null, // secondes avant de passer seul au suivant, ou null
    colors: {}, // couleur de cellule par langue : { fr: 'Jaune' | '#ffd166' }
    cut: false, // désactivé : le GO passe par-dessus, le numéro est gardé
    review: null, // « à revoir » : { at: date ISO, source: 'spectacle' | 'édition' }
    ...extra,
  };
}

export const TRANSITIONS = [
  { id: 'cut', label: 'Cut' },
  { id: 'fade', label: 'Fondu enchaîné' },
  { id: 'dip', label: 'Fondu par le noir' },
];

export function normalizeTransition(t) {
  if (!t || typeof t !== 'object' || !TRANSITIONS.some((x) => x.id === t.type)) return null;
  const ms = Number(t.ms);
  return { type: t.type, ms: Number.isFinite(ms) ? Math.max(0, Math.min(20000, Math.round(ms))) : 400 };
}

const fmtSec = (ms) => `${(Math.round(ms / 100) / 10).toLocaleString('fr-CH')} s`;

/** Texte court pour signaler une transition particulière (« Fondu 1,5 s »). */
export function transitionLabel(t) {
  if (!t) return '';
  if (t.type === 'cut') return 'Cut';
  return `${t.type === 'dip' ? 'Fondu noir' : 'Fondu'} ${fmtSec(t.ms)}`;
}

export function autoNextLabel(sec) {
  return sec > 0 ? `Auto ${fmtSec(sec * 1000)}` : '';
}

export function makeMarker(kind = 'scene', label = '') {
  return { id: uid('m'), type: 'marker', kind, label };
}

/** Crée les blocs d'une mise en page « toutes les langues empilées en bas ». */
export function stackedBlocks(output, langIds) {
  const margin = Math.round(output.width * 0.06);
  return [
    {
      id: uid('b'),
      x: margin,
      y: output.height - Math.round(output.height * 0.04),
      w: output.width - 2 * margin,
      vAnchor: 'bottom',
      align: 'center',
      gap: 12,
      langs: [...langIds],
    },
  ];
}

/** Crée les blocs d'une mise en page « langues côte à côte ». */
export function sideBySideBlocks(output, langIds) {
  const n = Math.max(1, langIds.length);
  const margin = Math.round(output.width * 0.03);
  const gap = Math.round(output.width * 0.02);
  const w = Math.floor((output.width - 2 * margin - (n - 1) * gap) / n);
  return langIds.map((lang, i) => ({
    id: uid('b'),
    x: margin + i * (w + gap),
    y: output.height - Math.round(output.height * 0.04),
    w,
    vAnchor: 'bottom',
    align: 'center',
    gap: 12,
    langs: [lang],
  }));
}

export function defaultProject() {
  const fr = { id: 'fr', name: 'Français', color: '', sizeScale: 1, italic: false };
  const output = { id: 'o1', name: 'Sortie 1', width: 1920, height: 1080, display: null, send: 'screen', ndiName: '', ndiAlpha: false, ndiFps: 25, langs: null };
  const stacked = { id: 'lay-stack', name: 'Empilées en bas', kind: 'stack', blocks: { o1: stackedBlocks(output, ['fr']) } };
  const side = { id: 'lay-side', name: 'Côte à côte', kind: 'side', blocks: { o1: sideBySideBlocks(output, ['fr']) } };
  return {
    format: FORMAT,
    version: FORMAT_VERSION,
    id: uid('p'),
    title: 'Nouveau spectacle',
    languages: [fr],
    referenceLanguage: 'fr',
    characters: [],
    cues: [makeTitle({ fr: '' })],
    style: { ...DEFAULT_STYLE },
    palette: DEFAULT_PALETTE.map((c) => ({ ...c })),
    backgrounds: [
      { id: 'bg-noir', name: 'Noir', boxColor: '#000000', boxOpacity: 1, canvasColor: '#000000' },
      { id: 'bg-transp', name: 'Sans fond', boxColor: '#000000', boxOpacity: 0, canvasColor: '#000000' },
      { id: 'bg-rouge', name: 'Rouge', boxColor: '#c00000', boxOpacity: 1, canvasColor: '#000000' },
    ],
    defaultBackground: 'bg-noir',
    outputs: [output],
    layouts: [stacked, side],
    defaultLayout: 'lay-stack',
    split: { ...DEFAULT_SPLIT },
    control: structuredCloneSafe(DEFAULT_CONTROL),
    recordings: [],
    fonts: [],
  };
}

function structuredCloneSafe(v) {
  return JSON.parse(JSON.stringify(v));
}

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const num = (v, d) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Number(v) : d);
const str = (v, d = '') => (typeof v === 'string' ? v : v == null ? d : String(v));

/**
 * Complète et corrige un projet lu depuis un fichier, pour qu'un fichier
 * partiel ou ancien ne fasse jamais planter l'application.
 */
export function normalizeProject(input) {
  const base = defaultProject();
  if (!isObj(input)) return base;
  const p = { ...base, ...input };
  p.format = FORMAT;
  p.version = FORMAT_VERSION;
  p.id = str(input.id) || base.id;
  p.title = str(input.title, base.title);

  p.languages = (Array.isArray(input.languages) ? input.languages : base.languages)
    .filter(isObj)
    .map((l) => ({
      id: str(l.id) || uid('l'),
      name: str(l.name, 'Langue'),
      color: str(l.color).trim(), // code #rrggbb ou nom de la palette ; vide = couleur générale
      sizeScale: num(l.sizeScale, 1),
      italic: !!l.italic,
    }));
  if (!p.languages.length) p.languages = base.languages;
  const langIds = new Set(p.languages.map((l) => l.id));
  if (!langIds.has(p.referenceLanguage)) p.referenceLanguage = p.languages[0].id;

  p.characters = (Array.isArray(input.characters) ? input.characters : [])
    .filter(isObj)
    .map((c) => ({ id: str(c.id) || uid('c'), name: str(c.name, 'Personnage'), color: str(c.color, '') }));
  const charIds = new Set(p.characters.map((c) => c.id));

  // Palette : noms propres et uniques (sans tenir compte des majuscules), couleurs #rrggbb.
  const seenNames = new Set();
  p.palette = (Array.isArray(input.palette) ? input.palette : base.palette)
    .filter(isObj)
    .map((c) => {
      const color = normalizeHex(c.color);
      let name = cleanColorName(c.name);
      if (!color || !name || name.startsWith('#')) return null;
      let k = 2;
      const root = name;
      while (seenNames.has(name.toLowerCase())) name = `${root} ${k++}`;
      seenNames.add(name.toLowerCase());
      return { id: str(c.id) || uid('pal'), name, color };
    })
    .filter(Boolean);
  const colorValue = (v) => {
    const t = str(v).trim();
    if (!t) return '';
    return normalizeHex(t) || cleanColorName(t);
  };

  p.backgrounds = (Array.isArray(input.backgrounds) && input.backgrounds.length ? input.backgrounds : base.backgrounds)
    .filter(isObj)
    .map((b) => ({
      id: str(b.id) || uid('bg'),
      name: str(b.name, 'Fond'),
      boxColor: str(b.boxColor, '#000000'),
      boxOpacity: Math.min(1, Math.max(0, num(b.boxOpacity, 1))),
      canvasColor: str(b.canvasColor, '#000000'),
    }));
  const bgIds = new Set(p.backgrounds.map((b) => b.id));
  if (!bgIds.has(p.defaultBackground)) p.defaultBackground = p.backgrounds[0].id;

  p.outputs = (Array.isArray(input.outputs) && input.outputs.length ? input.outputs : base.outputs)
    .filter(isObj)
    .map((o) => ({
      id: str(o.id) || uid('o'),
      name: str(o.name, 'Sortie'),
      width: Math.max(16, Math.round(num(o.width, 1920))),
      height: Math.max(16, Math.round(num(o.height, 1080))),
      display: isObj(o.display) ? o.display : null,
      // Diffusion : 'screen' (écran), 'both' (écran + NDI) ou 'ndi' (NDI seulement)
      send: ['screen', 'both', 'ndi'].includes(o.send) ? o.send : 'screen',
      ndiName: str(o.ndiName),
      ndiAlpha: !!o.ndiAlpha,
      ndiFps: [25, 30, 50, 60].includes(Number(o.ndiFps)) ? Number(o.ndiFps) : 25,
      // Langues envoyées sur cette sortie : null = toutes (y compris celles ajoutées ensuite).
      langs: Array.isArray(o.langs) && o.langs.some((id) => langIds.has(id)) ? [...new Set(o.langs.filter((id) => langIds.has(id)))] : null,
      // Couleur de l'écran propre à cette sortie ('' = celle du fond en cours, Réglages › Fonds).
      screenColor: hexOrEmpty(o.screenColor),
      // Taille du texte sur cette sortie, en % de la taille générale.
      textScale: Math.min(500, Math.max(20, Math.round(num(o.textScale, 100)))),
    }));
  const outIds = p.outputs.map((o) => o.id);

  p.layouts = (Array.isArray(input.layouts) && input.layouts.length ? input.layouts : null) || [
    {
      id: 'lay-stack',
      name: 'Empilées en bas',
      kind: 'stack',
      blocks: Object.fromEntries(p.outputs.map((o) => [o.id, stackedBlocks(o, [...langIds])])),
    },
  ];
  p.layouts = p.layouts.filter(isObj).map((l) => {
    const blocks = {};
    for (const o of p.outputs) {
      const list = isObj(l.blocks) && Array.isArray(l.blocks[o.id]) ? l.blocks[o.id] : stackedBlocks(o, [...langIds]);
      blocks[o.id] = list.filter(isObj).map((b) => ({
        id: str(b.id) || uid('b'),
        x: num(b.x, 0),
        y: num(b.y, 0),
        w: Math.max(10, num(b.w, o.width)),
        vAnchor: ['top', 'middle', 'bottom'].includes(b.vAnchor) ? b.vAnchor : 'bottom',
        align: ['left', 'center', 'right'].includes(b.align) ? b.align : 'center',
        gap: num(b.gap, 12),
        langs: (Array.isArray(b.langs) ? b.langs : []).filter((id) => langIds.has(id)),
      }));
    }
    const kind = ['stack', 'side', 'custom'].includes(l.kind) ? l.kind : 'custom';
    return { id: str(l.id) || uid('lay'), name: str(l.name, 'Mise en page'), kind, blocks };
  });
  void outIds;
  const layoutIds = new Set(p.layouts.map((l) => l.id));
  if (!layoutIds.has(p.defaultLayout)) p.defaultLayout = p.layouts[0].id;

  p.cues = (Array.isArray(input.cues) ? input.cues : base.cues).filter(isObj).map((c) => {
    if (c.type === 'marker') {
      return {
        id: str(c.id) || uid('m'),
        type: 'marker',
        kind: MARKER_KINDS.some((k) => k.id === c.kind) ? c.kind : 'scene',
        label: str(c.label),
      };
    }
    const texts = {};
    if (isObj(c.texts)) for (const [k, v] of Object.entries(c.texts)) if (langIds.has(k)) texts[k] = str(v);
    const colors = {};
    if (isObj(c.colors)) for (const [k, v] of Object.entries(c.colors)) if (langIds.has(k) && colorValue(v)) colors[k] = colorValue(v);
    // Taille propre à une cellule (exception) : de 40 à 300 % de la taille de la langue ; 100 % n'est pas gardé.
    const sizes = {};
    if (isObj(c.sizes))
      for (const [k, v] of Object.entries(c.sizes)) {
        const n = Math.round(Number(v));
        if (langIds.has(k) && n >= 40 && n <= 300 && n !== 100) sizes[k] = n;
      }
    const osc = (Array.isArray(c.osc) ? c.osc : []).map((m) => normalizeOscMessage(m, false)).filter(Boolean).slice(0, 16);
    return {
      id: str(c.id) || uid('t'),
      type: 'title',
      texts,
      character: charIds.has(c.character) ? c.character : null,
      note: str(c.note),
      layout: layoutIds.has(c.layout) ? c.layout : null,
      bg: bgIds.has(c.bg) ? c.bg : null,
      transition: normalizeTransition(c.transition),
      autoNext: Number(c.autoNext) > 0 ? Math.round(Number(c.autoNext) * 10) / 10 : null,
      colors,
      ...(Object.keys(sizes).length ? { sizes } : {}),
      ...(osc.length ? { osc } : {}),
      cut: !!c.cut,
      review: isObj(c.review) ? { at: str(c.review.at), source: str(c.review.source, 'édition') } : null,
    };
  });
  // Identifiants en double (copier-coller de fichiers) : on les régénère.
  const seen = new Set();
  for (const c of p.cues) {
    if (seen.has(c.id)) c.id = uid(c.type === 'marker' ? 'm' : 't');
    seen.add(c.id);
  }

  p.style = { ...DEFAULT_STYLE, ...(isObj(input.style) ? input.style : {}) };
  for (const k of Object.keys(DEFAULT_STYLE)) {
    if (typeof DEFAULT_STYLE[k] === 'number') p.style[k] = num(p.style[k], DEFAULT_STYLE[k]);
  }
  if (!TRANSITIONS.some((x) => x.id === p.style.transition)) p.style.transition = 'cut';
  p.split = { ...DEFAULT_SPLIT, ...(isObj(input.split) ? input.split : {}) };
  // Enregistrements des tops (REC), pour l'export SRT et l'enchaînement automatique.
  p.recordings = (Array.isArray(input.recordings) ? input.recordings : []).filter(isObj).map((r) => ({
    id: str(r.id) || uid('rec'),
    name: str(r.name, 'Enregistrement'),
    startedAt: str(r.startedAt),
    startEpoch: num(r.startEpoch, 0),
    durationMs: num(r.durationMs, 0),
    events: (Array.isArray(r.events) ? r.events : []).filter(isObj).map((e) => ({
      t: num(e.t, 0),
      kind: ['show', 'black', 'clear', 'end'].includes(e.kind) ? e.kind : 'clear',
      cueId: e.cueId ? str(e.cueId) : null,
      number: e.number == null ? null : num(e.number, null),
      texts: isObj(e.texts) ? Object.fromEntries(Object.entries(e.texts).map(([k, v]) => [k, str(v)])) : null,
    })),
  }));
  // Polices intégrées au projet (fichiers encodés en base64).
  p.fonts = (Array.isArray(input.fonts) ? input.fonts : []).filter((f) => isObj(f) && typeof f.data === 'string' && f.data).map((f) => ({
    id: str(f.id) || uid('f'),
    family: str(f.family, 'Police intégrée'),
    style: f.style === 'italic' ? 'italic' : 'normal',
    weight: [100, 200, 300, 400, 500, 600, 700, 800, 900].includes(Number(f.weight)) ? Number(f.weight) : 400,
    format: ['truetype', 'opentype', 'woff', 'woff2'].includes(f.format) ? f.format : 'truetype',
    fileName: str(f.fileName),
    data: f.data,
  }));
  const ic = isObj(input.control) ? input.control : {};
  // Touches : une action apparue dans une version plus récente (ex. « à revoir » = R) ne reprend pas
  // une touche que le projet utilise déjà pour autre chose.
  const ownKeys = isObj(ic.keys) ? ic.keys : {};
  const used = new Set(Object.values(ownKeys).filter(Array.isArray).flat());
  const keys = {};
  for (const [k, codes] of Object.entries(DEFAULT_CONTROL.keys)) keys[k] = k in ownKeys ? ownKeys[k] : codes.filter((c) => !used.has(c));
  for (const [k, v] of Object.entries(ownKeys)) if (!(k in keys)) keys[k] = v;
  p.control = {
    ...structuredCloneSafe(DEFAULT_CONTROL),
    ...ic,
    midi: { ...DEFAULT_CONTROL.midi, ...(isObj(ic.midi) ? ic.midi : {}) },
    keys,
    oscOut: normalizeOscOut(ic.oscOut, ic),
  };
  // L'ancien « Renvoyer l'état vers » est devenu une destination de l'envoi OSC : on ne le garde pas en double.
  if (!isObj(ic.oscOut) && p.control.oscOut.destinations.length) {
    p.control.feedbackHost = '';
    p.control.feedbackPort = 0;
  }
  return p;
}

/** Numéro de chaque surtitre (les repères ne sont pas numérotés). */
export function numberTitles(cues) {
  const map = new Map();
  let n = 0;
  for (const c of cues) if (c.type === 'title') map.set(c.id, ++n);
  return map;
}

export function titleCount(cues) {
  let n = 0;
  for (const c of cues) if (c.type === 'title') n++;
  return n;
}

export function nextTitleIndex(cues, from) {
  for (let i = from + 1; i < cues.length; i++) if (cues[i].type === 'title') return i;
  return -1;
}

export function prevTitleIndex(cues, from) {
  for (let i = Math.min(from, cues.length) - 1; i >= 0; i--) if (cues[i].type === 'title') return i;
  return -1;
}

/** Surtitre joué en représentation : un surtitre qui n'est pas désactivé. */
export const isPlayable = (c) => !!c && c.type === 'title' && !c.cut;

/** Suivant / précédent pour le GO : les surtitres désactivés sont sautés. */
export function nextPlayableIndex(cues, from) {
  for (let i = from + 1; i < cues.length; i++) if (isPlayable(cues[i])) return i;
  return -1;
}

export function prevPlayableIndex(cues, from) {
  for (let i = Math.min(from, cues.length) - 1; i >= 0; i--) if (isPlayable(cues[i])) return i;
  return -1;
}

export function titleIndexByNumber(cues, n) {
  let k = 0;
  for (let i = 0; i < cues.length; i++) if (cues[i].type === 'title' && ++k === n) return i;
  return -1;
}

/** Ajoute une langue au projet et la place dans les mises en page existantes. */
export function addLanguage(project, lang) {
  const allLangs = [...project.languages.map((l) => l.id), lang.id];
  const layouts = project.layouts.map((l) => {
    // Un modèle « côte à côte » encore intact est recalculé : une colonne par langue.
    if (l.kind === 'side') {
      return { ...l, blocks: Object.fromEntries(project.outputs.map((o) => [o.id, sideBySideBlocks(o, allLangs)])) };
    }
    const blocks = {};
    for (const [outId, list] of Object.entries(l.blocks)) {
      if (!list.length) {
        blocks[outId] = list;
        continue;
      }
      // Dans une mise en page côte à côte, chaque bloc a une langue : on ajoute la nouvelle au dernier bloc.
      const last = list[list.length - 1];
      blocks[outId] = [...list.slice(0, -1), { ...last, langs: [...last.langs, lang.id] }];
    }
    return { ...l, blocks };
  });
  return { ...project, languages: [...project.languages, lang], layouts };
}

export function removeLanguage(project, langId) {
  if (project.languages.length <= 1) return project;
  const languages = project.languages.filter((l) => l.id !== langId);
  const layouts = project.layouts.map((l) =>
    l.kind === 'side'
      ? { ...l, blocks: Object.fromEntries(project.outputs.map((o) => [o.id, sideBySideBlocks(o, languages.map((x) => x.id))])) }
      : {
          ...l,
          blocks: Object.fromEntries(
            Object.entries(l.blocks).map(([o, list]) => [o, list.map((b) => ({ ...b, langs: b.langs.filter((x) => x !== langId) }))]),
          ),
        },
  );
  const cues = project.cues.map((c) => {
    if (c.type !== 'title' || (!(langId in c.texts) && !(c.colors && langId in c.colors) && !(c.sizes && langId in c.sizes))) return c;
    const texts = { ...c.texts };
    delete texts[langId];
    const colors = { ...(c.colors || {}) };
    delete colors[langId];
    const out = { ...c, texts, colors };
    if (c.sizes) {
      const sizes = { ...c.sizes };
      delete sizes[langId];
      if (Object.keys(sizes).length) out.sizes = sizes;
      else delete out.sizes;
    }
    return out;
  });
  // Une sortie limitée à cette seule langue repasse à « toutes les langues » plutôt que de rester noire.
  const outputs = project.outputs.map((o) => {
    if (!Array.isArray(o.langs)) return o;
    const rest = o.langs.filter((x) => x !== langId);
    return { ...o, langs: rest.length ? rest : null };
  });
  return {
    ...project,
    languages,
    layouts,
    cues,
    outputs,
    referenceLanguage: project.referenceLanguage === langId ? languages[0].id : project.referenceLanguage,
  };
}

/** Ajoute une sortie et lui crée des blocs dans chaque mise en page (copie mise à l'échelle de la première sortie). */
export function addOutput(project, output) {
  const first = project.outputs[0];
  const layouts = project.layouts.map((l) => {
    const src = (first && l.blocks[first.id]) || [];
    const sx = first ? output.width / first.width : 1;
    const sy = first ? output.height / first.height : 1;
    const copy = src.length
      ? src.map((b) => ({ ...b, id: uid('b'), x: Math.round(b.x * sx), y: Math.round(b.y * sy), w: Math.round(b.w * sx), langs: [...b.langs] }))
      : stackedBlocks(output, project.languages.map((x) => x.id));
    return { ...l, blocks: { ...l.blocks, [output.id]: copy } };
  });
  return { ...project, outputs: [...project.outputs, output], layouts };
}

export function removeOutput(project, outputId) {
  if (project.outputs.length <= 1) return project;
  return {
    ...project,
    outputs: project.outputs.filter((o) => o.id !== outputId),
    layouts: project.layouts.map((l) => {
      const blocks = { ...l.blocks };
      delete blocks[outputId];
      return { ...l, blocks };
    }),
  };
}

/** Adapte les positions des blocs quand la résolution d'une sortie change. */
export function rescaleOutput(project, outputId, width, height) {
  const out = project.outputs.find((o) => o.id === outputId);
  if (!out) return project;
  const sx = width / out.width;
  const sy = height / out.height;
  return {
    ...project,
    outputs: project.outputs.map((o) => (o.id === outputId ? { ...o, width, height } : o)),
    layouts: project.layouts.map((l) => ({
      ...l,
      blocks: {
        ...l.blocks,
        [outputId]: (l.blocks[outputId] || []).map((b) => ({
          ...b,
          x: Math.round(b.x * sx),
          y: Math.round(b.y * sy),
          w: Math.round(b.w * sx),
        })),
      },
    })),
  };
}

export function findById(list, id) {
  return list.find((x) => x.id === id) || null;
}

/** Résout la mise en page et le fond effectifs d'un surtitre. */
export function resolveLayout(project, cue, liveLayoutId) {
  const id = (cue && cue.layout) || liveLayoutId || project.defaultLayout;
  return findById(project.layouts, id) || project.layouts[0];
}

export function resolveBackground(project, cue, liveBgId) {
  const id = liveBgId || (cue && cue.bg) || project.defaultBackground;
  return findById(project.backgrounds, id) || project.backgrounds[0];
}

/** Trouve une mise en page ou un fond par identifiant, nom (insensible à la casse) ou numéro (1 = premier). */
export function findByRef(list, ref) {
  if (ref == null || ref === '') return null;
  const byId = list.find((x) => x.id === ref);
  if (byId) return byId;
  const s = String(ref).trim().toLowerCase();
  const byName = list.find((x) => x.name.trim().toLowerCase() === s);
  if (byName) return byName;
  const n = Number(ref);
  if (Number.isInteger(n) && n >= 1 && n <= list.length) return list[n - 1];
  return null;
}

/** Message quand un fichier vient d'une version plus récente du logiciel (format plus élevé). */
export function newerFormatNotice(version) {
  return Number(version) > FORMAT_VERSION
    ? `Ce fichier a été enregistré par une version plus récente de ${APP_NAME}. Certaines informations peuvent manquer ou mal s’afficher, et l’enregistrer ici pourrait les perdre : mettez ${APP_NAME} à jour sur cet ordinateur.`
    : '';
}
