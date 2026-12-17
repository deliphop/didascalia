// Lecture des fichiers Glypheo (.glypheo, logiciel de surtitrage pour macOS).
// Un fichier Glypheo est une liste de propriétés binaire (« bplist00 ») produite par
// NSKeyedArchiver. On la décode sans dépendance, puis on en tire un modèle simple
// et sérialisable (pistes, panneaux, groupes, surtitres, morceaux de texte stylés).
// La conversion en spectacle Didascalia se fait dans src/shared/glypheo.js.

import fs from 'node:fs/promises';
import path from 'node:path';

export const GLYPHEO_EXTENSION = 'glypheo';
export const isGlypheoFile = (f) => String(f).toLowerCase().endsWith(`.${GLYPHEO_EXTENSION}`);

const MAX_SIZE = 64 * 1024 * 1024;
const MAX_DEPTH = 400;

/** Référence vers un objet de l'archive ($objects). */
export class Uid {
  constructor(n) {
    this.uid = n;
  }
}

const fail = (msg) => {
  throw new Error(msg);
};

/** Décode une liste de propriétés binaire (format bplist00 d'Apple). */
export function parseBplist(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 40 || buf.toString('latin1', 0, 8) !== 'bplist00') {
    fail("Ce fichier n'est pas un fichier Glypheo : liste de propriétés binaire attendue.");
  }
  const t = buf.length - 32;
  const offsetSize = buf[t + 6];
  const refSize = buf[t + 7];
  const count = Number(buf.readBigUInt64BE(t + 8));
  const top = Number(buf.readBigUInt64BE(t + 16));
  const tableAt = Number(buf.readBigUInt64BE(t + 24));
  if (!offsetSize || !refSize || offsetSize > 8 || refSize > 8 || top >= count || tableAt + count * offsetSize > t) {
    fail('Fichier Glypheo abîmé (table des objets illisible).');
  }
  const uint = (at, size) => {
    if (at < 0 || at + size > buf.length) fail('Fichier Glypheo abîmé (lecture hors du fichier).');
    let v = 0;
    for (let i = 0; i < size; i++) v = v * 256 + buf[at + i];
    return v;
  };
  const offsets = new Array(count);
  for (let i = 0; i < count; i++) offsets[i] = uint(tableAt + i * offsetSize, offsetSize);

  const done = new Map();
  const lengthAt = (at, info) => {
    if (info !== 0xf) return { len: info, start: at + 1 };
    const m = buf[at + 1];
    if (m >> 4 !== 0x1) fail('Fichier Glypheo abîmé (longueur illisible).');
    const size = 1 << (m & 0xf);
    return { len: uint(at + 2, size), start: at + 2 + size };
  };
  const read = (idx, depth) => {
    if (depth > MAX_DEPTH) fail('Fichier Glypheo trop imbriqué.');
    if (done.has(idx)) return done.get(idx);
    if (idx < 0 || idx >= count) fail('Fichier Glypheo abîmé (référence invalide).');
    const at = offsets[idx];
    const marker = buf[at];
    const type = marker >> 4;
    const info = marker & 0xf;
    let v;
    switch (type) {
      case 0x0:
        v = info === 0x8 ? false : info === 0x9 ? true : null;
        break;
      case 0x1: {
        const size = 1 << info;
        if (size === 8 || size === 16) {
          const big = buf.readBigInt64BE(at + 1 + (size === 16 ? 8 : 0));
          v = big >= BigInt(Number.MIN_SAFE_INTEGER) && big <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(big) : big.toString();
        } else v = uint(at + 1, size);
        break;
      }
      case 0x2:
        v = info === 2 ? buf.readFloatBE(at + 1) : buf.readDoubleBE(at + 1);
        break;
      case 0x3:
        v = new Date((buf.readDoubleBE(at + 1) + 978307200) * 1000);
        break;
      case 0x4: {
        const { len, start } = lengthAt(at, info);
        v = buf.subarray(start, start + len);
        break;
      }
      case 0x5: {
        const { len, start } = lengthAt(at, info);
        v = buf.toString('latin1', start, start + len);
        break;
      }
      case 0x6: {
        const { len, start } = lengthAt(at, info);
        const copy = Buffer.from(buf.subarray(start, start + len * 2));
        copy.swap16();
        v = copy.toString('utf16le');
        break;
      }
      case 0x8:
        v = new Uid(uint(at + 1, info + 1));
        break;
      case 0xa:
      case 0xc: {
        const { len, start } = lengthAt(at, info);
        v = [];
        done.set(idx, v);
        for (let i = 0; i < len; i++) v.push(read(uint(start + i * refSize, refSize), depth + 1));
        return v;
      }
      case 0xd: {
        const { len, start } = lengthAt(at, info);
        v = {};
        done.set(idx, v);
        for (let i = 0; i < len; i++) {
          const k = read(uint(start + i * refSize, refSize), depth + 1);
          v[String(k)] = read(uint(start + (len + i) * refSize, refSize), depth + 1);
        }
        return v;
      }
      default:
        fail(`Fichier Glypheo : type de donnée inconnu (0x${type.toString(16)}).`);
    }
    done.set(idx, v);
    return v;
  };
  return read(top, 0);
}

