// Opérations d'édition sur les surtitres. Toutes passent par commit() pour être annulables.

import { state, commit, update, setState, toast, openModal } from './store.js';
import { makeTitle, makeMarker, uid, numberTitles } from '../../shared/model.js';
import { balanceLines, splitText } from '../../shared/split.js';
import { toggleTag, stripMarkup, applyColor, splitMarkupAt, outsideTag, balanceTags } from '../../shared/markup.js';

const cues = () => state.project.cues;
const indexOf = (id) => cues().findIndex((c) => c.id === id);

export function selectedIds() {
  if (state.selection.size) return cues().filter((c) => state.selection.has(c.id)).map((c) => c.id);
  return state.focus ? [state.focus] : [];
}

export function select(id, { extend = false, toggle = false } = {}) {
  const list = cues();
  if (extend && state.anchor) {
    const a = indexOf(state.anchor);
    const b = indexOf(id);
    if (a >= 0 && b >= 0) {
      const [s, e] = a < b ? [a, b] : [b, a];
      setState({ selection: new Set(list.slice(s, e + 1).map((c) => c.id)), focus: id });
      return;
    }
  }
  if (toggle) {
    const sel = new Set(state.selection);
    if (sel.has(id)) sel.delete(id);
    else sel.add(id);
    setState({ selection: sel, anchor: id, focus: id });
    return;
  }
  setState({ selection: new Set([id]), anchor: id, focus: id });
}

export function focusCell(id, lang, caret = 'end', sel = null) {
  setState({ focusRequest: { id, lang, caret, sel }, focus: id, focusLang: lang, selection: new Set([id]), anchor: id });
}

function replaceCue(id, fn, coalesce) {
  const list = cues();
  const i = indexOf(id);
  if (i < 0) return;
  const next = fn(list[i]);
  if (next === list[i]) return;
  const copy = list.slice();
  copy[i] = next;
  commit({ ...state.project, cues: copy }, { coalesce });
}

export function setText(id, lang, text) {
  replaceCue(id, (c) => (c.texts[lang] === text ? c : { ...c, texts: { ...c.texts, [lang]: text } }), `text:${id}:${lang}`);
}

export function setNote(id, note) {
  replaceCue(id, (c) => ({ ...c, note }), `note:${id}`);
}

export function setCueFields(ids, patch) {
  const set = new Set(ids);
  update((p) => ({ ...p, cues: p.cues.map((c) => (set.has(c.id) && c.type === 'title' ? { ...c, ...patch } : c)) }));
}

export function setMarker(id, patch, coalesce) {
  replaceCue(id, (c) => ({ ...c, ...patch }), coalesce);
}

export function insertTitle(afterId = state.focus, texts = {}) {
  const list = cues();
  const i = afterId ? indexOf(afterId) : list.length - 1;
  const cue = makeTitle(texts);
  const copy = list.slice();
  copy.splice(i + 1, 0, cue);
  commit({ ...state.project, cues: copy });
  focusCell(cue.id, state.focusLang || state.project.referenceLanguage, 'start');
  return cue;
}

export function insertMarker(afterId = state.focus, kind = 'scene') {
  const list = cues();
  const i = afterId ? indexOf(afterId) : list.length - 1;
  const m = makeMarker(kind, '');
  const copy = list.slice();
  copy.splice(i + 1, 0, m);
  commit({ ...state.project, cues: copy });
  setState({ focusRequest: { id: m.id, lang: 'label', caret: 'start' }, focus: m.id, selection: new Set([m.id]), anchor: m.id });
}

export function deleteCues(ids = selectedIds()) {
  if (!ids.length) return;
  const set = new Set(ids);
  const list = cues();
  const firstIdx = list.findIndex((c) => set.has(c.id));
  let rest = list.filter((c) => !set.has(c.id));
  if (!rest.length) rest = [makeTitle({})];
  commit({ ...state.project, cues: rest });
  const neighbour = rest[Math.min(firstIdx, rest.length - 1)];
  setState({ selection: new Set([neighbour.id]), anchor: neighbour.id, focus: neighbour.id });
  toast(`${ids.length} ligne${ids.length > 1 ? 's' : ''} supprimée${ids.length > 1 ? 's' : ''} (Annuler pour revenir en arrière)`);
}

