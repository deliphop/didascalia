// Conversion d'un projet Glypheo (modèle simple lu par src/main/glypheo.js) en spectacle
// Didascalia, avec le rapport de tout ce qui a été repris, adapté, perdu ou reste à vérifier.
//
// Correspondances :
// - piste → langue (nom, couleur, taille relative, italique), d'après le style de la majorité de ses surtitres ;
// - panneau → sortie : à la taille de l'écran assigné dans Glypheo (sinon 1920 × 1080), le panneau placé sur l'écran
//   d'après ses alignements ; le zoom donne la taille du texte, propre à chaque sortie si elle diffère ;
// - fond du panneau → couleur de l'écran de la sortie ; groupe → repère (s'il y en a plusieurs) ;
// - surtitre → surtitre (désactivé, transition, mise en forme) ; numéro Glypheo différent du nôtre → note du surtitre.
// Les points marqués « à vérifier » sont des hypothèses sur le format de Glypheo, à confirmer sur de vrais fichiers.

import { defaultProject, makeLanguage, makeTitle, makeMarker, guessLanguage, stackedBlocks, sideBySideBlocks, normalizeProject, DEFAULT_SPLIT, DEFAULT_STYLE, uid } from './model.js';
import { runsToMarkup, normalizeHex, lineLengths } from './markup.js';

export const REPORT_KINDS = [
  { id: 'check', label: 'À vérifier' },
  { id: 'lost', label: 'Perdu' },
  { id: 'adapt', label: 'Adapté' },
  { id: 'info', label: 'Repris et à savoir' },
];

/** Taille maximale d'une sortie créée depuis un panneau. */
const MAX_OUTPUT = 7680;

const hex2 = (n) => Math.round(Math.min(1, Math.max(0, Number(n) || 0)) * 255).toString(16).padStart(2, '0');
/** { r, g, b } (0 à 1) → #rrggbb. */
export function rgbHex(c) {
  return c && typeof c === 'object' ? `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}` : null;
}

const fmtNum = (n, d = 1) => (Math.round(n * 10 ** d) / 10 ** d).toLocaleString('fr-CH');
const fmtSec = (ms) => `${fmtNum(ms / 1000)} s`;
const pl = (n, one, many) => `${n} ${n > 1 ? many : one}`;

/**
 * Nom PostScript d'une police Apple → { family, bold, italic }.
 * « Helvetica-BoldOblique » → Helvetica, gras, italique ; « TimesNewRomanPSMT » → Times New Roman.
 */
export function fontInfo(psName) {
  const name = String(psName || '').trim();
  if (!name) return { family: null, bold: false, italic: false };
  const dash = name.indexOf('-');
  const style = dash > 0 ? name.slice(dash + 1) : '';
  const bold = /(bold|black|heavy|semibold|demi|extrabold|ultrabold)/i.test(style);
  const italic = /(italic|oblique|^it$|ital)/i.test(style);
  if (name.startsWith('.')) return { family: 'system-ui', bold, italic };
  let fam = (dash > 0 ? name.slice(0, dash) : name).replace(/(PSMT|PS|MT)$/, '');
  fam = fam.replace(/([a-z])([A-Z])/g, '$1 $2').trim() || name;
  return { family: fam, bold, italic };
}

/** Famille → valeur CSS, avec Arial en secours (mêmes largeurs que Helvetica, présente sur Mac et Windows). */
export function cssFamily(family) {
  if (!family) return DEFAULT_STYLE.fontFamily;
  if (family === 'system-ui') return 'system-ui, Arial, sans-serif';
  if (family === 'Helvetica') return 'Helvetica, Arial, sans-serif';
  if (family === 'Arial') return 'Arial, Helvetica, sans-serif';
  const q = /^[A-Za-z-]+$/.test(family) ? family : `"${family.replace(/"/g, '')}"`;
  return `${q}, Arial, sans-serif`;
}

/** Nom de couleur en français, pour la palette (« Rouge », « Jaune »…). */
export function colorNameFr(hex) {
  const h6 = normalizeHex(hex) || '#ffffff';
  const r = parseInt(h6.slice(1, 3), 16) / 255;
  const g = parseInt(h6.slice(3, 5), 16) / 255;
  const b = parseInt(h6.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d < 0.08 || s < 0.15) return l > 0.9 ? 'Blanc' : l < 0.12 ? 'Noir' : 'Gris';
  let hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  hue *= 60;
  if (hue < 0) hue += 360;
  if (hue < 15 || hue >= 345) return 'Rouge';
  if (hue < 40) return 'Orange';
  if (hue < 70) return 'Jaune';
  if (hue < 160) return 'Vert';
  if (hue < 200) return 'Cyan';
  if (hue < 255) return 'Bleu';
  if (hue < 290) return 'Violet';
  return 'Rose';
}