/** Texte des valeurs d'une couleur Apple (« 1 0.5 0 1\0 »), stocké en octets. */
function numbersOf(v) {
  if (v == null) return null;
  const s = Buffer.isBuffer(v) ? v.toString('latin1') : String(v);
  const list = s
    .replace(/\0/g, ' ')
    .trim()
    .split(/\s+/)
    .map(Number)
    .filter((n) => Number.isFinite(n));
  return list.length ? list : null;
}

/** Couleur Apple (NSColor) → { r, g, b, a } entre 0 et 1, ou null si elle n'est pas lisible. */
export function colorOf(c, depth = 0) {
  if (!c || typeof c !== 'object' || depth > 4) return null;
  const clamp = (n) => Math.min(1, Math.max(0, Number(n) || 0));
  const rgb = numbersOf(c.NSRGB);
  if (rgb && rgb.length >= 3) return { r: clamp(rgb[0]), g: clamp(rgb[1]), b: clamp(rgb[2]), a: clamp(rgb.length > 3 ? rgb[3] : 1) };
  const w = numbersOf(c.NSWhite);
  if (w && w.length >= 1) return { r: clamp(w[0]), g: clamp(w[0]), b: clamp(w[0]), a: clamp(w.length > 1 ? w[1] : 1) };
  const cmyk = numbersOf(c.NSCMYK);
  if (cmyk && cmyk.length >= 4) {
    const [C, M, Y, K] = cmyk;
    return { r: clamp((1 - C) * (1 - K)), g: clamp((1 - M) * (1 - K)), b: clamp((1 - Y) * (1 - K)), a: clamp(cmyk.length > 4 ? cmyk[4] : 1) };
  }
  const comp = numbersOf(c.NSComponents);
  if (comp && comp.length >= 3) return { r: clamp(comp[0]), g: clamp(comp[1]), b: clamp(comp[2]), a: clamp(comp.length > 3 ? comp[3] : 1) };
  if (comp && comp.length >= 1) return { r: clamp(comp[0]), g: clamp(comp[0]), b: clamp(comp[0]), a: clamp(comp.length > 1 ? comp[1] : 1) };
  // Couleur nommée (catalogue) : Apple range une couleur de repli dans « NSColor ».
  if (c.NSColor) return colorOf(c.NSColor, depth + 1);
  return null;
}

/**
 * Décode l'archive NSKeyedArchiver. Les classes de base (tableaux, dictionnaires, textes,
 * texte stylé, couleur, police, paragraphe) deviennent des valeurs simples ; les autres classes
 * (celles de Glypheo) deviennent des objets { $class, ...clés }. Les objets partagés restent partagés.
 */
