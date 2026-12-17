// Rendu d'un surtitre à l'écran. Le même code sert pour les sorties, les aperçus
// de la régie et l'éditeur de mises en page : ce que l'on voit en aperçu est
// exactement ce qui part sur le vidéoprojecteur.

import { parseMarkup, resolveColor, paletteMap } from './markup.js';
import { resolveLayout, resolveBackground, findById, cellScale, outputScale } from './model.js';

export function hexToRgba(hex, alpha = 1) {
  let h = String(hex || '#000000').replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (!Number.isFinite(n)) return `rgba(0,0,0,${alpha})`;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/**
 * Calcule ce qu'une sortie doit afficher.
 * config : le projet (ou les parties utiles) ; state : { cue, blackout, layoutId, bgId }.
 */
export function computeView(config, state, outputId) {
  const output = findById(config.outputs, outputId) || config.outputs[0];
  const cue = state && !state.blackout ? state.cue : null;
  const layout = resolveLayout(config, state && state.cue, state && state.layoutId);
  const bg = resolveBackground(config, state && state.cue, state && state.bgId);
  const character = cue && cue.character ? findById(config.characters || [], cue.character) : null;
  const style = config.style;
  const palette = config.palette || [];
  // Langues envoyées sur cette sortie (null = toutes) : s'applique quelle que soit la mise en page.
  const outLangs = Array.isArray(output.langs) && output.langs.length ? new Set(output.langs) : null;
  const blocks = [];
  if (cue) {
    for (const b of (layout && layout.blocks[output.id]) || []) {
      const items = [];
      for (const langId of b.langs) {
        if (outLangs && !outLangs.has(langId)) continue;
        const text = (cue.texts && cue.texts[langId]) || '';
        if (!text.trim()) continue;
        const lang = findById(config.languages, langId) || {};
        // Le plus précis gagne : mot (dans le texte) > cellule > personnage > langue > couleur générale.
        const color =
          resolveColor(cue.colors && cue.colors[langId], palette) ||
          resolveColor(character && character.color, palette) ||
          resolveColor(lang.color, palette) ||
          style.color;
        items.push({
          lang: langId,
          text,
          color,
          // Taille : générale × langue × cellule (exception propre à ce surtitre dans cette langue) × sortie.
          fontSize: Math.round(style.fontSize * (Number(lang.sizeScale) || 1) * cellScale(cue, langId) * outputScale(output) * 10) / 10,
          italic: !!lang.italic,
        });
      }
      if (items.length) blocks.push({ id: b.id, x: b.x, y: b.y, w: b.w, vAnchor: b.vAnchor, align: b.align, gap: b.gap, items });
    }
  }
  return {
    width: output.width,
    height: output.height,
    // La couleur propre à la sortie passe avant celle du fond.
    canvasColor: output.screenColor || bg.canvasColor || '#000000',
    boxColor: hexToRgba(bg.boxColor, bg.boxOpacity),
    palette: paletteMap(palette),
    blocks,
  };
}

function el(tag, cls, styles) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (styles) Object.assign(e.style, styles);
  return e;
}