export function duplicateCues(ids = selectedIds()) {
  if (!ids.length) return;
  const set = new Set(ids);
  const out = [];
  let lastNew = null;
  const list = cues();
  const lastIdx = Math.max(...ids.map(indexOf));
  list.forEach((c, i) => {
    out.push(c);
    if (i === lastIdx) {
      for (const d of list.filter((x) => set.has(x.id))) {
        lastNew = { ...d, id: uid(d.type === 'marker' ? 'm' : 't'), texts: d.texts ? { ...d.texts } : undefined };
        if (!d.texts) delete lastNew.texts;
        // Les messages OSC ne sont pas dupliqués : un effet lumière ou son ne doit pas partir deux fois.
        delete lastNew.osc;
        out.push(lastNew);
      }
    }
  });
  commit({ ...state.project, cues: out });
  if (lastNew) setState({ selection: new Set([lastNew.id]), anchor: lastNew.id, focus: lastNew.id });
}

export function moveCues(dir, ids = selectedIds()) {
  if (!ids.length) return;
  const set = new Set(ids);
  const list = cues().slice();
  if (dir < 0) {
    for (let i = 1; i < list.length; i++) {
      if (set.has(list[i].id) && !set.has(list[i - 1].id)) [list[i - 1], list[i]] = [list[i], list[i - 1]];
    }
  } else {
    for (let i = list.length - 2; i >= 0; i--) {
      if (set.has(list[i].id) && !set.has(list[i + 1].id)) [list[i + 1], list[i]] = [list[i], list[i + 1]];
    }
  }
  commit({ ...state.project, cues: list });
  if (state.focus) setState({ focusRequest: { id: state.focus, lang: state.focusLang, caret: 'keep' } });
}