export function unarchive(root) {
  if (!root || root.$archiver !== 'NSKeyedArchiver' || !Array.isArray(root.$objects) || !root.$top) {
    fail("Ce fichier n'est pas un projet Glypheo (archive Apple attendue).");
  }
  const objs = root.$objects;
  const memo = new Map();
  const classes = new Set();
  const decode = (ref, depth = 0) => {
    if (depth > MAX_DEPTH) fail('Fichier Glypheo trop imbriqué.');
    if (!(ref instanceof Uid)) return ref;
    const i = ref.uid;
    if (memo.has(i)) return memo.get(i);
    const o = objs[i];
    if (o === '$null' || o === undefined) return null;
    if (o === null || typeof o !== 'object' || Buffer.isBuffer(o) || Array.isArray(o) || o instanceof Date || o instanceof Uid) {
      memo.set(i, o);
      return o;
    }
    const cls = o.$class instanceof Uid ? objs[o.$class.uid] : null;
    const name = cls && typeof cls.$classname === 'string' ? cls.$classname : 'Inconnu';
    classes.add(name);
    switch (name) {
      case 'NSArray':
      case 'NSMutableArray':
      case 'NSSet':
      case 'NSMutableSet':
      case 'NSOrderedSet':
      case 'NSMutableOrderedSet': {
        const arr = [];
        memo.set(i, arr);
        for (const r of o['NS.objects'] || []) arr.push(decode(r, depth + 1));
        return arr;
      }
      case 'NSDictionary':
      case 'NSMutableDictionary': {
        const d = {};
        memo.set(i, d);
        const keys = o['NS.keys'] || [];
        const vals = o['NS.objects'] || [];
        keys.forEach((k, j) => {
          d[String(decode(k, depth + 1))] = decode(vals[j], depth + 1);
        });
        return d;
      }
      case 'NSString':
      case 'NSMutableString': {
        const s = typeof o['NS.string'] === 'string' ? o['NS.string'] : String(decode(o['NS.string'], depth + 1) ?? '');
        memo.set(i, s);
        return s;
      }
      case 'NSData':
      case 'NSMutableData': {
        const d = decode(o['NS.data'], depth + 1);
        memo.set(i, d);
        return d;
      }
      case 'NSAttributedString':
      case 'NSMutableAttributedString': {
        const a = { $class: 'NSAttributedString' };
        memo.set(i, a);
        const s = decode(o.NSString, depth + 1);
        a.string = typeof s === 'string' ? s : '';
        a.attributes = decode(o.NSAttributes, depth + 1);
        a.info = decode(o.NSAttributeInfo, depth + 1);
        return a;
      }
      case 'NSColor': {
        const c = { $class: 'NSColor' };
        memo.set(i, c);
        for (const k of Object.keys(o)) if (k !== '$class') c[k] = decode(o[k], depth + 1);
        return c;
      }
      case 'NSFont': {
        const f = { $class: 'NSFont', name: String(decode(o.NSName, depth + 1) ?? ''), size: Number(o.NSSize) || 0 };
        memo.set(i, f);
        return f;
      }
      case 'NSParagraphStyle':
      case 'NSMutableParagraphStyle': {
        const p = { $class: 'NSParagraphStyle', alignment: Number.isFinite(o.NSAlignment) ? o.NSAlignment : null };
        memo.set(i, p);
        return p;
      }
      default: {
        const obj = { $class: name };
        memo.set(i, obj);
        for (const k of Object.keys(o)) if (k !== '$class') obj[k] = decode(o[k], depth + 1);
        return obj;
      }
    }
  };
  const top = root.$top.root !== undefined ? root.$top.root : Object.values(root.$top)[0];
  return { root: decode(top), classes: [...classes] };
}

// --- Modèle Glypheo simplifié ---------------------------------------------------

