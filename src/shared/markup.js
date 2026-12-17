// Mise en forme dans le texte des surtitres : <i>italique</i>, <b>gras</b> et
// <c=couleur>mots en couleur</c>, où la couleur est un nom de la palette du spectacle
// (« Jaune », « jaune chanson »…) ou un code (#ffd166).
// Un retour à la ligne dans le texte = un retour à la ligne à l'écran.

/** Balises reconnues. Le nom de couleur ne contient ni « < », ni « > », ni retour à la ligne. */
const TAG_RE = /<(\/?)(i|b)>|<c=([^<>\n]{1,40})>|<\/c>/gi;
const COLOR_TAG_RE = /<c=[^<>\n]{1,40}>|<\/c>/gi;
const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Une valeur de couleur est-elle un code hexadécimal (#rgb ou #rrggbb) ? */
export const isHexColor = (v) => HEX_RE.test(String(v || '').trim());

/** Code #rrggbb en minuscules. */
export function normalizeHex(v) {
  let h = String(v || '').trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(h)) h = '#' + [...h.slice(1)].map((c) => c + c).join('');
  return /^#[0-9a-f]{6}$/.test(h) ? h : null;
}

/** Nettoie un nom de couleur de la palette (pas de < > = ni de retour à la ligne, 40 caractères au plus). */
export function cleanColorName(name) {
  return String(name ?? '')
    .replace(/[<>=\n\r\t\u0007]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

/**
 * Résout une valeur de couleur : code hexadécimal, ou nom de la palette (sans tenir compte des majuscules).
 * palette : liste [{ name, color }] ou table { nom en minuscules: couleur }. Renvoie #rrggbb ou null.
 */
export function resolveColor(value, palette) {
  if (!value) return null;
  const v = String(value).trim();
  const hex = normalizeHex(v);
  if (hex) return hex;
  const key = v.toLowerCase();
  if (Array.isArray(palette)) {
    const hit = palette.find((p) => p && String(p.name || '').trim().toLowerCase() === key);
    return hit ? normalizeHex(hit.color) : null;
  }
  if (palette && typeof palette === 'object' && palette[key]) return normalizeHex(palette[key]);
  return null;
}

/** Table { nom en minuscules: #rrggbb } d'une palette, pour le rendu. */
export function paletteMap(palette) {
  const out = {};
  for (const p of palette || []) {
    const hex = normalizeHex(p && p.color);
    if (p && p.name && hex) out[String(p.name).trim().toLowerCase()] = hex;
  }
  return out;
}

/**
 * Découpe un texte en lignes, chaque ligne étant une liste de segments
 * { text, i, b, c } (c : valeur de couleur telle qu'écrite, ou null). Les balises mal fermées sont tolérées.
 */
export function parseMarkup(text) {
  const lines = [[]];
  let italic = false;
  let bold = false;
  const colors = [];
  const src = String(text ?? '').replace(/\r\n?/g, '\n');
  let last = 0;
  const push = (chunk) => {
    const parts = chunk.split('\n');
    parts.forEach((part, idx) => {
      if (idx > 0) lines.push([]);
      if (part) lines[lines.length - 1].push({ text: part, i: italic, b: bold, c: colors.length ? colors[colors.length - 1] : null });
    });
  };
  for (const m of src.matchAll(TAG_RE)) {
    push(src.slice(last, m.index));
    if (m[2]) {
      const on = m[1] !== '/';
      if (m[2].toLowerCase() === 'i') italic = on;
      else bold = on;
    } else if (m[3] !== undefined) colors.push(m[3].replace(/\u0007/g, ' ').trim());
    else colors.pop();
    last = m.index + m[0].length;
  }
  push(src.slice(last));
  return lines;
}

/** Le texte contient-il des balises (italique, gras, couleur) ? */
export function hasMarkup(text) {
  return /<\/?(i|b)>|<c=[^<>\n]{1,40}>|<\/c>/i.test(String(text ?? ''));
}

/**
 * Position du curseur dans le texte balisé pour une position v dans le texte affiché (sans balises).
 * Le curseur prend le style du caractère qui le précède, comme dans un traitement de texte :
 * cliquer juste après un mot en couleur et taper continue en couleur. En début de ligne, celui du suivant.
 */
export function rawIndexForVisible(text, v) {
  const src = String(text ?? '').replace(/\r\n?/g, '\n');
  const rawOf = [];
  let k = 0;
  for (const m of src.matchAll(TAG_RE)) {
    for (; k < m.index; k++) rawOf.push(k);
    k = m.index + m[0].length;
  }
  for (; k < src.length; k++) rawOf.push(k);
  if (!rawOf.length) return src.length;
  if (!(v > 0)) return rawOf[0];
  if (v >= rawOf.length) return rawOf[rawOf.length - 1] + 1;
  if (src[rawOf[v - 1]] === '\n') return rawOf[v]; // début de ligne : style du caractère suivant
  return rawOf[v - 1] + 1;
}

/** Texte sans balises. */
export function stripMarkup(text) {
  return String(text ?? '').replace(TAG_RE, '');
}

/** Texte sans les balises de couleur (l'italique et le gras restent : le SRT les comprend). */
export function stripColorTags(text) {
  return String(text ?? '').replace(COLOR_TAG_RE, '');
}

/** Le texte contient-il des mots en couleur ? */
export function hasColorTags(text) {
  return /<c=[^<>\n]{1,40}>/i.test(String(text ?? ''));
}

/** Longueur (en caractères visibles) de chaque ligne. */
export function lineLengths(text) {
  const plain = stripMarkup(text).replace(/\r\n?/g, '\n');
  if (!plain.trim()) return [];
  return plain.split('\n').map((l) => [...l].length);
}

export function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Convertit le texte balisé en HTML sûr.
 * colors : 'apply' (texte en couleur), 'mark' (souligné pointillé de la couleur : PDF sur papier blanc) ou 'none'.
 */
export function markupToHtml(text, { palette = [], colors = 'none' } = {}) {
  return parseMarkup(text)
    .map((line) =>
      line
        .map((s) => {
          let h = escapeHtml(s.text);
          if (s.b) h = `<b>${h}</b>`;
          if (s.i) h = `<i>${h}</i>`;
          const hex = s.c && colors !== 'none' ? resolveColor(s.c, palette) : null;
          if (hex && colors === 'apply') h = `<span style="color:${hex}">${h}</span>`;
          else if (hex && colors === 'mark') h = `<span class="colored" style="text-decoration-color:${hex}">${h}</span>`;
          return h;
        })
        .join(''),
    )
    .join('<br>');
}

/** Entoure la sélection [start, end) d'une balise ; si elle est déjà entourée, retire la balise. */
export function toggleTag(text, start, end, tag) {
  const open = `<${tag}>`;
  const close = `</${tag}>`;
  const before = text.slice(0, start);
  const sel = text.slice(start, end);
  const after = text.slice(end);
  if (before.endsWith(open) && after.startsWith(close)) {
    return {
      text: before.slice(0, -open.length) + sel + after.slice(close.length),
      start: start - open.length,
      end: end - open.length,
    };
  }
  if (sel.startsWith(open) && sel.endsWith(close) && sel.length >= open.length + close.length) {
    const inner = sel.slice(open.length, sel.length - close.length);
    return { text: before + inner + after, start, end: start + inner.length };
  }
  return { text: before + open + sel + close + after, start: start + open.length, end: end + open.length };
}

// --- Texte enrichi caractère par caractère --------------------------------------
// Sert à colorer une sélection quelle que soit la mise en forme déjà présente
// (sélection à cheval sur une couleur, couleurs imbriquées…), puis à réécrire des balises propres.

/** Caractères visibles avec leur style, et correspondance position brute → position visible. */
function toRich(text) {
  const src = String(text ?? '').replace(/\r\n?/g, '\n');
  const chars = [];
  const visAt = new Array(src.length + 1);
  let italic = false;
  let bold = false;
  const colors = [];
  let k = 0;
  const take = (to) => {
    for (; k < to; k++) {
      visAt[k] = chars.length;
      chars.push({ ch: src[k], i: italic, b: bold, c: colors.length ? colors[colors.length - 1] : null });
    }
  };
  for (const m of src.matchAll(TAG_RE)) {
    take(m.index);
    for (let j = m.index; j < m.index + m[0].length; j++) visAt[j] = chars.length;
    k = m.index + m[0].length;
    if (m[2]) {
      const on = m[1] !== '/';
      if (m[2].toLowerCase() === 'i') italic = on;
      else bold = on;
    } else if (m[3] !== undefined) colors.push(m[3].replace(/\u0007/g, ' ').trim());
    else colors.pop();
  }
  take(src.length);
  visAt[src.length] = chars.length;
  return { chars, visAt };
}

/** Réécrit des caractères stylés en texte balisé : couleur à l'extérieur, puis gras, puis italique, ligne par ligne. */
function fromRich(chars) {
  const lines = [[]];
  for (const c of chars) {
    if (c.ch === '\n') lines.push([]);
    else lines[lines.length - 1].push(c);
  }
  const group = (list, key) => {
    const out = [];
    for (const c of list) {
      const last = out[out.length - 1];
      if (last && last.key === c[key]) last.items.push(c);
      else out.push({ key: c[key], items: [c] });
    }
    return out;
  };
  return lines
    .map((line) =>
      group(line, 'c')
        .map((gc) => {
          const inner = group(gc.items, 'b')
            .map((gb) => {
              const inner2 = group(gb.items, 'i')
                .map((gi) => {
                  const t = gi.items.map((x) => x.ch).join('');
                  return gi.key ? `<i>${t}</i>` : t;
                })
                .join('');
              return gb.key ? `<b>${inner2}</b>` : inner2;
            })
            .join('');
          return gc.key ? `<c=${gc.key}>${inner}</c>` : inner;
        })
        .join(''),
    )
    .join('\n');
}

/** Position brute du n-ième caractère visible (ou de la fin). */
function rawIndexOfVisible(text, v) {
  const { visAt } = toRich(text);
  // Première position brute dont l'index visible vaut v et qui n'est pas dans une balise.
  const src = String(text ?? '').replace(/\r\n?/g, '\n');
  const inTag = new Array(src.length).fill(false);
  for (const m of src.matchAll(TAG_RE)) for (let j = m.index; j < m.index + m[0].length; j++) inTag[j] = true;
  for (let k = 0; k < src.length; k++) if (!inTag[k] && visAt[k] === v) return k;
  return src.length;
}

/**
 * Met en couleur les caractères visibles de la sélection brute [start, end) du texte (color null = retire la couleur).
 * Renvoie { text, start, end } : le nouveau texte et la sélection qui couvre les mêmes mots.
 */
export function applyColor(text, start, end, color) {
  const src = String(text ?? '').replace(/\r\n?/g, '\n');
  const { chars, visAt } = toRich(src);
  const a = visAt[Math.max(0, Math.min(src.length, start))];
  const b = visAt[Math.max(0, Math.min(src.length, end))];
  if (b <= a) return { text: src, start, end };
  const value = color ? String(color).trim() : null;
  for (let v = a; v < b; v++) if (chars[v].ch !== '\n') chars[v] = { ...chars[v], c: value };
  const out = fromRich(chars);
  const s = rawIndexOfVisible(out, a);
  const e = rawIndexOfVisible(out, b - 1) + 1;
  return { text: out, start: s, end: e };
}

/**
 * Couleur commune des mots de la sélection brute [start, end) : le nom ou le code s'ils ont tous la même,
 * null s'ils n'en ont aucune, undefined si elle est mélangée ou si la sélection est vide (espaces ignorés).
 */
export function colorAt(text, start, end) {
  const src = String(text ?? '').replace(/\r\n?/g, '\n');
  const { chars, visAt } = toRich(src);
  const a = visAt[Math.max(0, Math.min(src.length, start))];
  const b = visAt[Math.max(0, Math.min(src.length, end))];
  let found;
  for (let v = a; v < b; v++) {
    if (/\s/.test(chars[v].ch)) continue;
    const c = chars[v].c || null;
    if (found === undefined) found = c;
    else if (String(found || '').toLowerCase() !== String(c || '').toLowerCase()) return undefined;
  }
  return found;
}

/** État des balises ouvertes à la fin d'un texte (en partant d'un état donné). */
function tagStateAfter(text, init = { i: false, b: false, c: [] }) {
  const st = { i: init.i, b: init.b, c: [...init.c] };
  for (const m of String(text ?? '').matchAll(TAG_RE)) {
    if (m[2]) {
      if (m[2].toLowerCase() === 'i') st.i = m[1] !== '/';
      else st.b = m[1] !== '/';
    } else if (m[3] !== undefined) st.c.push(m[3]);
    else st.c.pop();
  }
  return st;
}
const openTags = (st) => st.c.map((c) => `<c=${c}>`).join('') + (st.b ? '<b>' : '') + (st.i ? '<i>' : '');
const closeTags = (st) => (st.i ? '</i>' : '') + (st.b ? '</b>' : '') + st.c.map(() => '</c>').join('');

/**
 * Textes successifs issus d'un même texte coupé en morceaux (découpage, scission) :
 * referme les balises ouvertes à la fin de chaque morceau et les rouvre au début du suivant.
 */
export function balanceTags(texts) {
  let st = { i: false, b: false, c: [] };
  return texts.map((t) => {
    const prefix = openTags(st);
    st = tagStateAfter(t, st);
    return (prefix + t + closeTags(st)).replace(/<i><\/i>|<b><\/b>|<c=[^<>\n]{1,40}><\/c>/gi, '');
  });
}

/** La position brute pos tombe-t-elle à l'intérieur d'une balise ? Renvoie alors le début de la balise, sinon pos. */
export function outsideTag(text, pos) {
  for (const m of String(text ?? '').matchAll(TAG_RE)) {
    if (pos > m.index && pos < m.index + m[0].length) return m.index;
    if (m.index >= pos) break;
  }
  return pos;
}

/** Coupe un texte balisé en deux à la position brute pos, sans casser de balise. */
export function splitMarkupAt(text, pos) {
  const t = String(text ?? '');
  const p = outsideTag(t, Math.max(0, Math.min(t.length, pos)));
  const [a, b] = balanceTags([t.slice(0, p), t.slice(p)]);
  return [a, b];
}

/** Renomme une couleur de la palette dans un texte (<c=ancien> → <c=nouveau>). */
export function renameColorTag(text, oldName, newName) {
  const key = String(oldName).trim().toLowerCase();
  return String(text ?? '').replace(/<c=([^<>\n]{1,40})>/gi, (m, v) => (v.trim().toLowerCase() === key ? `<c=${newName}>` : m));
}

/** Couleurs de mots utilisées dans un texte (valeurs telles qu'écrites). */
export function colorTagValues(text) {
  return [...String(text ?? '').matchAll(/<c=([^<>\n]{1,40})>/gi)].map((m) => m[1].trim());
}

/**
 * Convertit des segments de texte enrichi (Excel, Word) en texte balisé.
 * runs : [{ text, italic, bold, color }]
 */
export function runsToMarkup(runs) {
  const chars = [];
  for (const r of runs) {
    if (!r || !r.text) continue;
    for (const ch of String(r.text).replace(/\r\n?/g, '\n')) chars.push({ ch, i: !!r.italic, b: !!r.bold, c: r.color || null });
  }
  return fromRich(chars);
}
