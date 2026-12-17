// Petits composants d'interface réutilisables.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { createStage } from '../../shared/render.js';
import { normalizeHex, resolveColor } from '../../shared/markup.js';

export function Modal({ title, onClose, children, wide, footer, className = '' }) {
  useEffect(() => {
    const onKey = (e) => {
      // Une liste déroulante ouverte (palette, langues…) se ferme d'abord.
      if (e.key === 'Escape' && !document.querySelector('.popover')) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return (
    <div class="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div class={`modal ${wide ? 'wide' : ''} ${className}`} role="dialog" aria-label={title}>
        <div class="modal-head">
          <h2>{title}</h2>
          <button class="icon-btn" title="Fermer (Échap)" onClick={onClose}>
            ✕
          </button>
        </div>
        <div class="modal-body">{children}</div>
        {footer && <div class="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

/** Champ numérique qui ne valide qu'à la sortie du champ ou avec Entrée (pas à chaque frappe). */
export function NumberInput({ value, onChange, min, max, step = 1, width = 80, suffix, disabled }) {
  const [draft, setDraft] = useState(String(value ?? ''));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(String(value ?? ''));
  }, [value]);
  const commitValue = () => {
    if (String(draft) === String(value ?? '')) return; // rien n'a changé (utile pour les valeurs « plusieurs »)
    let n = Number(String(draft).replace(',', '.'));
    if (!Number.isFinite(n)) {
      setDraft(String(value ?? ''));
      return;
    }
    if (min !== undefined) n = Math.max(min, n);
    if (max !== undefined) n = Math.min(max, n);
    setDraft(String(n));
    if (n !== value) onChange(n);
  };
  return (
    <span class="num-input">
      <input
        type="text"
        inputMode="decimal"
        value={draft}
        disabled={disabled}
        style={{ width: `${width}px` }}
        onFocus={() => (focused.current = true)}
        onBlur={() => {
          focused.current = false;
          commitValue();
        }}
        onInput={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commitValue();
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const n = (Number(draft) || 0) + (e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1);
            const v = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, Math.round(n * 1000) / 1000));
            setDraft(String(v));
            onChange(v);
          }
        }}
      />
      {suffix && <span class="suffix">{suffix}</span>}
    </span>
  );
}

export function TextInput({ value, onChange, placeholder, width, onCommit, ...rest }) {
  return (
    <input
      type="text"
      value={value ?? ''}
      placeholder={placeholder}
      style={width ? { width: `${width}px` } : undefined}
      onInput={(e) => onChange && onChange(e.target.value)}
      onBlur={(e) => onCommit && onCommit(e.target.value)}
      {...rest}
    />
  );
}

export function ColorInput({ value, onChange }) {
  return (
    <span class="color-input">
      <input type="color" value={value || '#000000'} onInput={(e) => onChange(e.target.value)} />
      <code>{(value || '').toUpperCase()}</code>
    </span>
  );
}