/** Clés connues de chaque classe Glypheo : les autres sont signalées dans le rapport. */
const KNOWN = {
  TCProject: ['groups', 'slots', 'tracks', 'uid'],
  TCTrack: ['defaultStyle', 'identifier', 'name', 'uid'],
  TCSlot: ['panel', 'uid'],
  TCPanel: ['autoSpace', 'backgroundColor', 'height', 'horizontalAlignment', 'outputScreen', 'title', 'trackSpace', 'tracks', 'uid', 'verticalAlignment', 'width', 'zoom'],
  TCGroup: ['name', 'surtitles', 'uid'],
  TCSurtitle: ['enable', 'index', 'parentIndex', 'trackSurtitles', 'transitionDuration', 'transitionEnabled', 'uid'],
  TCSurtitleText: ['attributedString', 'hasDefaultStyle', 'track', 'uid'],
  TCOutputScreen: ['displayID', 'displayName', 'displayOriginalFrame'],
};
const BASE_CLASSES = new Set([
  'NSArray', 'NSMutableArray', 'NSSet', 'NSMutableSet', 'NSOrderedSet', 'NSMutableOrderedSet', 'NSDictionary', 'NSMutableDictionary',
  'NSString', 'NSMutableString', 'NSData', 'NSMutableData', 'NSAttributedString', 'NSMutableAttributedString', 'NSColor', 'NSColorSpace',
  'NSFont', 'NSParagraphStyle', 'NSMutableParagraphStyle', 'NSTextTab', 'NSShadow',
]);
/** Attributs de texte lus directement. */
const TEXT_ATTRS = new Set(['NSFont', 'NSColor', 'NSParagraphStyle', 'NSUnderline', 'NSStrikethrough']);
/**
 * Attributs sans effet visible à reprendre : remplacement de police fait par macOS (NSOriginalFont), couleur de
 * contour sans épaisseur, ligatures, couleurs de souligné ou de barré, liens, marques de l'éditeur de texte…
 */
const SILENT_ATTRS = new Set([
  'NSOriginalFont', 'NSStrokeColor', 'NSLigature', 'NSUnderlineColor', 'NSStrikethroughColor', 'NSLink', 'NSToolTip', 'NSCursor',
  'NSMarkedClauseSegment', 'NSSpellingState', 'NSTextAlternatives', 'NSWritingDirection', 'NSLanguage', 'NSGlyphInfo', 'NSTextLayoutSection',
]);
/** Attributs numériques qui n'ont d'effet que s'ils ne valent pas zéro (interlettrage, contour, exposant…). */
const NUMERIC_ATTRS = new Set(['NSKern', 'NSStrokeWidth', 'NSBaselineOffset', 'NSObliqueness', 'NSExpansion', 'NSSuperScript']);

const finite = (v, d = null) => (Number.isFinite(Number(v)) && v !== null && v !== '' && typeof v !== 'boolean' ? Number(v) : d);
const text = (v, d = '') => (typeof v === 'string' ? v : v == null ? d : String(v));

/** Style d'un passage (dictionnaire d'attributs Apple) → { font, size, color, align, underline, strike, other }. */
export function styleOf(attrs) {
  const a = attrs && typeof attrs === 'object' && !Array.isArray(attrs) ? attrs : {};
  const font = a.NSFont && typeof a.NSFont === 'object' ? a.NSFont : null;
  const para = a.NSParagraphStyle && typeof a.NSParagraphStyle === 'object' ? a.NSParagraphStyle : null;
  return {
    font: font && font.name ? font.name : null,
    size: font && font.size > 0 ? font.size : null,
    color: colorOf(a.NSColor),
    align: para ? para.alignment : null,
    underline: !!finite(a.NSUnderline, 0),
    strike: !!finite(a.NSStrikethrough, 0),
    // Effets réellement visibles que Didascalia ne reprend pas (une valeur nulle ou un fond transparent ne compte pas).
    other: Object.keys(a).filter((k) => {
      if (TEXT_ATTRS.has(k) || SILENT_ATTRS.has(k)) return false;
      if (NUMERIC_ATTRS.has(k)) return finite(a[k], 0) !== 0;
      if (k === 'NSBackgroundColor') {
        const c = colorOf(a[k]);
        return !!c && c.a > 0;
      }
      return a[k] != null;
    }),
  };
}

