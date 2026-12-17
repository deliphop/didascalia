// Découpage automatique d'un texte (une seule langue) en surtitres.
//
// Règles :
//  - limite en caractères par ligne et en lignes par surtitre ;
//  - coupure de préférence en fin de phrase, puis sur « ; : », puis sur la virgule ;
//  - tolérance : si la phrase se termine dans les quelques mots qui suivent la limite,
//    on la garde entière plutôt que de laisser un mot seul dans le surtitre suivant ;
//  - les espaces insécables (avant « ? ! : ; » en français) ne sont jamais coupés.

import { stripMarkup, balanceTags } from './markup.js';

// Les noms de couleur peuvent contenir des espaces (<c=jaune chanson>) : pendant le découpage,
// ces espaces sont remplacés par un caractère invisible pour que la balise reste d'un seul tenant.
const HOLD = '\u0007';
const protectTags = (s) => String(s).replace(/<c=[^<>\n]{1,40}>/gi, (m) => m.replace(/ /g, HOLD));
const releaseTags = (s) => String(s).replace(/\u0007/g, ' ');

const CLOSERS = `"»”’)\\]`;
const SENT_END = new RegExp(`[.!?…][${CLOSERS}]*$`);
const STRONG_END = new RegExp(`[;:][${CLOSERS}]*$`);
const WEAK_END = new RegExp(`[,—–][${CLOSERS}]*$`);
const GLUE_PREV = /^[?!:;»)\]…%]+[.,]?$/; // ponctuation détachée : se colle au mot précédent
const GLUE_NEXT = /^[«(\[]$/; // guillemet ou parenthèse ouvrante isolée : se colle au mot suivant
const NBSP = '\u00a0';
const SLACK = 1.25; // dépassement maximal accepté par la tolérance

const STOPWORDS = new Set(
  (
    "à a de d' du des la le les l' un une et ou en au aux pour par sur sous dans avec sans que qu' qui se s' ne n' " +
    "je j' tu il elle on nous vous ils elles ce c' cette ces mon ma mes ton ta tes son sa ses notre votre leur leurs " +
    'der die das den dem des und ein eine einen einem zu im am an auf mit von für ich du er sie es wir ihr ' +
    'il lo la gli le i e di da del della in con per un una che non mi ti si the a an of to and in on for'
  ).split(' '),
);

const plainLen = (s) => [...stripMarkup(s)].length;

/** Découpe un paragraphe en mots, en collant la ponctuation qui ne doit pas être séparée. */
export function tokenize(paragraph) {
  const raw = protectTags(paragraph).split(/[ \t \n]+/).filter(Boolean);
  const out = [];
  let pending = '';
  for (const t of raw) {
    const p = stripMarkup(t);
    if (out.length && !pending && GLUE_PREV.test(p)) {
      out[out.length - 1] += NBSP + t;
    } else if (GLUE_NEXT.test(p)) {
      pending += t + NBSP;
    } else {
      out.push(pending + t);
      pending = '';
    }
  }
  if (pending) {
    if (out.length) out[out.length - 1] += ' ' + pending.trim();
    else out.push(pending.trim());
  }
  return out;
}

/** Nombre de lignes nécessaires (retour à la ligne glouton, optimal pour une largeur fixe). */
function greedyLineCount(tokens, a, b, maxChars) {
  let lines = 0;
  let cur = -1;
  for (let k = a; k < b; k++) {
    const l = plainLen(tokens[k]);
    if (cur < 0) {
      cur = l;
      lines = 1;
    } else if (cur + 1 + l <= maxChars) {
      cur += 1 + l;
    } else {
      cur = l;
      lines++;
    }
  }
  return lines;
}

function segLen(tokens, a, b) {
  let n = 0;
  for (let k = a; k < b; k++) n += plainLen(tokens[k]) + (k > a ? 1 : 0);
  return n;
}

const endsSentence = (t) => SENT_END.test(stripMarkup(t));
const isStop = (t) => STOPWORDS.has(stripMarkup(t).toLowerCase());

/** Découpe une suite de mots en surtitres. Renvoie des paires [début, fin). */
export function segmentTokens(tokens, opt) {
  const { maxChars, maxLines, tolerance } = opt;
  const cap = maxChars * maxLines;
  const fits = (a, b) => greedyLineCount(tokens, a, b, maxChars) <= maxLines;
  const n = tokens.length;
  const segs = [];
  let i = 0;
  while (i < n) {
    let j = i + 1;
    while (j < n && fits(i, j + 1)) j++;
    if (j >= n) {
      segs.push([i, n]);
      break;
    }
    // Dernière coupure possible après une ponctuation donnée, avec un remplissage minimum.
    const lastBreak = (re, minFrac) => {
      for (let k = j; k > i; k--) {
        if (re.test(stripMarkup(tokens[k - 1])) && segLen(tokens, i, k) >= minFrac * cap) return k;
      }
      return -1;
    };
    // Tolérance : une fin de phrase (ou une ponctuation) dans les quelques mots qui suivent la limite.
    // Le dépassement est accepté s'il tient dans le nombre de lignes avec des lignes au plus 25 % plus longues.
    const slackFits = (b) => greedyLineCount(tokens, i, b, Math.floor(maxChars * SLACK)) <= maxLines;
    const findExt = (test) => {
      for (let k = j; k < Math.min(n, j + Math.max(0, tolerance)); k++) {
        if (test(k)) return slackFits(k + 1) ? k + 1 : -1;
      }
      return -1;
    };
    const ext = findExt((k) => k === n - 1 || endsSentence(tokens[k]));
    const extPunct =
      ext > 0 ? -1 : findExt((k) => STRONG_END.test(stripMarkup(tokens[k])) || WEAK_END.test(stripMarkup(tokens[k])));
    const bs = lastBreak(SENT_END, 0.3);
    let b;
    if (bs === j) b = j;
    else if (bs > 0 && ext > 0 && fits(bs, ext)) b = bs; // la phrase suivante tient entière : coupure propre
    else if (ext > 0) b = ext; // tolérance : on garde la fin de phrase
    else if (bs > 0) b = bs;
    else if (extPunct > 0) b = extPunct; // tolérance : on garde le mot avant la virgule
    else {
      b = lastBreak(STRONG_END, 0.4);
      if (b < 0) b = lastBreak(WEAK_END, 0.5);
      if (b < 0) {
        b = j;
        // Évite de finir un surtitre sur un article ou une préposition.
        let k = b;
        while (k - 1 > i + 1 && isStop(tokens[k - 1])) k--;
        if (k < b && segLen(tokens, i, k) >= 0.5 * cap) b = k;
      }
    }
    segs.push([i, b]);
    i = b;
  }
  return segs;
}

/**
 * Répartit le texte d'un surtitre sur des lignes équilibrées.
 * Les retours à la ligne existants sont ignorés.
 */
export function balanceLines(text, maxChars, maxLines = 2) {
  return releaseTags(balanceTokens(text, maxChars, maxLines));
}

function balanceTokens(text, maxChars, maxLines) {
  const tokens = tokenize(String(text).replace(/\n/g, ' '));
  if (!tokens.length) return '';
  const total = segLen(tokens, 0, tokens.length);
  if (total <= maxChars || tokens.length === 1) return tokens.join(' ');
  const n = tokens.length;
  let lines = greedyLineCount(tokens, 0, n, maxChars);
  let width = maxChars;
  // Texte allongé par la tolérance : on garde le nombre de lignes en acceptant des lignes un peu plus longues.
  if (lines > maxLines) {
    for (let w = maxChars + 1; w <= Math.floor(maxChars * SLACK); w++) {
      if (greedyLineCount(tokens, 0, n, w) <= maxLines) {
        lines = maxLines;
        width = w;
        break;
      }
    }
  }
  lines = Math.max(1, Math.min(lines, n));
  const target = total / lines;
  const lineCost = (a, b, isLast) => {
    const len = segLen(tokens, a, b);
    let c = (len - target) ** 2;
    if (len > width && b - a > 1) c += 1e6 + (len - width) * 1e3;
    if (!isLast) {
      const lastTok = stripMarkup(tokens[b - 1]);
      if (/[.!?…;:,][»”’")\]]*$/.test(lastTok)) c -= target * 4;
      if (isStop(tokens[b - 1])) c += target * 6;
    }
    return c;
  };
  // Programmation dynamique : best[l][e] = coût minimal pour couvrir tokens[0..e) en l lignes.
  const INF = Infinity;
  const best = Array.from({ length: lines + 1 }, () => new Array(n + 1).fill(INF));
  const prev = Array.from({ length: lines + 1 }, () => new Array(n + 1).fill(-1));
  best[0][0] = 0;
  for (let l = 1; l <= lines; l++) {
    for (let e = l; e <= n; e++) {
      for (let s = l - 1; s < e; s++) {
        if (best[l - 1][s] === INF) continue;
        const c = best[l - 1][s] + lineCost(s, e, l === lines);
        if (c < best[l][e]) {
          best[l][e] = c;
          prev[l][e] = s;
        }
      }
    }
  }
  if (best[lines][n] === INF) return tokens.join(' ');
  const out = [];
  let e = n;
  for (let l = lines; l >= 1; l--) {
    const s = prev[l][e];
    out.unshift(tokens.slice(s, e).join(' '));
    e = s;
  }
  return out.join('\n');
}

/** Referme les balises ouvertes en fin de surtitre et les rouvre au début du suivant (italique, gras, couleur). */
const repairTags = (texts) => balanceTags(texts);

const NAME_RE =
  /^([\p{Lu}][\p{Lu}\p{M}'’\- ]*[\p{Lu}\p{M}])\s*(\([^)]*\))?\s*(?:[.:,]\s*)?(?:[—–-]\s*)?(.*)$/u;

/** Détecte « NOM. — réplique », « NOM : réplique » ou une ligne contenant seulement un NOM. */
function detectCharacter(paragraph) {
  const plain = stripMarkup(paragraph).trim();
  const m = plain.match(NAME_RE);
  if (!m) return null;
  const name = m[1].trim();
  const letters = name.replace(/[^\p{L}]/gu, '');
  if (letters.length < 2 || name.length > 40) return null;
  const rest = m[3] || '';
  const hasDelimiter = /^[\p{Lu}\p{M}'’\- ]+\s*(\([^)]*\))?\s*([.:,]|[—–])/u.test(plain);
  if (rest && !hasDelimiter) return null; // « JE PARS » au début d'une phrase n'est pas un nom
  // Retrouve la réplique dans le texte balisé d'origine (en conservant l'italique éventuel).
  let restMarked = rest;
  if (rest) {
    const idx = paragraph.lastIndexOf(rest.slice(0, Math.min(rest.length, 12)));
    if (idx >= 0) restMarked = paragraph.slice(idx);
  }
  return { name: titleCase(name), aside: m[2] ? m[2].slice(1, -1).trim() : '', rest: restMarked.trim() };
}

function titleCase(s) {
  return s
    .toLowerCase()
    .replace(/(^|[\s\-'’])(\p{L})/gu, (_, sep, ch) => sep + ch.toUpperCase());
}

function isDirection(paragraph) {
  const plain = stripMarkup(paragraph).trim();
  if (/^\(.*\)$/s.test(plain) || /^\[.*\]$/s.test(plain)) return plain.slice(1, -1).trim();
  const t = paragraph.trim();
  if (/^<i>[\s\S]*<\/i>$/i.test(t) && !/<\/i>[\s\S]*<i>/i.test(t.slice(3, -4))) return plain;
  return null;
}

/**
 * Découpe un texte complet.
 * Renvoie { items, characters } où items est une liste de
 *   { type: 'title', text, character, note } ou { type: 'marker', kind, label }.
 */
export function splitText(text, options = {}) {
  const opt = {
    maxChars: 40,
    maxLines: 2,
    tolerance: 3,
    lineIsParagraph: true,
    detectCharacters: false,
    directionsAsMarkers: true,
    ...options,
  };
  opt.maxChars = Math.max(5, Number(opt.maxChars) || 40);
  opt.maxLines = Math.max(1, Number(opt.maxLines) || 2);
  opt.tolerance = Math.max(0, Number(opt.tolerance) || 0);

  const src = String(text ?? '').replace(/\r\n?/g, '\n');
  const paragraphs = opt.lineIsParagraph
    ? src.split('\n')
    : src.split(/\n\s*\n/).map((p) => p.replace(/\n/g, ' '));

  const items = [];
  const characters = [];
  let current = null; // personnage en cours (nom seul sur sa ligne)
  for (const raw of paragraphs) {
    let para = raw.replace(/[ \t]+/g, ' ').trim();
    if (!stripMarkup(para).trim()) continue;
    if (opt.directionsAsMarkers) {
      const dir = isDirection(para);
      if (dir !== null) {
        items.push({ type: 'marker', kind: 'direction', label: dir });
        continue;
      }
    }
    let character = current;
    let note = '';
    if (opt.detectCharacters) {
      const d = detectCharacter(para);
      if (d) {
        if (!characters.includes(d.name)) characters.push(d.name);
        if (!d.rest) {
          current = d.name;
          if (d.aside) items.push({ type: 'marker', kind: 'direction', label: d.aside });
          continue;
        }
        character = d.name;
        current = null;
        note = d.aside;
        para = d.rest;
      }
    }
    const tokens = tokenize(para);
    if (!tokens.length) continue;
    const segs = segmentTokens(tokens, opt);
    const texts = repairTags(segs.map(([a, b]) => tokens.slice(a, b).join(' ')));
    texts.forEach((t, idx) => {
      items.push({
        type: 'title',
        text: balanceLines(t, opt.maxChars, opt.maxLines),
        character,
        note: idx === 0 ? note : '',
      });
    });
  }
  return { items, characters };
}