/** Numéro affiché par Glypheo (hypothèse : index 0 = n° 1, intermédiaire = « parent.1 »). */
export function glypheoNumber(s) {
  if (!Number.isFinite(s.index)) return null;
  return s.parentIndex >= 0 ? `${s.parentIndex + 1}.${s.index + 1}` : String(s.index + 1);
}

/** Alignement de paragraphe Apple (0 gauche, 1 droite, 2 centre, 3 justifié, 4 naturel) → Didascalia. */
function alignOf(a) {
  if (a === 0 || a === 4) return 'left';
  if (a === 1) return 'right';
  return 'center';
}
const ALIGN_LABEL = { left: 'à gauche', right: 'à droite', center: 'centré' };

const EFFECTS = {
  NSShadow: 'ombre',
  NSKern: 'interlettrage',
  NSBackgroundColor: 'surlignage',
  NSStrokeWidth: 'contour',
  NSStrokeColor: 'contour',
  NSSuperScript: 'exposant',
  NSBaselineOffset: 'décalage vertical',
  NSObliqueness: 'inclinaison',
  NSExpansion: 'étirement',
  NSLink: 'lien',
  NSLigature: 'ligatures',
  NSUnderlineColor: 'couleur du souligné',
  NSStrikethroughColor: 'couleur du barré',
};

const LOST_TEXT = {
  runs: 'Mise en forme par mot illisible : texte repris sans ses styles',
  partialSize: 'Taille différente sur une partie du texte seulement : non reprise',
  font: 'Autre police sur une partie du texte : non reprise (une seule police par spectacle)',
  underline: 'Souligné : n’existe pas dans Didascalia',
  strike: 'Barré : non repris',
  align: 'Alignement propre à un surtitre : non repris (l’alignement se règle par sortie)',
  unbold: 'Passage non gras dans un texte gras par défaut : affiché en gras',
  unitalic: 'Passage droit dans une piste en italique : affiché en italique',
  sizeClamp: 'Taille de cellule hors limites : ramenée entre 40 et 300 %',
};

const nl = (s) => String(s ?? '').replace(/\r\n?|\u2028|\u2029/g, '\n');
/** Ligatures typographiques venues d'un copier-coller de PDF (ﬀ, ﬁ, ﬂ…) → lettres simples. */
const LIGATURES = /[\uFB00-\uFB06]/g;

/**
 * Enlève les espaces en début et en fin de chaque ligne (passages stylés gardés) : dans un texte centré, ils
 * décalent la ligne d'un demi-espace. Renvoie les passages et s'il y a eu un changement.
 */
function trimRuns(items) {
  const chars = [];
  items.forEach((it, i) => {
    for (const ch of it.text) chars.push({ ch, i });
  });
  const space = (c) => c === ' ' || c === '\t';
  const keep = chars.map(() => true);
  let edge = true;
  for (let k = 0; k < chars.length; k++) {
    if (chars[k].ch === '\n') edge = true;
    else if (edge && space(chars[k].ch)) keep[k] = false;
    else edge = false;
  }
  edge = true;
  for (let k = chars.length - 1; k >= 0; k--) {
    if (chars[k].ch === '\n') edge = true;
    else if (edge && space(chars[k].ch)) keep[k] = false;
    else edge = false;
  }
  const out = items.map((it) => ({ ...it, text: '' }));
  chars.forEach((c, k) => {
    if (keep[k]) out[c.i].text += c.ch;
  });
  return { items: out.filter((x) => x.text.length), changed: keep.some((x) => !x) };
}
const listNums = (nums) => {
  const u = [...new Set(nums)];
  return u.length > 10 ? `${u.slice(0, 10).join(', ')}… (${u.length} surtitres)` : u.join(', ');
};

/** Résumé d'un projet Glypheo (en-tête de la fenêtre d'import). */
export function glypheoSummary(g) {
  const all = g.groups.flatMap((x) => x.surtitles);
  return {
    tracks: g.tracks.length,
    panels: g.panels.length,
    groups: g.groups.length,
    titles: all.length,
    disabled: all.filter((s) => !s.enable).length,
    intermediates: all.filter((s) => s.parentIndex >= 0).length,
    transitions: all.filter((s) => s.transition).length,
  };
}

/** Panneaux qui deviennent des sorties par défaut : ceux qui affichent au moins une piste. */
export function defaultPanelSlots(g) {
  const ids = new Set(g.tracks.map((t) => t.id));
  return g.panels.filter((pn) => pn.tracks.some((id) => ids.has(id))).map((pn) => pn.slot);
}

/** Écart maximal (sur 255, par composante) entre deux couleurs considérées comme identiques. */
const COLOR_MERGE = 40;
const hexDist = (a, b) => {
  const c = (h, i) => parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16);
  return Math.max(Math.abs(c(a, 0) - c(b, 0)), Math.abs(c(a, 1) - c(b, 1)), Math.abs(c(a, 2) - c(b, 2)));
};
const even = (n) => Math.max(16, 2 * Math.round(n / 2));
const top1 = (m) => [...m].sort((a, b) => b[1] - a[1])[0];

