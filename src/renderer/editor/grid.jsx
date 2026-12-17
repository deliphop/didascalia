// Grille d'édition : une ligne par surtitre, une colonne par langue.
// Seules les lignes visibles sont dessinées, ce qui garde la grille fluide à 15 000 lignes.

import { memo } from 'preact/compat';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { state, setState, showCmd, update } from './store.js';
import { setText, select, setCueFields, setMarker, focusCell, setNote } from './actions.js';
import { analyzeCue } from './analysis.js';
import { Popover, ColorList, NumberInput, Swatch } from './ui.jsx';
import { MARKER_KINDS, numberTitles, transitionLabel, autoNextLabel } from '../../shared/model.js';
import { resolveColor, hasMarkup, rawIndexForVisible } from '../../shared/markup.js';
import { cellHtml, baseColor, readableOnUi } from './cellview.js';
import { longestLines, loadMeasureFonts } from './measure.js';

/**
 * Contexte du clic droit, lu par le processus principal juste avant d'ouvrir le menu :
 * la cellule de texte où se trouve le curseur, sa sélection, et l'état du surtitre.
 */
window.__didascaliaContext = () => {
  const el = document.activeElement;
  if (!el || el.tagName !== 'TEXTAREA' || !el.dataset.id || !el.dataset.lang || el.dataset.lang === 'label') return null;
  const cue = state.project && state.project.cues.find((c) => c.id === el.dataset.id);
  if (!cue || cue.type !== 'title') return null;
  return {
    cell: {
      id: cue.id,
      lang: el.dataset.lang,
      start: el.selectionStart,
      end: el.selectionEnd,
      hasSelection: el.selectionEnd > el.selectionStart,
      review: !!cue.review,
      cut: !!cue.cut,
      size: (cue.sizes && cue.sizes[el.dataset.lang]) || 100,
    },
  };
};

const setLang = (id, patch, key) =>
  update((p) => ({ ...p, languages: p.languages.map((l) => (l.id === id ? { ...l, ...patch } : l)) }), key ? { coalesce: key } : undefined);

/** Les 5 surtitres les plus longs d'une langue (largeur réelle à l'écran), pour les scinder si besoin. */
function LongestLines({ project, langId, onGo }) {
  const [list, setList] = useState(null);
  useEffect(() => {
    let live = true;
    loadMeasureFonts(project.style).then(() => live && setList(longestLines(project, langId, 5)));
    return () => {
      live = false;
    };
  }, [project.cues, project.style, project.languages, langId]);
  if (!list) return <div class="cl-hint">Mesure…</div>;
  if (!list.length) return <div class="cl-hint">Aucun texte dans cette langue.</div>;
  return (
    <div class="longest">
      {list.map((r) => (
        <button class="lg-item" key={r.cueId} onClick={() => onGo(r)} title={`${r.text}\nCliquer pour y aller (Ctrl/⌘ + Entrée scinde au curseur)`}>
          <span class="lg-num">n° {r.number}</span>
          <span class="lg-text">{r.text}</span>
          <span class="lg-chars">
            {r.chars} car.{r.size ? ` · ${r.size} %` : ''}
          </span>
        </button>
      ))}
    </div>
  );
}

/** En-tête d'une colonne de langue : nom, pastille de couleur et réglages de la langue (couleur, taille, italique). */
function LangHeader({ lang, project }) {
  const [anchor, setAnchor] = useState(null);
  const hex = resolveColor(lang.color, project.palette || []);
  const isRef = lang.id === project.referenceLanguage;
  return (
    <div class="lang-head" title={isRef ? 'Langue de référence' : ''}>
      <span class="lh-name">
        {lang.name}
        {isRef && <span class="ref-star"> ★</span>}
      </span>
      <button
        class={`lh-btn ${anchor ? 'open' : ''}`}
        title={`Couleur, taille et italique du texte en ${lang.name}, lignes les plus longues`}
        onClick={(e) => setAnchor(e.currentTarget.getBoundingClientRect())}
      >
        <Swatch hex={hex || project.style.color} />
        {lang.italic && <i class="lh-tag">I</i>}
        {lang.sizeScale !== 1 && <span class="lh-tag">{Math.round(lang.sizeScale * 100)} %</span>}
        <span class="caret">▾</span>
      </button>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)} className="lang-pop">
          <div class="pop-title">{lang.name}</div>
          <div class="pop-sub">Couleur du texte</div>
          <ColorList
            palette={project.palette || []}
            value={lang.color}
            noneLabel="Couleur générale"
            noneHex={project.style.color}
            hint="Une cellule, un personnage ou des mots en couleur passent devant."
            onPick={(v) => setLang(lang.id, { color: v || '' })}
          />
          <div class="pop-row">
            <span>Taille</span>
            <NumberInput value={Math.round(lang.sizeScale * 100)} min={30} max={300} step={5} suffix="%" width={56} onChange={(v) => setLang(lang.id, { sizeScale: v / 100 })} />
          </div>
          <label class="pop-row check">
            <input type="checkbox" checked={lang.italic} onChange={(e) => setLang(lang.id, { italic: e.target.checked })} />
            <span>Toute la langue en italique</span>
          </label>
          <label class="pop-row check">
            <input
              type="checkbox"
              checked={isRef}
              disabled={isRef}
              onChange={() => update((p) => ({ ...p, referenceLanguage: lang.id }))}
            />
            <span>Langue de référence ★ (liste de la régie, variable {'{texte}'} de l’OSC)</span>
          </label>
          <div class="pop-sub">Les 5 lignes les plus longues</div>
          <div class="cl-hint">Largeur réelle à l’écran (police, taille, italique). Un clic pour y aller, puis Scinder.</div>
          <LongestLines
            project={project}
            langId={lang.id}
            onGo={(r) => {
              setAnchor(null);
              focusCell(r.cueId, r.langId, 'end');
            }}
          />
        </Popover>
      )}
    </div>
  );
}