/** Écran assigné à un panneau (TCOutputScreen) → { name, width, height }, ou null. */
export function screenOf(s) {
  if (!s || typeof s !== 'object') return null;
  const nums = String(s.displayOriginalFrame || '').match(/-?\d+(?:\.\d+)?/g);
  const width = nums && nums.length >= 4 ? Math.round(Number(nums[2])) : 0;
  const height = nums && nums.length >= 4 ? Math.round(Number(nums[3])) : 0;
  return { name: text(s.displayName).trim(), width: width > 0 ? width : 0, height: height > 0 ? height : 0 };
}

/** Entiers variables d'Apple (7 bits par octet, poids faible d'abord) de « NSAttributeInfo ». */
function varints(buf) {
  const out = [];
  let i = 0;
  while (i < buf.length) {
    let v = 0;
    let mul = 1;
    for (;;) {
      if (i >= buf.length) return null;
      const b = buf[i++];
      v += (b & 0x7f) * mul;
      if (b < 0x80) break;
      mul *= 128;
      if (mul > 2 ** 49) return null;
    }
    out.push(v);
  }
  return out;
}

/**
 * Texte stylé Apple → { string, runs: [{ text, style }], runsError }.
 * Un seul style : « NSAttributes » est un dictionnaire. Plusieurs : un tableau de dictionnaires, et
 * « NSAttributeInfo » donne pour chaque passage sa longueur (en unités UTF-16, comme les chaînes JS)
 * et le numéro de son style. Si ces informations ne concordent pas, on garde le texte sans ses styles par mot.
 */
export function runsOf(attributed) {
  const a = attributed && typeof attributed === 'object' ? attributed : { string: text(attributed) };
  const string = text(a.string);
  const attrs = a.attributes;
  if (!Array.isArray(attrs) || !Buffer.isBuffer(a.info)) {
    const one = Array.isArray(attrs) ? attrs[0] : attrs;
    return { string, runs: [{ text: string, style: styleOf(one) }], runsError: Array.isArray(attrs) && attrs.length > 1 };
  }
  const nums = varints(a.info);
  const runs = [];
  let pos = 0;
  let ok = !!nums && nums.length % 2 === 0;
  for (let k = 0; ok && k < nums.length; k += 2) {
    const len = nums[k];
    const idx = nums[k + 1];
    if (idx >= attrs.length || pos + len > string.length) ok = false;
    else {
      runs.push({ text: string.slice(pos, pos + len), style: styleOf(attrs[idx]) });
      pos += len;
    }
  }
  if (!ok || pos !== string.length) return { string, runs: [{ text: string, style: styleOf(attrs[0]) }], runsError: true };
  return { string, runs, runsError: false };
}

/**
 * Modèle simple et sérialisable d'un projet Glypheo (envoyé à l'interface).
 * tracks : [{ id, name, style }] ; panels : [{ slot, title, width, height, zoom, trackSpace, autoSpace,
 * vAlign, hAlign, background, screen, tracks: [id] }] ; groups : [{ name, surtitles: [{ enable, index,
 * parentIndex, transition, transitionMs, texts: { trackId: { string, runs, runsError, defaultStyle } } }] }] ;
 * unknown : éléments du fichier que ce lecteur ne connaît pas.
 */