/**
 * Projet Glypheo → { project, report, outputs }.
 * opts.title : titre du spectacle ; opts.panels : emplacements des panneaux à reprendre (tous par défaut).
 * report : [{ kind: 'check' | 'lost' | 'adapt' | 'info', text }] ; outputs : [{ slot, outputId, width, height, textScale }].
 *
 * Tailles : le texte affiché par Glypheo mesure « taille du passage × zoom du panneau », en pixels de l'écran
 * (vérifié sur un vrai fichier : les lignes y tiennent dans la largeur du panneau). La taille de référence d'une langue
 * est celle de la majorité de ses surtitres, pas celle du style de la piste, que les compagnies remplacent souvent.
 */
export function glypheoToProject(g, opts = {}) {
  const report = [];
  const add = (kind, text) => report.push({ kind, text });
  const p = defaultProject();
  p.title = String(opts.title || '').trim() || 'Spectacle Glypheo';

  const wanted = Array.isArray(opts.panels) ? new Set(opts.panels) : null;
  const chosen = g.panels.filter((pn) => !wanted || wanted.has(pn.slot));
  const allTitles = g.groups.flatMap((grp) => grp.surtitles);

  // --- Pistes : une piste vide qu'aucun panneau retenu n'affiche n'est pas reprise ----------------
  const shownTrackIds = new Set(chosen.flatMap((pn) => pn.tracks));
  const hasText = (t) => allTitles.some((s) => s.texts[t.id] && s.texts[t.id].string.trim());
  let tracks = g.tracks.filter((t) => hasText(t) || shownTrackIds.has(t.id));
  if (!tracks.length) tracks = g.tracks.length ? [g.tracks[0]] : [{ id: '__texte', name: 'Texte', style: {} }];
  for (const t of g.tracks) if (!tracks.includes(t)) add('info', `Piste « ${t.name} » vide : non reprise.`);

  // --- Style de référence de chaque piste : celui de la majorité de ses surtitres (en caractères) ----
  const runsOfText = (st, t) => (st.defaultStyle || !st.runs || !st.runs.length ? [{ text: st.string, style: t.style }] : st.runs);
  const visibleLen = (x) => String(x || '').replace(/\s+/g, '').length;
  const base = new Map();
  const colorUse = new Map(); // couleur de passage différente de celle de sa piste → nombre de caractères
  for (const t of tracks) {
    const sizes = new Map();
    const colors = new Map();
    const fonts = new Map();
    for (const s of allTitles) {
      const st = s.texts[t.id];
      if (!st) continue;
      for (const r of runsOfText(st, t)) {
        const n = visibleLen(r.text);
        if (!n) continue;
        const rs = r.style || {};
        const size = rs.size > 0 ? rs.size : t.style.size;
        if (size > 0) sizes.set(size, (sizes.get(size) || 0) + n);
        const hex = rgbHex(rs.color) || rgbHex(t.style.color) || '#ffffff';
        colors.set(hex, (colors.get(hex) || 0) + n);
        const font = rs.font || t.style.font || '';
        fonts.set(font, (fonts.get(font) || 0) + n);
      }
    }
    const size = top1(sizes);
    const color = top1(colors);
    const font = top1(fonts);
    const b = {
      size: size ? size[0] : t.style.size > 0 ? t.style.size : 13,
      hex: color ? color[0] : rgbHex(t.style.color) || '#ffffff',
      font: fontInfo(font ? font[0] : t.style.font),
    };
    base.set(t.id, b);
    for (const [hex, n] of colors) if (hexDist(hex, b.hex) > COLOR_MERGE) colorUse.set(hex, (colorUse.get(hex) || 0) + n);
  }

  // Couleurs presque identiques (même teinte choisie plusieurs fois au sélecteur) : une seule, la plus utilisée.
  const reps = [];
  const colorMap = new Map();
  for (const [hex] of [...colorUse].sort((a, b) => b[1] - a[1])) {
    const rep = reps.find((r) => hexDist(r.hex, hex) <= COLOR_MERGE);
    if (rep) rep.members.push(hex);
    else reps.push({ hex, members: [hex] });
    colorMap.set(hex, (rep || reps[reps.length - 1]).hex);
  }

  // --- Panneaux retenus et langue de référence pour les tailles ----------------------------------
  const trackIds = new Set(tracks.map((t) => t.id));
  const usable = [];
  for (const pn of chosen) {
    const ids = pn.tracks.filter((id) => trackIds.has(id));
    if (!ids.length) add('lost', `Panneau « ${pn.title} » : aucune piste affichée, pas de sortie.`);
    else usable.push({ pn, ids });
  }
  const refTrack = (usable.length && tracks.find((t) => t.id === usable[0].ids[0])) || tracks[0];
  const refBase = base.get(refTrack.id);
  const globalBold = refBase.font.bold;

  // --- Pistes → langues ---------------------------------------------------------------------------
  const trackLang = new Map();
  const langTrack = new Map();
  p.languages = tracks.map((t) => {
    const b = base.get(t.id);
    const guess = guessLanguage(t.name);
    const lang = makeLanguage(guess ? guess.name : t.name, guess ? guess.code : null);
    lang.color = b.hex !== '#ffffff' ? b.hex : '';
    let scale = Math.round((b.size / refBase.size) * 100) / 100;
    if (scale < 0.3 || scale > 3) {
      add('adapt', `Piste « ${t.name} » : taille ramenée de ${Math.round(scale * 100)} % à ${scale < 0.3 ? 30 : 300} % de « ${refTrack.name} ».`);
      scale = Math.min(3, Math.max(0.3, scale));
    }
    lang.sizeScale = scale;
    lang.italic = b.font.italic;
    trackLang.set(t.id, lang);
    langTrack.set(lang.id, t);
    if (/^(track|piste)\s*\d*$/i.test(t.name.trim())) add('info', `Piste « ${t.name} » : nom par défaut de Glypheo, à renommer (Réglages › Langues).`);
    return lang;
  });
  p.referenceLanguage = p.languages[0].id;
  p.style.fontFamily = cssFamily(refBase.font.family);
  if (globalBold) p.style.fontWeight = 700;
  add('info', `${pl(tracks.length, 'piste', 'pistes')} → ${tracks.length > 1 ? 'langues' : 'langue'} : ${p.languages.map((l) => l.name).join(', ')}. Police du spectacle : ${refBase.font.family || 'par défaut'}.`);
  const resized = tracks.filter((t) => t.style.size > 0 && Math.abs(t.style.size - base.get(t.id).size) > 0.01);
  if (resized.length)
    add(
      'adapt',
      `Les surtitres ont leur propre taille, différente du style de leur piste (${resized.map((t) => `${t.name} : ${fmtNum(base.get(t.id).size)} au lieu de ${fmtNum(t.style.size)}`).join(' ; ')}) : c’est la taille des surtitres qui est reprise.`,
    );
  const otherFamilies = [...new Set(tracks.map((t) => base.get(t.id).font.family).filter((f) => f && f !== refBase.font.family))];
  if (otherFamilies.length) add('lost', `Police propre à une piste (${otherFamilies.join(', ')}) : Didascalia a une seule police pour tout le spectacle (${refBase.font.family}).`);
  const underlined = tracks.filter((t) => t.style.underline || t.style.strike).map((t) => t.name);
  if (underlined.length) add('lost', `Piste soulignée ou barrée (${underlined.join(', ')}) : non repris.`);
  const boldDiff = tracks.filter((t) => base.get(t.id).font.bold !== globalBold).map((t) => t.name);
  if (boldDiff.length) add('lost', `Gras différent selon les pistes (${boldDiff.join(', ')}) : la graisse est la même pour toutes les langues.`);

  // --- Panneaux → sorties -------------------------------------------------------------------------
  const outputsInfo = [];
  if (usable.length) {
    // Taille de chaque sortie : l'écran assigné dans Glypheo s'il est connu, sinon 1920 × 1080 si le panneau
    // y tient, sinon la taille du panneau. Un panneau plus grand que sa sortie y est réduit.
    const plan = usable.map(({ pn, ids }) => {
      const W = pn.width > 0 ? pn.width : 1024;
      const H = pn.height > 0 ? pn.height : 200;
      const zoom = (pn.zoom > 0 ? pn.zoom : 100) / 100;
      let ow;
      let oh;
      let from;
      if (pn.screen && pn.screen.width >= 16 && pn.screen.height >= 16) {
        ow = pn.screen.width;
        oh = pn.screen.height;
        from = 'screen';
      } else if (W <= 1920 && H <= 1080) {
        ow = 1920;
        oh = 1080;
        from = 'default';
      } else {
        ow = Math.min(MAX_OUTPUT, even(W));
        oh = Math.min(MAX_OUTPUT, even(H));
        from = 'panel';
      }
      const k = Math.min(1, ow / W, oh / H);
      return { pn, langs: ids.map((id) => trackLang.get(id)), W, H, zoom, ow, oh, k, from };
    });
    const ref = plan[0];
    const F = Math.max(8, Math.min(400, Math.round(refBase.size * ref.zoom * ref.k * 10) / 10));
    p.style.fontSize = F;
    const outs = [];
    const blocks = { glypheo: {}, stack: {}, side: {} };
    const placeNotes = [];
    const odd = [];
    plan.forEach((q, i) => {
      const { pn } = q;
      let textScale = Math.round(((q.zoom * q.k) / (ref.zoom * ref.k)) * 100);
      if (textScale < 20 || textScale > 500) {
        add('adapt', `Sortie « ${pn.title} » : taille du texte ramenée de ${textScale} % à ${textScale < 20 ? 20 : 500} %.`);
        textScale = Math.min(500, Math.max(20, textScale));
      }
      const bg = pn.background;
      const bgHex = bg && bg.a >= 0.5 ? rgbHex(bg) : null;
      const screenColor = bgHex && bgHex !== '#000000' ? bgHex : '';
      const o = {
        id: `o${i + 1}`,
        name: pn.title,
        width: q.ow,
        height: q.oh,
        display: null,
        send: 'screen',
        ndiName: '',
        ndiAlpha: false,
        ndiFps: 25,
        langs: q.langs.map((l) => l.id),
        screenColor,
        textScale,
      };
      outs.push(o);
      // Placement (hypothèse : alignements 0 = gauche / haut, 1 = centre / milieu, 2 = droite / bas) : le panneau
      // est placé sur l'écran, et le texte est calé du même côté dans le panneau.
      const pw = q.W * q.k;
      const ph = q.H * q.k;
      const hA = [0, 1, 2].includes(pn.hAlign) ? pn.hAlign : 1;
      const vA = [0, 1, 2].includes(pn.vAlign) ? pn.vAlign : 1;
      if (hA !== pn.hAlign || vA !== pn.vAlign) odd.push(pn.title);
      const x0 = hA === 0 ? 0 : hA === 2 ? q.ow - pw : (q.ow - pw) / 2;
      const y0 = vA === 0 ? 0 : vA === 2 ? q.oh - ph : (q.oh - ph) / 2;
      const v = vA === 0 ? 'top' : vA === 2 ? 'bottom' : 'middle';
      const y = v === 'top' ? y0 : v === 'bottom' ? y0 + ph : y0 + ph / 2;
      placeNotes.push(`« ${pn.title} » ${['à gauche', 'centré', 'à droite'][hA]}, ${['en haut', 'au milieu', 'en bas'][vA]}`);
      // Alignement des lignes : celui du paragraphe de la 1re piste affichée.
      const aligns = q.langs.map((l) => alignOf(langTrack.get(l.id).style.align));
      if (aligns.some((a) => a !== aligns[0])) add('lost', `Panneau « ${pn.title} » : pistes alignées différemment, la sortie est ${ALIGN_LABEL[aligns[0]]}.`);
      const gap = pn.autoSpace ? Math.round(F * (textScale / 100) * 0.25) : Math.max(0, Math.round(pn.trackSpace * q.k));
      blocks.glypheo[o.id] = [{ id: uid('b'), x: Math.round(x0), y: Math.round(y), w: Math.round(pw), vAnchor: v, align: aligns[0], gap, langs: [...o.langs] }];
      blocks.stack[o.id] = stackedBlocks(o, o.langs);
      blocks.side[o.id] = sideBySideBlocks(o, o.langs);
      outputsInfo.push({ slot: pn.slot, outputId: o.id, width: q.ow, height: q.oh, textScale });
      const where =
        q.from === 'screen'
          ? `l’écran de Glypheo, « ${pn.screen.name || 'sans nom'} »`
          : q.from === 'default'
            ? 'pas d’écran dans le fichier : 1920 × 1080 par défaut'
            : 'plus grand qu’un écran HD : taille du panneau';
      add('adapt', `Panneau « ${pn.title} » (${Math.round(q.W)} × ${Math.round(q.H)}) → sortie ${q.ow} × ${q.oh} (${where})${q.k < 1 ? `, panneau réduit à ${Math.round(q.k * 100)} %` : ''}.`);
      if (screenColor && (pw < q.ow - 1 || ph < q.oh - 1)) add('adapt', `Fond du panneau « ${pn.title} » (${screenColor}) : il remplit toute la sortie, pas seulement le panneau.`);
      else if (screenColor) add('info', `Fond du panneau « ${pn.title} » → couleur de l’écran de la sortie (${screenColor}).`);
      if (bg && bg.a >= 0.5 && bg.a < 1 && screenColor) add('adapt', `Fond semi-transparent du panneau « ${pn.title} » : rendu opaque.`);
    });
    p.outputs = outs;
    p.layouts = [
      { id: 'lay-glypheo', name: 'Glypheo', kind: 'custom', blocks: blocks.glypheo },
      { id: 'lay-stack', name: 'Empilées en bas', kind: 'stack', blocks: blocks.stack },
      { id: 'lay-side', name: 'Côte à côte', kind: 'side', blocks: blocks.side },
    ];
    p.defaultLayout = 'lay-glypheo';
    // Pas de rectangle derrière le texte : Glypheo n'en a pas.
    p.defaultBackground = 'bg-transp';
    add('info', `Taille du texte : taille des surtitres × zoom du panneau, en pixels de l’écran (${fmtNum(F)} px pour « ${refTrack.name} » sur « ${ref.pn.title} »).`);
    const scales = outs.filter((o) => o.textScale !== 100);
    if (scales.length) add('adapt', `Zooms ou tailles d’écran différents : taille du texte propre à ${scales.map((o) => `« ${o.name} » (${o.textScale} %)`).join(', ')}, dans Réglages › Sorties.`);
    add(
      'check',
      `Position : le panneau est placé sur l’écran d’après ses alignements, lus comme 0 = gauche ou haut, 1 = centre ou milieu, 2 = droite ou bas (${placeNotes.join(' ; ')}), et le texte est calé du même côté dans le panneau. À comparer avec Glypheo.`,
    );
    if (odd.length) add('check', `Alignement inconnu pour ${odd.map((x) => `« ${x} »`).join(', ')} : panneau centré.`);
    if (usable.some((u) => u.ids.length > 1 && !u.pn.autoSpace)) add('check', 'Espace entre pistes réglé à la main : repris tel quel. À comparer avec Glypheo.');
    if (usable.some((u) => u.ids.length > 1)) add('check', 'Plusieurs pistes dans un panneau : empilées l’une sous l’autre, dans l’ordre du panneau. À comparer avec Glypheo.');
    add('info', 'Écrans : à choisir pour chaque sortie (Réglages › Sorties).');
  } else {
    const o = { ...p.outputs[0], langs: null };
    const all = p.languages.map((l) => l.id);
    p.outputs = [o];
    p.layouts = [
      { id: 'lay-stack', name: 'Empilées en bas', kind: 'stack', blocks: { [o.id]: stackedBlocks(o, all) } },
      { id: 'lay-side', name: 'Côte à côte', kind: 'side', blocks: { [o.id]: sideBySideBlocks(o, all) } },
    ];
    p.defaultLayout = 'lay-stack';
    add('adapt', 'Aucun panneau retenu : une sortie standard de 1920 × 1080 avec toutes les langues, à la taille de texte par défaut.');
  }
  const shown = new Set(usable.flatMap((u) => u.ids.map((id) => trackLang.get(id).id)));
  if (usable.length) for (const l of p.languages) if (!shown.has(l.id)) add('info', `Langue « ${l.name} » : affichée sur aucune sortie (aucun panneau retenu ne montre sa piste).`);

  // --- Palette : chaque couleur de mot ou de cellule devient une couleur nommée -----------------------
  const byHex = new Map(p.palette.map((c) => [normalizeHex(c.color), c.name]));
  const names = new Set(p.palette.map((c) => c.name.toLowerCase()));
  const added = [];
  const colorName = (hex) => {
    if (byHex.has(hex)) return byHex.get(hex);
    const root = colorNameFr(hex);
    let name = root;
    let n = 2;
    while (names.has(name.toLowerCase())) name = `${root} ${n++}`;
    names.add(name.toLowerCase());
    byHex.set(hex, name);
    p.palette.push({ id: uid('pal'), name, color: hex });
    const rep = reps.find((r) => r.hex === hex);
    added.push(rep && rep.members.length > 1 ? `${name} (${hex}, ${rep.members.length} teintes très proches réunies)` : `${name} (${hex})`);
    return name;
  };

  // --- Surtitres ----------------------------------------------------------------------------------
  const lost = new Map();
  const stale = [];
  const spaced = [];
  const ligatures = [];
  const lose = (kind, num) => {
    if (!lost.has(kind)) lost.set(kind, []);
    lost.get(kind).push(num);
  };
  const convert = (st, track, lang, num) => {
    const b = base.get(track.id);
    const trackHex = rgbHex(track.style.color) || '#ffffff';
    // Surtitre au style de sa piste : Glypheo l'affiche avec le style actuel de la piste. Les attributs enregistrés
    // avec le texte peuvent dater d'un ancien style de piste : on ne les reprend pas, mais on le signale.
    if (st.defaultStyle && visibleLen(st.string)) {
      const tf = fontInfo(track.style.font);
      const differs = (st.runs || []).some((r) => {
        const s = r.style || {};
        const f = fontInfo(s.font || track.style.font);
        return (
          f.family !== tf.family || f.bold !== tf.bold || f.italic !== tf.italic || (s.size > 0 && track.style.size > 0 && Math.abs(s.size - track.style.size) > 0.01) ||
          (s.color && rgbHex(s.color) !== trackHex) || s.underline || s.strike
        );
      });
      if (differs) stale.push(num);
    }
    if (!st.defaultStyle && st.runsError) lose('runs', num);
    const rawItems = runsOfText(st, track).map((r) => {
      const s = r.style || {};
      const f = fontInfo(s.font || track.style.font);
      const size = s.size > 0 ? s.size : track.style.size > 0 ? track.style.size : b.size;
      const raw = rgbHex(s.color) || trackHex;
      // Couleur proche de celle de la langue : celle de la langue ; sinon la teinte retenue pour ce groupe de couleurs.
      const hex = hexDist(raw, b.hex) <= COLOR_MERGE ? b.hex : colorMap.get(raw) || raw;
      let text = nl(r.text);
      if (LIGATURES.test(text)) {
        text = text.replace(LIGATURES, (c) => c.normalize('NFKC'));
        ligatures.push(num);
      }
      LIGATURES.lastIndex = 0;
      return { text, f, hex, ratio: size / b.size, s };
    });
    const trimmed = trimRuns(rawItems);
    const items = trimmed.items;
    if (trimmed.changed && items.some((x) => visibleLen(x.text))) spaced.push(num);
    const visible = items.filter((x) => visibleLen(x.text));
    let cellHex = null;
    if (visible.length && visible.every((x) => x.hex === visible[0].hex) && visible[0].hex !== b.hex) cellHex = visible[0].hex;
    let ratio = 1;
    if (visible.length && visible.every((x) => Math.abs(x.ratio - visible[0].ratio) < 0.01)) ratio = visible[0].ratio;
    else if (visible.length) lose('partialSize', num);
    for (const x of visible) {
      if (x.f.family && b.font.family && x.f.family !== b.font.family) lose('font', num);
      if (x.s.underline) lose('underline', num);
      if (x.s.strike) lose('strike', num);
      for (const k of x.s.other || []) lose(`effect:${EFFECTS[k] || k}`, num);
      if (x.s.align != null && track.style.align != null && x.s.align !== track.style.align) lose('align', num);
      if (globalBold && !x.f.bold) lose('unbold', num);
      if (lang.italic && !x.f.italic) lose('unitalic', num);
    }
    const markup = runsToMarkup(
      items.map((x) => ({
        text: x.text,
        bold: x.f.bold && !globalBold,
        italic: x.f.italic && !lang.italic,
        color: !cellHex && x.hex !== b.hex ? colorName(x.hex) : null,
      })),
    ).replace(/^\n+|\n+$/g, '');
    const out = { markup };
    if (cellHex) out.color = colorName(cellHex);
    if (Math.abs(ratio - 1) >= 0.01) {
      let pct = Math.round(ratio * 100);
      if (pct < 40 || pct > 300) {
        lose('sizeClamp', num);
        pct = Math.min(300, Math.max(40, pct));
      }
      if (pct !== 100) out.size = pct;
    }
    return out;
  };

  const cues = [];
  const several = g.groups.length > 1;
  const transitions = [];
  let num = 0;
  let notes = 0;
  let restart = false;
  let disorder = [];
  for (const grp of g.groups) {
    if (several) cues.push(makeMarker(/^\s*act(e)?\b/i.test(grp.name) ? 'act' : 'scene', grp.name));
    let prevKey = null;
    for (const s of grp.surtitles) {
      num++;
      const texts = {};
      const colors = {};
      const sizes = {};
      for (const t of tracks) {
        const lang = trackLang.get(t.id);
        const st = s.texts[t.id];
        if (!st) {
          texts[lang.id] = '';
          continue;
        }
        const r = convert(st, t, lang, num);
        texts[lang.id] = r.markup;
        if (r.color) colors[lang.id] = r.color;
        if (r.size) sizes[lang.id] = r.size;
      }
      const label = glypheoNumber(s);
      const note = label && label !== String(num) ? `Glypheo n° ${label}` : '';
      if (note) notes++;
      const cue = makeTitle(texts, { colors, cut: !s.enable, note });
      if (Object.keys(sizes).length) cue.sizes = sizes;
      if (s.transition) transitions.push({ cue, ms: s.transitionMs });
      cues.push(cue);
      // Ordre du fichier gardé ; on signale s'il ne suit pas les numéros.
      if (Number.isFinite(s.index)) {
        const key = s.parentIndex >= 0 ? [s.parentIndex, s.index + 1] : [s.index, 0];
        if (prevKey && (key[0] < prevKey[0] || (key[0] === prevKey[0] && key[1] < prevKey[1]))) disorder.push(grp.name);
        prevKey = key;
      }
    }
    if (several && grp !== g.groups[0] && grp.surtitles[0] && grp.surtitles[0].parentIndex < 0 && grp.surtitles[0].index === 0) restart = true;
  }
  if (!cues.some((c) => c.type === 'title')) cues.push(makeTitle(Object.fromEntries(p.languages.map((l) => [l.id, '']))));
  p.cues = cues;

  const titles = cues.filter((c) => c.type === 'title');
  const sum = glypheoSummary(g);
  report.unshift({
    kind: 'info',
    text: `${pl(sum.titles, 'surtitre', 'surtitres')}${sum.disabled ? `, dont ${pl(sum.disabled, 'désactivé', 'désactivés')} (le GO passe par-dessus)` : ''}${sum.intermediates ? `${sum.disabled ? ' et' : ', dont'} ${pl(sum.intermediates, 'intermédiaire', 'intermédiaires')}` : ''}.`,
  });
  if (several) add('info', `${g.groups.length} groupes → ${g.groups.length} repères (${g.groups.map((x) => x.name).join(', ')}).`);
  else if (g.groups.length === 1) add('info', `Un seul groupe (« ${g.groups[0].name} ») : pas de repère.`);
  if (notes) add('check', `Numéros Glypheo : l’index 0 du fichier est lu comme le n° 1 et un intermédiaire comme « parent.1 ». Quand le numéro Glypheo diffère du nôtre, il est écrit dans la note du surtitre (${pl(notes, 'surtitre', 'surtitres')}) : colonne « Notes » de la grille, et PDF avec les notes.`);
  if (restart) add('check', 'Les numéros Glypheo semblent recommencer à chaque groupe : les notes « Glypheo n° » suivent ces numéros.');
  disorder = [...new Set(disorder)];
  if (disorder.length) add('check', `L’ordre du fichier ne suit pas les numéros (groupe ${disorder.map((x) => `« ${x} »`).join(', ')}) : l’ordre du fichier est gardé.`);

  // Transitions : sur tous les surtitres avec la même durée → transition du spectacle.
  if (transitions.length) {
    const ms0 = transitions[0].ms;
    const clampMs = (ms) => Math.max(0, Math.min(20000, Math.round(Number(ms) || 0)));
    if (transitions.length === titles.length && titles.length > 1 && transitions.every((t) => t.ms === ms0)) {
      p.style.transition = 'fade';
      p.style.fadeMs = clampMs(ms0);
      add('adapt', `Transition sur tous les surtitres → transition du spectacle : fondu enchaîné de ${fmtSec(clampMs(ms0))}.`);
    } else {
      for (const t of transitions) t.cue.transition = { type: 'fade', ms: clampMs(t.ms) };
      add('info', `${pl(transitions.length, 'transition', 'transitions')} → fondu enchaîné de même durée sur le surtitre concerné.`);
    }
    add('check', 'Transitions : le fondu est placé à l’arrivée du surtitre qui porte la transition dans Glypheo. Si Glypheo l’applique à son départ, il faut le décaler d’un surtitre.');
  }

  if (stale.length)
    add(
      'check',
      `Surtitres au style de leur piste dont le texte garde une autre mise en forme dans le fichier (n° ${listNums(stale)}) : c’est le style de la piste qui est repris, comme Glypheo l’affiche normalement. À comparer avec Glypheo.`,
    );
  for (const [kind, nums] of lost) {
    const label = kind.startsWith('effect:') ? `Effet « ${kind.slice(7)} » : non repris` : LOST_TEXT[kind];
    add('lost', `${label} (n° ${listNums(nums)}).`);
  }
  if (spaced.length) add('adapt', `Espaces en début ou en fin de ligne enlevés (${pl(new Set(spaced).size, 'surtitre', 'surtitres')}) : dans un texte centré, ils décalent la ligne.`);
  if (ligatures.length) add('adapt', `Ligatures typographiques (ﬀ, ﬁ, ﬂ…) remplacées par des lettres simples (n° ${listNums(ligatures)}) : certaines polices ne les ont pas.`);
  if (added.length) add('adapt', `Couleurs de mots ou de cellules → palette : ${added.join(', ')}. Changer une couleur de la palette la change dans tout le spectacle.`);

  // Limites des alertes calées sur les langues affichées, pour ne pas tout signaler en alerte.
  const alertLangs = usable.length ? p.languages.filter((l) => shown.has(l.id)) : p.languages;
  let needChars = 0;
  let needLines = 0;
  for (const c of titles) {
    if (c.cut) continue;
    for (const l of alertLangs) {
      const lens = lineLengths(c.texts[l.id] || '');
      if (!lens.length) continue;
      const scale = (l.sizeScale || 1) * (c.sizes && c.sizes[l.id] ? c.sizes[l.id] / 100 : 1);
      needLines = Math.max(needLines, lens.length);
      for (const n of lens) needChars = Math.max(needChars, Math.ceil(n * scale - 1e-9));
    }
  }
  const maxChars = Math.max(DEFAULT_SPLIT.maxChars, needChars);
  const maxLines = Math.max(DEFAULT_SPLIT.maxLines, needLines);
  p.split = { ...p.split, maxChars, maxLines };
  if (maxChars > DEFAULT_SPLIT.maxChars || maxLines > DEFAULT_SPLIT.maxLines) {
    const parts = [maxChars > DEFAULT_SPLIT.maxChars ? `${maxChars} caractères par ligne` : '', maxLines > DEFAULT_SPLIT.maxLines ? `${maxLines} lignes` : ''].filter(Boolean);
    add('adapt', `Limites des alertes portées à ${parts.join(' et ')} (le plus long des langues affichées), pour ne pas tout signaler en alerte.`);
  }
  if (g.unknown && g.unknown.length) add('check', `Éléments du fichier inconnus de Didascalia, ignorés : ${g.unknown.join(', ')}.`);

  const project = normalizeProject(p);
  return { project, report, outputs: outputsInfo };
}

/** Rapport en texte brut (pour le copier). */
export function reportText(fileName, report) {
  const lines = [`Import Glypheo — ${fileName}`];
  for (const k of REPORT_KINDS) {
    const items = report.filter((r) => r.kind === k.id);
    if (!items.length) continue;
    lines.push('', `${k.label} :`);
    for (const r of items) lines.push(`- ${r.text}`);
  }
  return lines.join('\n');
}