function buildLayer(view, style) {
  const layer = el('div', 'st-layer', { position: 'absolute', inset: '0' });
  const mode = style.bgMode || 'block';
  for (const b of view.blocks) {
    const block = el('div', 'st-block', {
      position: 'absolute',
      left: `${b.x}px`,
      width: `${b.w}px`,
      display: 'flex',
      flexDirection: 'column',
      gap: `${b.gap}px`,
      alignItems: b.align === 'left' ? 'flex-start' : b.align === 'right' ? 'flex-end' : 'center',
    });
    block.dataset.block = b.id;
    if (b.vAnchor === 'top') block.style.top = `${b.y}px`;
    else if (b.vAnchor === 'middle') {
      block.style.top = `${b.y}px`;
      block.style.transform = 'translateY(-50%)';
    } else block.style.bottom = `${view.height - b.y}px`;

    for (const it of b.items) {
      const item = el('div', 'st-item', {
        textAlign: b.align,
        fontSize: `${it.fontSize}px`,
        color: it.color,
        fontStyle: it.italic ? 'italic' : 'normal',
        maxWidth: '100%',
      });
      item.dir = 'auto';
      item.dataset.lang = it.lang;
      const box = el('span', 'st-box');
      const pad = `${style.padY}px ${style.padX}px`;
      if (mode === 'block') {
        Object.assign(box.style, { display: 'inline-block', background: view.boxColor, padding: pad, borderRadius: `${style.radius}px` });
      } else if (mode === 'lines') {
        Object.assign(box.style, {
          display: 'inline',
          background: view.boxColor,
          padding: pad,
          borderRadius: `${style.radius}px`,
          boxDecorationBreak: 'clone',
          webkitBoxDecorationBreak: 'clone',
        });
      } else if (mode === 'zone') {
        item.style.alignSelf = 'stretch';
        Object.assign(item.style, { background: view.boxColor, padding: pad, borderRadius: `${style.radius}px` });
        box.style.display = 'inline';
      } else box.style.display = 'inline';
      const lines = parseMarkup(it.text);
      lines.forEach((runs, idx) => {
        if (idx > 0) box.append(el('br'));
        for (const r of runs) {
          let node = document.createTextNode(r.text);
          const hex = r.c ? resolveColor(r.c, view.palette) : null;
          if (hex) {
            const s = el('span', null, { color: hex });
            s.append(node);
            node = s;
          }
          if (r.b) {
            const s = el('b');
            s.append(node);
            node = s;
          }
          if (r.i) {
            const s = el('i');
            s.append(node);
            node = s;
          }
          box.append(node);
        }
      });
      item.append(box);
      block.append(item);
    }
    layer.append(block);
  }
  return layer;
}

/** Déclare les polices intégrées au projet (une seule fois par document). */
let fontsKey = '';
export function ensureFonts(fonts) {
  if (typeof document === 'undefined') return;
  const list = Array.isArray(fonts) ? fonts : [];
  const key = list.map((f) => `${f.id}:${f.family}:${f.style}:${f.weight}:${f.data.length}`).join('|');
  if (key === fontsKey) return;
  fontsKey = key;
  let tag = document.getElementById('didascalia-fonts');
  if (!tag) {
    tag = document.createElement('style');
    tag.id = 'didascalia-fonts';
    document.head.append(tag);
  }
  const mime = { truetype: 'font/ttf', opentype: 'font/otf', woff: 'font/woff', woff2: 'font/woff2' };
  tag.textContent = list
    .map(
      (f) =>
        `@font-face{font-family:${JSON.stringify(f.family)};font-style:${f.style};font-weight:${f.weight};` +
        `src:url(data:${mime[f.format] || 'font/ttf'};base64,${f.data}) format("${f.format}");font-display:block;}`,
    )
    .join('\n');
}

const GENERIC_FAMILIES = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui']);
/** Met chaque nom de police entre guillemets (noms avec espaces ou chiffres). */
export function cssFontFamily(list) {
  const names = String(list || '')
    .split(',')
    .map((f) => f.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean)
    .map((f) => (GENERIC_FAMILIES.has(f.toLowerCase()) ? f : JSON.stringify(f)));
  return [...names, 'sans-serif'].join(', ');
}

function applyCanvasStyle(canvas, style) {
  const shadows = [];
  if (style.shadowBlur > 0) shadows.push(`0 0 ${style.shadowBlur}px ${style.shadowColor}`);
  Object.assign(canvas.style, {
    fontFamily: cssFontFamily(style.fontFamily),
    fontWeight: String(style.fontWeight),
    lineHeight: String(style.lineHeight),
    letterSpacing: `${style.letterSpacing}px`,
    textShadow: shadows.join(',') || 'none',
    webkitTextStroke: style.outlineWidth > 0 ? `${style.outlineWidth * 2}px ${style.outlineColor}` : '0',
    paintOrder: 'stroke fill',
  });
}

/**
 * Crée une scène dans un élément hôte. La scène garde la résolution de la sortie
 * (positions en pixels de la sortie) et se met à l'échelle de l'hôte.
 */