/** Coupe un texte vers la position la plus proche d'une fraction donnée, sur un espace (ou une ponctuation). */
function splitProportional(text, frac) {
  const t = text || '';
  if (!t.trim()) return ['', ''];
  const target = Math.round(t.length * frac);
  let best = -1;
  let bestScore = Infinity;
  for (let i = 1; i < t.length; i++) {
    if (t[i] !== ' ' && t[i] !== '\n') continue;
    if (outsideTag(t, i) !== i) continue; // jamais dans une balise (<c=jaune chanson>)
    let score = Math.abs(i - target);
    if (/[.!?…;:,]/.test(t[i - 1])) score -= 6;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  if (best < 0) return frac < 0.5 ? ['', t] : [t, ''];
  const [a, b] = balanceTags([t.slice(0, best), t.slice(best + 1)]);
  return [a.trim(), b.trim()];
}

/** Scinde le surtitre au curseur. Les autres langues sont coupées au même endroit, en proportion. */
export function splitAtCaret() {
  const el = document.activeElement;
  if (!el || el.tagName !== 'TEXTAREA' || !el.dataset.id) {
    toast('Placez le curseur dans le texte à l’endroit où couper.', 'warn');
    return;
  }
  const id = el.dataset.id;
  const lang = el.dataset.lang;
  const cue = cues().find((c) => c.id === id);
  if (!cue) return;
  const text = cue.texts[lang] || '';
  const pos = el.selectionStart;
  // Les balises ouvertes (italique, couleur) sont refermées dans le premier et rouvertes dans le second.
  const [ra, rb] = splitMarkupAt(text, pos);
  const a = ra.trim();
  const b = rb.trim();
  const frac = text.length ? pos / text.length : 0.5;
  const first = { ...cue, texts: { ...cue.texts, [lang]: a } };
  // La seconde moitié garde la mise en forme (couleurs, tailles), pas les messages OSC : ils partent avec la première.
  const second = { ...makeTitle({ [lang]: b }), character: cue.character, layout: cue.layout, bg: cue.bg, colors: { ...(cue.colors || {}) }, cut: !!cue.cut };
  if (cue.sizes) second.sizes = { ...cue.sizes };
  for (const l of state.project.languages) {
    if (l.id === lang) continue;
    const [x, y] = splitProportional(cue.texts[l.id] || '', frac);
    first.texts[l.id] = x;
    second.texts[l.id] = y;
  }
  const list = cues().slice();
  const i = list.indexOf(cue);
  list.splice(i, 1, first, second);
  commit({ ...state.project, cues: list });
  focusCell(second.id, lang, 'start');
  if (state.project.languages.length > 1) toast('Surtitre scindé. Vérifiez la coupure dans les autres langues.', 'info', 3500);
}

export function mergeWithNext(id = state.focus) {
  const list = cues();
  const i = indexOf(id);
  if (i < 0 || list[i].type !== 'title') return;
  let j = i + 1;
  while (j < list.length && list[j].type !== 'title') j++;
  if (j >= list.length) {
    toast('Pas de surtitre suivant à fusionner.', 'warn');
    return;
  }
  if (j !== i + 1) {
    toast('Un repère sépare ces deux surtitres : déplacez-le ou supprimez-le d’abord.', 'warn');
    return;
  }
  const a = list[i];
  const b = list[j];
  const texts = {};
  for (const l of state.project.languages) {
    const x = (a.texts[l.id] || '').trim();
    const y = (b.texts[l.id] || '').trim();
    texts[l.id] = x && y ? `${x}\n${y}` : x || y;
  }
  const merged = { ...a, texts, note: [a.note, b.note].filter(Boolean).join(' / ') };
  // Les messages OSC du second surtitre ne sont pas perdus : ils partent maintenant avec le surtitre fusionné.
  if (b.osc && b.osc.length) merged.osc = [...(a.osc || []), ...b.osc];
  const copy = list.slice();
  copy.splice(i, 2, merged);
  commit({ ...state.project, cues: copy });
  if (b.osc && b.osc.length) toast('Les messages OSC du surtitre suivant partent maintenant avec le surtitre fusionné.', 'info', 4000);
  focusCell(merged.id, state.focusLang || state.project.referenceLanguage, 'end');
}

export function toggleStyleTag(tag) {
  const cell = currentCell();
  if (cell) toggleStyleAt(cell, tag);
}

/** Cellule de texte active : { id, lang, start, end } (null si le curseur n'est pas dans un texte de surtitre). */
export function currentCell() {
  const el = document.activeElement;
  if (!el || el.tagName !== 'TEXTAREA' || !el.dataset.id || !el.dataset.lang || el.dataset.lang === 'label') return null;
  const cue = cues().find((c) => c.id === el.dataset.id);
  if (!cue || cue.type !== 'title') return null;
  return { id: cue.id, lang: el.dataset.lang, start: el.selectionStart, end: el.selectionEnd };
}

/** Modifie un texte en une étape d'annulation séparée (pas regroupée avec la frappe). */
function setTextStep(id, lang, text) {
  replaceCue(id, (c) => (c.texts[lang] === text ? c : { ...c, texts: { ...c.texts, [lang]: text } }));
}

export function toggleStyleAt(cell, tag) {
  const cue = cues().find((c) => c.id === cell.id);
  if (!cue) return;
  const r = toggleTag(cue.texts[cell.lang] || '', cell.start, cell.end, tag);
  setTextStep(cell.id, cell.lang, r.text);
  setState({ focusRequest: { id: cell.id, lang: cell.lang, sel: [r.start, r.end] } });
}

/** Couleur des mots sélectionnés dans une cellule (color : nom de la palette, code, ou null pour la retirer). */
export function colorWords(cell, color) {
  if (!cell || cell.end <= cell.start) {
    toast('Sélectionnez d’abord des mots dans le texte d’un surtitre.', 'warn');
    return;
  }
  const cue = cues().find((c) => c.id === cell.id);
  if (!cue) return;
  const r = applyColor(cue.texts[cell.lang] || '', cell.start, cell.end, color);
  setTextStep(cell.id, cell.lang, r.text);
  setState({ focusRequest: { id: cell.id, lang: cell.lang, sel: [r.start, r.end] } });
}

/** Couleur de cellule d'une langue pour plusieurs surtitres (null = couleur de la langue). */
export function setCellColor(ids, lang, color) {
  const set = new Set(ids);
  update((p) => ({
    ...p,
    cues: p.cues.map((c) => {
      if (!set.has(c.id) || c.type !== 'title') return c;
      const colors = { ...(c.colors || {}) };
      if (color) colors[lang] = color;
      else delete colors[lang];
      return { ...c, colors };
    }),
  }));
}

/** Taille d'une cellule pour plusieurs surtitres, en % de la taille de la langue (100 ou null = taille de la langue). */
export function setCellSize(ids, lang, pct) {
  const set = new Set(ids);
  const n = Math.round(Number(pct));
  update((p) => ({
    ...p,
    cues: p.cues.map((c) => {
      if (!set.has(c.id) || c.type !== 'title') return c;
      const sizes = { ...(c.sizes || {}) };
      if (n >= 40 && n <= 300 && n !== 100) sizes[lang] = n;
      else delete sizes[lang];
      const out = { ...c, sizes };
      if (!Object.keys(sizes).length) delete out.sizes;
      return out;
    }),
  }));
}

/** Messages OSC attachés à un surtitre (remplace la liste). */
export function setCueOsc(id, list, key) {
  update(
    (p) => ({
      ...p,
      cues: p.cues.map((c) => {
        if (c.id !== id || c.type !== 'title') return c;
        const out = { ...c, osc: list };
        if (!list.length) delete out.osc;
        return out;
      }),
    }),
    key ? { coalesce: key } : undefined,
  );
}

/** « À revoir » : bascule pour la sélection (tous marqués → on retire, sinon on marque). */
export function toggleReview(ids = selectedIds()) {
  const list = cues().filter((c) => ids.includes(c.id) && c.type === 'title');
  if (!list.length) return;
  const on = !list.every((c) => c.review);
  const review = on ? { at: new Date().toISOString(), source: 'édition' } : null;
  setCueFields(
    list.map((c) => c.id),
    { review },
  );
}

/** Marque « à revoir » depuis la régie (touche R, OSC, menu) : on marque, on ne retire jamais. */
export function markReview(cueId, at) {
  const cue = cues().find((c) => c.id === cueId);
  if (!cue || cue.type !== 'title') return null;
  if (!cue.review) setCueFields([cueId], { review: { at: at || new Date().toISOString(), source: 'spectacle' } });
  return numberTitles(cues()).get(cueId);
}

/** Désactivé : bascule pour la sélection. Le surtitre garde son numéro, le GO passe par-dessus. */
export function toggleCut(ids = selectedIds()) {
  const list = cues().filter((c) => ids.includes(c.id) && c.type === 'title');
  if (!list.length) return;
  const on = !list.every((c) => c.cut);
  setCueFields(
    list.map((c) => c.id),
    { cut: on },
  );
  toast(
    on
      ? `${list.length > 1 ? `${list.length} surtitres désactivés` : 'Surtitre désactivé'} : le GO passe par-dessus, les numéros ne changent pas.`
      : `${list.length > 1 ? `${list.length} surtitres réactivés` : 'Surtitre réactivé'}.`,
    'ok',
  );
}

/** Surtitre suivant marqué « à revoir » (après la ligne active, en boucle). */
export function nextReview() {
  const list = cues();
  const start = Math.max(0, list.findIndex((c) => c.id === state.focus));
  for (let k = 1; k <= list.length; k++) {
    const c = list[(start + k) % list.length];
    if (c.type === 'title' && c.review) {
      focusCell(c.id, state.focusLang || state.project.referenceLanguage, 'end');
      return;
    }
  }
  toast('Aucun surtitre à revoir.', 'ok');
}

/** Actions du clic droit (envoyées par le processus principal). */
export function contextAction(action, arg, cell) {
  if (!cell) return;
  const ids = state.selection.has(cell.id) && state.selection.size > 1 ? selectedIds() : [cell.id];
  switch (action) {
    case 'italic':
      return toggleStyleAt(cell, 'i');
    case 'bold':
      return toggleStyleAt(cell, 'b');
    case 'color-words':
      return colorWords(cell, arg);
    case 'color-words-custom':
      return openModal('color', { kind: 'words', cell });
    case 'color-cell':
      return setCellColor(ids, cell.lang, arg);
    case 'color-cell-custom':
      return openModal('color', { kind: 'cell', cell, ids });
    case 'review':
      return toggleReview(ids);
    case 'cut':
      return toggleCut(ids);
    case 'size-cell':
      return setCellSize(ids, cell.lang, arg);
    default:
  }
}

export function rebalance(ids = selectedIds()) {
  const set = new Set(ids);
  const { maxChars, maxLines } = state.project.split;
  update((p) => ({
    ...p,
    cues: p.cues.map((c) => {
      if (!set.has(c.id) || c.type !== 'title') return c;
      const texts = {};
      for (const [k, v] of Object.entries(c.texts)) texts[k] = v.trim() ? balanceLines(v, maxChars, maxLines) : v;
      return { ...c, texts };
    }),
  }));
}

/** Redécoupe le texte des surtitres sélectionnés (une seule langue renseignée). */
export function resplit(ids, opts) {
  const set = new Set(ids);
  const list = cues();
  const sel = list.filter((c) => set.has(c.id) && c.type === 'title');
  if (!sel.length) return { error: 'Sélectionnez au moins un surtitre.' };
  const langsUsed = state.project.languages.filter((l) => sel.some((c) => (c.texts[l.id] || '').trim()));
  if (langsUsed.length > 1)
    return { error: 'Le redécoupage ne fonctionne que sur une seule langue : les surtitres sélectionnés contiennent plusieurs langues.' };
  const lang = langsUsed[0] ? langsUsed[0].id : state.project.referenceLanguage;
  const joined = sel.map((c) => (c.texts[lang] || '').replace(/\n/g, ' ')).join(' ');
  const res = splitText(joined, { ...state.project.split, ...opts, lineIsParagraph: false, detectCharacters: false, directionsAsMarkers: false });
  const first = sel[0];
  const created = res.items
    .filter((x) => x.type === 'title')
    .map((x, k) => ({ ...makeTitle({ [lang]: x.text }), character: first.character, layout: first.layout, bg: first.bg, note: k === 0 ? first.note : '' }));
  return { lang, created, apply: () => {
    const firstIdx = list.indexOf(first);
    const out = [];
    list.forEach((c, i) => {
      if (i === firstIdx) out.push(...created);
      if (!set.has(c.id) || c.type !== 'title') out.push(c);
    });
    commit({ ...state.project, cues: out });
    setState({ selection: new Set(created.map((c) => c.id)), focus: created[0] && created[0].id });
  } };
}

/** Recherche dans tous les textes. Renvoie la liste des occurrences. */
export function findMatches(query, { regex = false, caseSensitive = false, lang = '' } = {}) {
  if (!query) return [];
  let re;
  try {
    re = new RegExp(regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), caseSensitive ? 'g' : 'gi');
  } catch {
    return [];
  }
  const out = [];
  const langs = lang ? [lang] : state.project.languages.map((l) => l.id);
  for (const c of cues()) {
    if (c.type !== 'title') continue;
    for (const l of langs) {
      const t = c.texts[l] || '';
      if (!t) continue;
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(t))) {
        if (m[0].length === 0) {
          re.lastIndex++;
          continue;
        }
        out.push({ id: c.id, lang: l, start: m.index, end: m.index + m[0].length });
        if (out.length > 20000) return out;
      }
    }
  }
  return out;
}