export function glypheoModel(decoded) {
  const { root, classes = [] } = decoded || {};
  if (!root || root.$class !== 'TCProject') fail("Ce fichier n'est pas un projet Glypheo (projet TCProject attendu).");
  const unknown = new Set();
  const seen = new Set();
  const check = (obj, cls) => {
    if (!obj || typeof obj !== 'object' || seen.has(obj)) return;
    seen.add(obj);
    for (const k of Object.keys(obj)) if (k !== '$class' && !KNOWN[cls].includes(k)) unknown.add(`${cls}.${k}`);
  };
  for (const c of classes) if (!BASE_CLASSES.has(c) && !KNOWN[c] && c !== 'NSValue') unknown.add(c);
  check(root, 'TCProject');

  const list = (v) => (Array.isArray(v) ? v : []);
  const trackId = new Map();
  const tracks = list(root.tracks)
    .filter((t) => t && typeof t === 'object')
    .map((t, i) => {
      check(t, 'TCTrack');
      const id = text(t.identifier) || `piste-${i + 1}`;
      trackId.set(t, id);
      return { id, name: text(t.name).trim() || `Piste ${i + 1}`, style: styleOf(t.defaultStyle) };
    });
  const idOf = (t) => (t && typeof t === 'object' ? trackId.get(t) || text(t.identifier) : text(t));

  const panels = [];
  list(root.slots).forEach((slot, i) => {
    if (!slot || typeof slot !== 'object') return;
    check(slot, 'TCSlot');
    const pn = slot.panel;
    if (!pn || typeof pn !== 'object') return;
    check(pn, 'TCPanel');
    panels.push({
      slot: i,
      title: text(pn.title).trim() || `Panneau ${i + 1}`,
      width: finite(pn.width, 1024),
      height: finite(pn.height, 200),
      zoom: finite(pn.zoom, 100),
      trackSpace: finite(pn.trackSpace, 0),
      autoSpace: pn.autoSpace !== false,
      vAlign: finite(pn.verticalAlignment, 0),
      hAlign: finite(pn.horizontalAlignment, 0),
      background: colorOf(pn.backgroundColor),
      screen: pn.outputScreen && typeof pn.outputScreen === 'object' ? (check(pn.outputScreen, 'TCOutputScreen'), screenOf(pn.outputScreen)) : null,
      tracks: list(pn.tracks).map(idOf).filter(Boolean),
    });
  });

  const groups = list(root.groups)
    .filter((g) => g && typeof g === 'object')
    .map((g, gi) => {
      check(g, 'TCGroup');
      return {
        name: text(g.name).trim() || `Groupe ${gi + 1}`,
        surtitles: list(g.surtitles)
          .filter((s) => s && typeof s === 'object')
          .map((s) => {
            check(s, 'TCSurtitle');
            const texts = {};
            const ts = s.trackSurtitles && typeof s.trackSurtitles === 'object' ? s.trackSurtitles : {};
            for (const [key, st] of Object.entries(ts)) {
              if (!st || typeof st !== 'object') continue;
              check(st, 'TCSurtitleText');
              const id = st.track ? idOf(st.track) : key;
              texts[id || key] = { ...runsOf(st.attributedString), defaultStyle: st.hasDefaultStyle !== false };
            }
            return {
              enable: s.enable !== false,
              index: finite(s.index, null),
              parentIndex: finite(s.parentIndex, -1),
              transition: !!s.transitionEnabled,
              transitionMs: finite(s.transitionDuration, 1000),
              texts,
            };
          }),
      };
    });
  return { tracks, panels, groups, unknown: [...unknown].sort() };
}

/** Lit un fichier .glypheo → { fileName, title, data } (data : modèle simple, voir glypheoModel). */
export async function readGlypheoFile(file) {
  const st = await fs.stat(file);
  if (st.size > MAX_SIZE) fail('Fichier Glypheo trop volumineux.');
  const buf = await fs.readFile(file);
  const data = glypheoModel(unarchive(parseBplist(buf)));
  const fileName = path.basename(file);
  return { fileName, title: fileName.replace(/\.glypheo$/i, ''), data };
}