export function Select({ value, onChange, options, width }) {
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} style={width ? { width: `${width}px` } : undefined}>
      {options.map((o) => (
        <option value={o.value} key={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Field({ label, children, hint }) {
  return (
    <label class="field">
      <span class="field-label">{label}</span>
      <span class="field-ctrl">{children}</span>
      {hint && <span class="field-hint">{hint}</span>}
    </label>
  );
}

export function Check({ checked, onChange, children }) {
  return (
    <label class="check">
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

/** Aperçu fidèle d'une sortie (même moteur de rendu que le vidéoprojecteur). */
export function Preview({ config, state, outputId, animate = false, className = '', checker = false }) {
  const host = useRef(null);
  const stage = useRef(null);
  useEffect(() => {
    stage.current = createStage(host.current, { checker });
    return () => stage.current.destroy();
  }, []);
  useEffect(() => {
    if (!stage.current || !config) return;
    const contentId = state ? `${state.blackout ? 'noir' : state.currentId || (state.cue && state.cue.id)}|${state.layoutId}|${state.bgId}` : '';
    stage.current.update(config, state || {}, outputId, { animate, contentId });
  });
  return <div class={`preview ${className}`} ref={host} />;
}

export function useInterval(fn, ms) {
  const saved = useRef(fn);
  saved.current = fn;
  useEffect(() => {
    const t = setInterval(() => saved.current(), ms);
    return () => clearInterval(t);
  }, [ms]);
}

// --- Fenêtres flottantes (palette, langues d'une sortie, réglages d'une colonne) ----

/**
 * Petite fenêtre accrochée sous un élément (anchor : son rectangle à l'écran).
 * Se ferme au clic à l'extérieur et avec Échap ; remonte au-dessus si elle déborde en bas.
 */
export function Popover({ anchor, onClose, children, align = 'left', className = '' }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ top: anchor.bottom + 4, left: anchor.left, visibility: 'hidden' });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let top = anchor.bottom + 4;
    if (top + r.height > window.innerHeight - 8) top = Math.max(8, anchor.top - r.height - 4);
    let left = align === 'right' ? anchor.right - r.width : anchor.left;
    left = Math.max(8, Math.min(left, window.innerWidth - r.width - 8));
    setPos({ top, left, visibility: 'visible' });
  }, [anchor.top, anchor.left]);
  useEffect(() => {
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const t = setTimeout(() => document.addEventListener('mousedown', onDown, true), 0);
    document.addEventListener('keydown', onKey, true);
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [onClose]);
  return createPortal(
    <div class={`popover ${className}`} ref={ref} style={{ position: 'fixed', top: `${pos.top}px`, left: `${pos.left}px`, visibility: pos.visibility }}>
      {children}
    </div>,
    document.body,
  );
}

/** Pastille de couleur (vide = barrée : « pas de couleur propre »). */
export function Swatch({ hex, title }) {
  return <span class={`sw ${hex ? '' : 'none'}`} style={hex ? { background: hex } : undefined} title={title} />;
}

/**
 * Liste de couleurs : « par défaut », palette du spectacle, autre couleur.
 * value : nom de la palette, code #rrggbb ou vide. onPick(valeur | null).
 */
export function ColorList({ palette, value, onPick, noneLabel = 'Par défaut', noneHex = null, hint }) {
  // value undefined : couleur actuelle inconnue ou mélangée, rien n'est coché.
  const known = value !== undefined;
  const cur = known ? String(value || '').trim().toLowerCase() : '';
  const isPal = palette.some((c) => c.name.toLowerCase() === cur);
  return (
    <div class="color-list">
      {hint && <div class="cl-hint">{hint}</div>}
      <button class={`cl-item ${known && !cur ? 'on' : ''}`} onClick={() => onPick(null)}>
        <Swatch hex={noneHex} />
        <span>{noneLabel}</span>
      </button>
      {palette.length > 0 && <div class="cl-sep">Palette du spectacle</div>}
      {palette.map((c) => (
        <button key={c.id || c.name} class={`cl-item ${cur === c.name.toLowerCase() ? 'on' : ''}`} onClick={() => onPick(c.name)}>
          <Swatch hex={c.color} />
          <span>{c.name}</span>
        </button>
      ))}
      <label class={`cl-item cl-custom ${cur && !isPal ? 'on' : ''}`} title="Choisir une couleur libre">
        <input type="color" value={normalizeHex(value) || '#ffd166'} onChange={(e) => onPick(e.target.value)} />
        <span>{cur && !isPal ? `Autre : ${String(value).toUpperCase()}` : 'Autre couleur…'}</span>
      </label>
    </div>
  );
}

/** Bouton qui montre une couleur (palette ou libre) et ouvre la liste pour la changer. */
export function ColorPick({ value, palette, onChange, noneLabel = 'Couleur générale', noneHex = null }) {
  const [anchor, setAnchor] = useState(null);
  const hex = resolveColor(value, palette);
  const label = value ? (normalizeHex(value) ? String(value).toUpperCase() : value) : noneLabel;
  return (
    <>
      <button type="button" class="color-pick" onClick={(e) => setAnchor(e.currentTarget.getBoundingClientRect())}>
        <Swatch hex={hex || noneHex} />
        <span>{label}</span>
        <span class="caret">▾</span>
      </button>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)}>
          <ColorList
            palette={palette}
            value={value}
            noneLabel={noneLabel}
            noneHex={noneHex}
            onPick={(v) => {
              onChange(v);
              setAnchor(null);
            }}
          />
        </Popover>
      )}
    </>
  );
}