export function replaceAll(query, replacement, opts) {
  let re;
  try {
    re = new RegExp(opts.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), opts.caseSensitive ? 'g' : 'gi');
  } catch {
    return 0;
  }
  let count = 0;
  const langs = opts.lang ? [opts.lang] : state.project.languages.map((l) => l.id);
  const repl = opts.regex ? replacement : replacement.replace(/\$/g, '$$$$');
  update((p) => ({
    ...p,
    cues: p.cues.map((c) => {
      if (c.type !== 'title') return c;
      let changed = false;
      const texts = { ...c.texts };
      for (const l of langs) {
        const t = texts[l];
        if (!t) continue;
        const n = t.replace(re, (...args) => {
          count++;
          return args[0].replace(new RegExp(re.source, re.flags.replace('g', '')), repl);
        });
        if (n !== t) {
          texts[l] = n;
          changed = true;
        }
      }
      return changed ? { ...c, texts } : c;
    }),
  }));
  return count;
}

export function replaceOne(match, replacement, opts) {
  const cue = cues().find((c) => c.id === match.id);
  if (!cue) return;
  const t = cue.texts[match.lang] || '';
  const found = t.slice(match.start, match.end);
  let rep = replacement;
  if (opts.regex) {
    try {
      rep = found.replace(new RegExp(opts.regex ? opts.query : '', opts.caseSensitive ? '' : 'i'), replacement);
    } catch {}
  }
  setText(match.id, match.lang, t.slice(0, match.start) + rep + t.slice(match.end));
}

export const plain = stripMarkup;