export function createStage(host, { checker = false, transparent = false } = {}) {
  host.replaceChildren();
  const viewport = el('div', 'st-viewport', { position: 'absolute', inset: '0', overflow: 'hidden' });
  const canvas = el('div', 'st-canvas', { position: 'absolute', left: '0', top: '0', transformOrigin: '0 0', overflow: 'hidden' });
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  viewport.append(canvas);
  host.append(viewport);

  let size = { w: 1920, h: 1080 };
  canvas.style.width = `${size.w}px`;
  canvas.style.height = `${size.h}px`;
  let layer = null;
  let lastKey = null;
  let lastContentId = null;
  let prevBlack = false;
  let prevCueId = null;
  let busyUntil = 0; // fin de la transition en cours
  const fading = new Set();

  function rescale() {
    const hw = host.clientWidth || 1;
    const hh = host.clientHeight || 1;
    const s = Math.min(hw / size.w, hh / size.h);
    canvas.style.transform = `translate(${(hw - size.w * s) / 2}px, ${(hh - size.h * s) / 2}px) scale(${s})`;
  }
  const ro = new ResizeObserver(rescale);
  ro.observe(host);

  /** Transition à jouer pour passer de l'état précédent au nouvel état. */
  function chooseTransition(config, state) {
    const st = config.style;
    const cueId = state && state.cue ? state.cue.id : null;
    const black = !!(state && state.blackout);
    // Touche NOIR : extinction ou rétablissement du même surtitre.
    if (black !== prevBlack && (black || cueId === prevCueId)) return { type: 'fade', ms: st.blackFadeMs || 0 };
    // Nouveau surtitre : sa transition propre, sinon celle du spectacle.
    const own = state && state.cue && state.cue.transition;
    return own || { type: st.transition || 'cut', ms: st.fadeMs || 0 };
  }

  function update(config, state, outputId, { animate = false, contentId = null } = {}) {
    ensureFonts(config.fonts);
    const view = computeView(config, state, outputId);
    if (view.width !== size.w || view.height !== size.h) {
      size = { w: view.width, h: view.height };
      canvas.style.width = `${size.w}px`;
      canvas.style.height = `${size.h}px`;
      rescale();
    }
    // transparent : sortie NDI avec transparence, seul le texte (et son fond) est opaque.
    viewport.style.background = transparent ? 'transparent' : checker ? 'repeating-conic-gradient(#2a2a2a 0 25%, #222 0 50%) 0 0 / 24px 24px' : view.canvasColor;
    canvas.style.background = transparent ? 'transparent' : view.canvasColor;
    applyCanvasStyle(canvas, config.style);
    const key = JSON.stringify([view, config.style]);
    const changedContent = contentId !== lastContentId;
    let tr = { type: 'cut', ms: 0 };
    if (animate && changedContent) tr = chooseTransition(config, state);
    lastContentId = contentId;
    prevBlack = !!(state && state.blackout);
    prevCueId = state && state.cue ? state.cue.id : null;
    if (key === lastKey) return;
    lastKey = key;
    const next = buildLayer(view, config.style);
    const now = performance.now();
    // GO pendant une transition : le fondu s'arrête, le nouveau surtitre arrive tout de suite.
    if (now < busyUntil) tr = { type: 'cut', ms: 0 };
    for (const f of fading) f.remove();
    fading.clear();
    const ms = tr.ms || 0;
    if (tr.type !== 'cut' && ms > 0 && layer) {
      const old = layer;
      next.style.opacity = '0';
      canvas.append(next);
      void next.offsetWidth;
      if (tr.type === 'dip') {
        // Fondu par le noir : l'ancien s'éteint, puis le nouveau apparaît.
        const half = Math.round(ms / 2);
        old.style.transition = `opacity ${half}ms linear`;
        next.style.transition = `opacity ${half}ms linear ${half}ms`;
      } else {
        old.style.transition = `opacity ${ms}ms linear`;
        next.style.transition = `opacity ${ms}ms linear`;
      }
      next.style.opacity = '1';
      old.style.opacity = '0';
      fading.add(old);
      busyUntil = now + ms;
      setTimeout(() => {
        old.remove();
        fading.delete(old);
      }, ms + 50);
    } else {
      if (layer) layer.remove();
      canvas.append(next);
      busyUntil = 0;
    }
    layer = next;
  }

  return {
    update,
    canvas,
    get size() {
      return size;
    },
    rescale,
    destroy() {
      ro.disconnect();
      host.replaceChildren();
    },
  };
}