/** Position (en caractères affichés) sous le pointeur dans la vue d'une cellule. */
function visibleOffsetAt(root, x, y) {
  const r = document.caretRangeFromPoint && document.caretRangeFromPoint(x, y);
  if (!r || !root.contains(r.startContainer)) return Infinity; // à côté du texte : en fin de cellule
  const before = document.createRange();
  before.selectNodeContents(root);
  before.setEnd(r.startContainer, r.startOffset);
  return before.toString().length;
}

const MARKER_H = 34;
const OVERSCAN = 10;

export function rowHeightFor(project) {
  const lines = Math.min(4, Math.max(2, project.split.maxLines));
  return 16 + lines * 20;
}

function lowerBound(arr, x) {
  let lo = 0;
  let hi = arr.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (arr[mid] <= x) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function Grid({ s }) {
  const p = s.project;
  const scroller = useRef(null);
  const [view, setView] = useState({ top: 0, height: 800 });
  const titleH = rowHeightFor(p);
  const langs = p.languages;
  const showNotes = s.showNotes;
  const template = `64px 140px repeat(${langs.length}, minmax(160px, 1fr))${showNotes ? ' 220px' : ''} 34px`;

  const { offsets, total, indexById, numbers } = useMemo(() => {
    const offs = new Array(p.cues.length);
    let y = 0;
    const map = new Map();
    p.cues.forEach((c, i) => {
      offs[i] = y;
      map.set(c.id, i);
      y += c.type === 'marker' ? MARKER_H : titleH;
    });
    return { offsets: offs, total: y, indexById: map, numbers: numberTitles(p.cues) };
  }, [p.cues, titleH]);

  const heightAt = (i) => (p.cues[i].type === 'marker' ? MARKER_H : titleH);

  useEffect(() => {
    const el = scroller.current;
    const ro = new ResizeObserver(() => setView({ top: el.scrollTop, height: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Demande de focus (après une insertion, une recherche, une navigation au clavier…)
  useLayoutEffect(() => {
    const fr = s.focusRequest;
    if (!fr) return;
    const idx = indexById.get(fr.id);
    const el = scroller.current;
    if (idx === undefined || !el) {
      setState({ focusRequest: null });
      return;
    }
    const top = offsets[idx];
    const h = heightAt(idx);
    if (top < el.scrollTop || top + h > el.scrollTop + el.clientHeight) {
      el.scrollTop = Math.max(0, top - el.clientHeight / 3);
      setView({ top: el.scrollTop, height: el.clientHeight });
      return;
    }
    const target =
      el.querySelector(`[data-id="${fr.id}"][data-lang="${fr.lang}"]`) ||
      el.querySelector(`.row[data-row="${fr.id}"] textarea, .row[data-row="${fr.id}"] input`);
    if (target) {
      target.focus({ preventScroll: true });
      if (fr.sel && target.setSelectionRange) target.setSelectionRange(fr.sel[0], fr.sel[1]);
      else if (fr.caret === 'start' && target.setSelectionRange) target.setSelectionRange(0, 0);
      else if (fr.caret === 'end' && target.setSelectionRange) target.setSelectionRange(target.value.length, target.value.length);
      else if (typeof fr.caret === 'number' && target.setSelectionRange) target.setSelectionRange(fr.caret, fr.caret);
    }
    setState({ focusRequest: null });
  });

  const start = Math.max(0, lowerBound(offsets, view.top) - OVERSCAN);
  let end = start;
  while (end < p.cues.length && offsets[end] < view.top + view.height) end++;
  end = Math.min(p.cues.length, end + OVERSCAN);

  const rows = [];
  for (let i = start; i < end; i++) {
    const c = p.cues[i];
    rows.push(
      <Row
        key={c.id}
        cue={c}
        top={offsets[i]}
        height={heightAt(i)}
        number={numbers.get(c.id)}
        langs={langs}
        characters={p.characters}
        template={template}
        showNotes={showNotes}
        selected={s.selection.has(c.id)}
        live={s.show.currentId === c.id}
        isNext={s.show.nextId === c.id}
        refLang={p.referenceLanguage}
        alerts={analyzeCue(c, p)}
        maxLines={p.split.maxLines}
        palette={p.palette}
        styleColor={p.style.color}
      />,
    );
  }

  // Gestion des événements déléguée : les lignes n'ont pas besoin de fonctions propres.
  const onInput = (e) => {
    const t = e.target;
    if (t.dataset.lang === 'label') setMarker(t.dataset.id, { label: t.value }, `marker:${t.dataset.id}`);
    else if (t.dataset.id && t.dataset.lang) setText(t.dataset.id, t.dataset.lang, t.value);
    else if (t.dataset.note) setNote(t.dataset.note, t.value);
  };
  const onChange = (e) => {
    const t = e.target;
    if (t.dataset.character) setCueFields([t.dataset.character], { character: t.value || null });
    if (t.dataset.kind) setMarker(t.dataset.kind, { kind: t.value });
  };
  const onFocusIn = (e) => {
    const t = e.target;
    const id = t.dataset.id || t.dataset.note || t.dataset.character || t.dataset.kind;
    if (!id) return;
    if (state.focus !== id || (t.dataset.lang && state.focusLang !== t.dataset.lang)) {
      const keepSel = state.selection.has(id) && state.selection.size > 1;
      setState({
        focus: id,
        focusLang: t.dataset.lang && t.dataset.lang !== 'label' ? t.dataset.lang : state.focusLang,
        ...(keepSel ? {} : { selection: new Set([id]), anchor: id }),
      });
    }
  };
  const onMouseDown = (e) => {
    // Cellule rendue (sans balises) : on ouvre le texte balisé avec le curseur au même endroit.
    const view = e.target.closest('.cell-view');
    if (view) {
      const ta = view.parentElement.querySelector('textarea');
      if (!ta) return;
      e.preventDefault();
      const pos = rawIndexForVisible(ta.value, visibleOffsetAt(view, e.clientX, e.clientY));
      ta.focus({ preventScroll: true });
      ta.setSelectionRange(pos, pos);
      return;
    }
    const num = e.target.closest('.c-num');
    if (!num) return;
    e.preventDefault();
    const id = num.parentElement.dataset.row;
    select(id, { extend: e.shiftKey, toggle: e.metaKey || e.ctrlKey });
    scroller.current.focus({ preventScroll: true });
  };
  const onDblClick = (e) => {
    const num = e.target.closest('.c-num');
    if (num) showCmd('gotoId', num.parentElement.dataset.row);
  };
  const onKeyDown = (e) => {
    const t = e.target;
    if (t.tagName !== 'TEXTAREA' || !t.dataset.id) return;
    if (e.key === 'Escape') {
      t.blur();
      scroller.current.focus({ preventScroll: true });
      return;
    }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) {
      const v = t.value;
      const pos = t.selectionStart;
      const onLast = v.indexOf('\n', pos) === -1;
      const onFirst = v.lastIndexOf('\n', pos - 1) === -1;
      if ((e.key === 'ArrowDown' && onLast) || (e.key === 'ArrowUp' && onFirst)) {
        const idx = indexById.get(t.dataset.id);
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        let j = idx + dir;
        while (j >= 0 && j < p.cues.length && p.cues[j].type !== 'title') j += dir;
        if (j >= 0 && j < p.cues.length) {
          e.preventDefault();
          focusCell(p.cues[j].id, t.dataset.lang, dir > 0 ? 'start' : 'end');
        }
      }
    }
  };

  return (
    <div class="grid">
      <div class="grid-head" style={{ gridTemplateColumns: template }}>
        <div class="c-num">N°</div>
        <div>Personnage</div>
        {langs.map((l) => (
          <LangHeader key={l.id} lang={l} project={p} />
        ))}
        {showNotes && <div>Note (non diffusée)</div>}
        <div title="Alertes">⚠</div>
      </div>
      <div
        class="grid-scroll"
        ref={scroller}
        tabIndex={-1}
        onScroll={(e) => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}
        onInput={onInput}
        onChange={onChange}
        onFocusIn={onFocusIn}
        onMouseDown={onMouseDown}
        onDblClick={onDblClick}
        onKeyDown={onKeyDown}
      >
        <div class="grid-inner" style={{ height: `${total}px` }}>
          {rows}
        </div>
      </div>
    </div>
  );
}

const Row = memo(function Row(props) {
  const { cue, top, height, number, langs, characters, template, showNotes, selected, live, isNext, alerts, maxLines, palette, styleColor } = props;
  const cls = `row ${cue.type} ${selected ? 'selected' : ''} ${live ? 'live' : ''} ${isNext ? 'next' : ''} ${cue.cut ? 'cut' : ''} ${cue.review ? 'review' : ''}`;
  const character = cue.character ? characters.find((c) => c.id === cue.character) : null;
  if (cue.type === 'marker') {
    return (
      <div class={cls} data-row={cue.id} style={{ top: `${top}px`, height: `${height}px` }}>
        <div class="c-num" title="Repère (non diffusé). Cliquer pour sélectionner.">
          §
        </div>
        <select class="marker-kind" data-kind={cue.id} value={cue.kind}>
          {MARKER_KINDS.map((k) => (
            <option value={k.id} key={k.id}>
              {k.label}
            </option>
          ))}
        </select>
        <input class="marker-label" data-id={cue.id} data-lang="label" value={cue.label} placeholder="Nom du repère (jamais affiché à l’écran)" />
      </div>
    );
  }
  return (
    <div class={cls} data-row={cue.id} style={{ top: `${top}px`, height: `${height}px`, gridTemplateColumns: template }}>
      <div class="c-num" title="Cliquer : sélectionner · Maj/Cmd : sélection multiple · Double-clic : envoyer en direct">
        <span class="num-line">
          {live && <span class="live-dot" />}
          {cue.osc && cue.osc.length > 0 && (
            <span class="osc-mark" title={`Envoie de l’OSC quand il s’affiche (${cue.osc.length} message${cue.osc.length > 1 ? 's' : ''})`}>
              ↗
            </span>
          )}
          {cue.review && (
            <span class="flag" title={`À revoir (marqué ${cue.review.source === 'spectacle' ? 'pendant le spectacle' : 'en édition'})`}>
              ⚑
            </span>
          )}
          {number}
        </span>
        {cue.cut && <span class="cut-tag" title="Désactivé : le GO passe par-dessus">désactivé</span>}
      </div>
      <div class="c-char">
        <select data-character={cue.id} value={cue.character || ''}>
          <option value="">—</option>
          {characters.map((c) => (
            <option value={c.id} key={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        {(cue.layout || cue.bg || cue.transition || cue.autoNext) && (
          <div class="overrides">
            {[cue.layout && 'MEP', cue.bg && 'Fond', transitionLabel(cue.transition), autoNextLabel(cue.autoNext)].filter(Boolean).join(' · ')}
          </div>
        )}
      </div>
      {langs.map((l) => {
        const kinds = alerts && alerts.byLang[l.id];
        const own = cue.colors && cue.colors[l.id];
        const ownHex = own ? resolveColor(own, palette || []) : null;
        const text = cue.texts[l.id] || '';
        // Couleur de scène de la cellule, montrée telle quelle si elle reste lisible sur l'interface
        const base = baseColor({ cue, lang: l, character, palette: palette || [], styleColor });
        const color = !cue.cut && readableOnUi(base) ? { color: base } : undefined;
        const rich = hasMarkup(text);
        const size = cue.sizes && cue.sizes[l.id];
        return (
          <div class={`c-text ${rich ? 'rich' : ''} ${size ? 'marks-2' : own ? 'marks-1' : ''} ${kinds ? 'has-' + kinds.join(' has-') : ''}`} key={l.id}>
            {(own || size) && (
              <span class="cell-marks">
                {size && (
                  <span class="cell-size" title={`Taille de la cellule : ${size} % de la taille de la langue`}>
                    {size} %
                  </span>
                )}
                {own && <span class="cell-sw" style={ownHex ? { background: ownHex } : undefined} title={`Couleur de la cellule : ${own}`} />}
              </span>
            )}
            <textarea
              data-id={cue.id}
              data-lang={l.id}
              value={text}
              rows={Math.min(4, Math.max(2, maxLines))}
              spellcheck
              lang={l.id.slice(0, 2)}
              style={color}
            />
            {rich && <div class="cell-view" aria-hidden="true" style={color} dangerouslySetInnerHTML={{ __html: cellHtml(text, palette || []) }} />}
          </div>
        );
      })}
      {showNotes && (
        <div class="c-note">
          <textarea data-note={cue.id} value={cue.note} placeholder="Note" />
        </div>
      )}
      <div class={`c-alert ${alerts ? alerts.level : ''}`} title={alerts ? alerts.issues.map((i) => i.text).join('\n') : ''}>
        {alerts ? (alerts.level === 'warn' ? '⚠' : '•') : ''}
      </div>
    </div>
  );
});
