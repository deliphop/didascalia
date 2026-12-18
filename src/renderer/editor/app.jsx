// Interface principale : barre du haut, éditeur ou régie, panneaux et fenêtres.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { state, setState, useStore, undo, redo, canUndo, canRedo, toast, openModal, closeModal, showCmd, resetHistory, bump, commit, onAir } from './store.js';
import * as A from './actions.js';
import { Grid } from './grid.jsx';
import { ShowView, StatusLights } from './showview.jsx';
import { FindPanel, ExportModal, HelpModal, QuickEditModal, ResplitModal } from './dialogs.jsx';
import { ImportModal, startImport } from './importer.jsx';
import { GlypheoModal } from './glypheo.jsx';
import { UpdateBanner, UpdateModal, initUpdates, openUpdate } from './update.jsx';
import { SettingsModal } from './settings.jsx';
import { Preview, Popover, ColorList, Swatch, Modal, Field, ColorInput } from './ui.jsx';
import { analyzeCue, countAlerts } from './analysis.js';
import { numberTitles, findById, CONTROL_ACTIONS, TRANSITIONS, transitionLabel, CELL_SIZES } from '../../shared/model.js';
import { RecButton, SrtModal, DurationsModal, addRecordings, openDurations, durationText } from './rec.jsx';
import { NumberInput } from './ui.jsx';
import { fontStatus } from './fonts.js';
import { stripMarkup, resolveColor, normalizeHex, colorAt } from '../../shared/markup.js';
import { OscCueSection } from './oscui.jsx';

// --- Raccourcis de régie (hors saisie de texte) ------------------------------

function isTyping(el) {
  if (!el) return false;
  const t = el.tagName;
  return t === 'TEXTAREA' || t === 'SELECT' || el.isContentEditable || (t === 'INPUT' && !['checkbox', 'radio', 'button', 'range', 'color'].includes(el.type));
}

/** Annuler / rétablir sous Windows et Linux (sur Mac, le menu s'en charge). */
function onUndoKeys(e) {
  if (state.platform === 'darwin' || !e.ctrlKey || e.altKey || e.metaKey) return;
  const k = e.key.toLowerCase();
  if (k === 'z' && !e.shiftKey) {
    e.preventDefault();
    undo();
  } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
    e.preventDefault();
    redo();
  }
}

function onKeyDown(e) {
  if (state.modal || e.defaultPrevented) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const typing = isTyping(document.activeElement);
  if (typing) return;
  // Saisie d'un numéro en mode spectacle : chiffres puis Entrée.
  if (state.mode === 'show' && /^(Digit|Numpad)\d$/.test(e.code)) {
    setState({ gotoBuffer: (state.gotoBuffer || '') + e.code.slice(-1) });
    e.preventDefault();
    return;
  }
  if (state.gotoBuffer) {
    if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      showCmd('goto', Number(state.gotoBuffer));
      setState({ gotoBuffer: '' });
      e.preventDefault();
      return;
    }
    if (e.code === 'Escape' || e.code === 'Backspace') {
      setState({ gotoBuffer: e.code === 'Backspace' ? state.gotoBuffer.slice(0, -1) : '' });
      e.preventDefault();
      return;
    }
  }
  const keys = state.project.control.keys;
  for (const [action, codes] of Object.entries(keys)) {
    if (codes.includes(e.code)) {
      e.preventDefault();
      if (e.repeat) return;
      // « À revoir » : en édition, marque la sélection ; en régie, le surtitre à l'écran.
      if (action === 'review' && state.mode === 'edit') A.toggleReview(A.selectedIds());
      else showCmd(action);
      return;
    }
  }
  if (state.mode === 'edit') {
    if (e.code === 'Delete' || e.code === 'Backspace') {
      if (state.selection.size) {
        e.preventDefault();
        A.deleteCues();
      }
    } else if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
      const list = state.project.cues;
      const i = list.findIndex((c) => c.id === state.focus);
      const j = Math.max(0, Math.min(list.length - 1, i + (e.code === 'ArrowDown' ? 1 : -1)));
      if (list[j]) {
        e.preventDefault();
        A.select(list[j].id, { extend: e.shiftKey });
        setState({ focusRequest: null });
      }
    } else if (e.code === 'Enter' && state.focus) {
      e.preventDefault();
      A.focusCell(state.focus, state.focusLang || state.project.referenceLanguage, 'end');
    }
  }
}

// --- Actions du menu ----------------------------------------------------------

async function exportAs(format) {
  if (format === 'srt') openModal('srt');
  else openModal('export', { format });
}

function nextAlert() {
  const p = state.project;
  const start = Math.max(0, p.cues.findIndex((c) => c.id === state.focus));
  for (let k = 1; k <= p.cues.length; k++) {
    const c = p.cues[(start + k) % p.cues.length];
    const a = analyzeCue(c, p);
    if (a) {
      A.focusCell(c.id, a.issues[0].lang, 'end');
      return;
    }
  }
  toast('Aucune alerte.', 'ok');
}

function onMenu({ action, arg }) {
  const editOnly = ['insert-title', 'insert-marker', 'duplicate', 'delete', 'split', 'merge', 'move-up', 'move-down', 'rebalance', 'resplit', 'find', 'next-alert'];
  if (state.mode === 'show' && editOnly.includes(action)) {
    toast('Passez en mode édition pour modifier le texte (⌘1 / Ctrl+1).', 'warn');
    return;
  }
  switch (action) {
    case 'undo':
      return undo();
    case 'redo':
      return redo();
    case 'find':
      return setState({ findOpen: !state.findOpen });
    case 'next-alert':
      return nextAlert();
    case 'insert-title':
      return A.insertTitle();
    case 'insert-marker':
      return A.insertMarker();
    case 'duplicate':
      return A.duplicateCues();
    case 'delete':
      return A.deleteCues();
    case 'split':
      return A.splitAtCaret();
    case 'merge':
      return A.mergeWithNext();
    case 'move-up':
      return A.moveCues(-1);
    case 'move-down':
      return A.moveCues(1);
    case 'italic':
      return A.toggleStyleTag('i');
    case 'bold':
      return A.toggleStyleTag('b');
    case 'rebalance':
      return A.rebalance();
    case 'resplit':
      return openModal('resplit');
    case 'import':
      return startImport();
    case 'export':
      return exportAs(arg);
    case 'settings':
      return openModal('settings', { tab: 'project' });
    case 'mode':
      return setState({ mode: arg, findOpen: false });
    case 'help':
      return openModal('help');
    case 'update':
      return openUpdate(true);
    default:
  }
}

// --- Composants ----------------------------------------------------------------

function TopBar({ s }) {
  const p = s.project;
  const name = s.filePath ? s.filePath.split(/[\\/]/).pop() : 'non enregistré';
  return (
    <header class="topbar">
      <div class="tb-start">
        <div class="brand" title={`Didascalia ${s.version || ''}`}>
          <img src="brand/didascalia-symbole-nuit.svg" alt="" />
          <span>didascalia</span>
        </div>
        <div class="tb-left">
          <div class="tb-title">{p.title}</div>
          <div class="tb-file">
            {name}
            {s.dirty && <span class="dirty" title="Modifications non enregistrées"> ●</span>}
          </div>
        </div>
      </div>
      <div class="mode-switch">
        <button class={s.mode === 'edit' ? 'on' : ''} onClick={() => setState({ mode: 'edit' })}>
          Édition
        </button>
        <button class={s.mode === 'show' ? 'on show' : ''} onClick={() => setState({ mode: 'show', findOpen: false })}>
          Spectacle
        </button>
      </div>
      <div class="tb-right">
        <button class="btn" onClick={startImport}>
          Importer
        </button>
        <div class="dropdown">
          <button class="btn">Exporter ▾</button>
          <div class="dropdown-menu">
            <button onClick={() => exportAs('pdf')}>PDF pour la régie…</button>
            <button onClick={() => exportAs('xlsx')}>Tableur Excel (.xlsx)…</button>
            <button onClick={() => exportAs('csv')}>CSV…</button>
            <button onClick={() => exportAs('txt')}>Texte (.txt)…</button>
            <button onClick={() => exportAs('srt')}>Sous-titres SRT (captation)…</button>
          </div>
        </div>
        <FontWarning s={s} />
        {s.show && s.show.mire && s.show.mire.length > 0 && (
          <button class="btn mire-on" onClick={() => window.api.invoke('mire:set', null)} title="La mire de réglage remplace le surtitre sur les sorties. Un GO l’arrête aussi.">
            ⚠ Mire affichée · Arrêter
          </button>
        )}
        <button class="btn" onClick={() => openModal('settings', { tab: 'project' })}>
          Réglages
        </button>
        <button
          class={`btn ${s.outputsVisible ? 'live-on' : 'primary'}`}
          onClick={() => window.api.invoke(s.outputsVisible ? 'outputs:hide' : 'outputs:show')}
          title={s.outputsVisible ? 'Le public voit les sorties. Cliquer pour les masquer.' : 'Afficher les sorties sur les écrans de diffusion'}
        >
          {s.outputsVisible ? '● Sorties affichées' : 'Afficher les sorties'}
        </button>
      </div>
    </header>
  );
}

function Toolbar({ s, alerts }) {
  const sel = A.selectedIds();
  const reviews = useMemo(() => s.project.cues.reduce((n, c) => n + (c.type === 'title' && c.review ? 1 : 0), 0), [s.project.cues]);
  return (
    <div class={`toolbar structure ${reviews > 0 ? 'has-review' : ''}`}>
      <button class="btn small" onClick={undo} disabled={!canUndo()} title="Annuler">
        ↶
      </button>
      <button class="btn small" onClick={redo} disabled={!canRedo()} title="Rétablir">
        ↷
      </button>
      <span class="sep" />
      <button class="btn small" onClick={() => A.insertTitle()} title="Insérer un surtitre sous la ligne active">
        + Surtitre
      </button>
      <button class="btn small" onClick={() => A.insertMarker()} title="Acte, scène ou indication (jamais affiché)">
        + Repère
      </button>
      <span class="sep" />
      <button class="btn small" onMouseDown={(e) => e.preventDefault()} onClick={A.splitAtCaret} title="Scinder au curseur">
        Scinder
      </button>
      <button class="btn small" onClick={() => A.mergeWithNext()} disabled={!s.focus} title="Fusionner avec le suivant">
        Fusionner
      </button>
      <button class="btn small" onClick={() => A.duplicateCues()} disabled={!sel.length}>
        Dupliquer
      </button>
      <button class="btn small" onClick={() => A.moveCues(-1)} disabled={!sel.length} title="Monter (Alt+↑)">
        ↑
      </button>
      <button class="btn small" onClick={() => A.moveCues(1)} disabled={!sel.length} title="Descendre (Alt+↓)">
        ↓
      </button>
      <button class="btn small danger" onClick={() => A.deleteCues()} disabled={!sel.length}>
        Supprimer
      </button>
      <span class="sep" />
      <button class="btn small" onClick={() => A.rebalance()} disabled={!sel.length} title="Répartir le texte sur des lignes équilibrées">
        Rééquilibrer
      </button>
      <button class="btn small" onClick={() => openModal('resplit')} disabled={!sel.length} title="Redécouper le texte sélectionné (une seule langue)">
        Redécouper…
      </button>
      <span class="sep" />
      <button class={`btn small ${s.findOpen ? 'on' : ''}`} onClick={() => setState({ findOpen: !s.findOpen })}>
        Rechercher
      </button>
      <button class={`btn small ${s.showNotes ? 'on' : ''}`} onClick={() => setState({ showNotes: !s.showNotes })}>
        Notes
      </button>
      <span class="spacer" />
      {reviews > 0 && (
        <button class="btn small review-nav" onClick={A.nextReview} title={`${reviews} surtitre${reviews > 1 ? 's' : ''} à revoir : aller au suivant`}>
          ⚑ {reviews}
          <span class="long-2"> à revoir</span>
        </button>
      )}
      <button
        class={`btn small ${alerts ? 'warn' : ''}`}
        onClick={nextAlert}
        title={alerts ? `${alerts} alerte${alerts > 1 ? 's' : ''} : aller à la suivante` : 'Aucune alerte'}
      >
        {alerts ? `⚠ ${alerts}` : '✓'}
        <span class="long">{alerts ? ` alerte${alerts > 1 ? 's' : ''}` : ' Aucune alerte'}</span>
      </button>
    </div>
  );
}

/** Valeur commune d'un champ sur plusieurs surtitres, ou '__mixed'. */
function commonOf(titles, k) {
  return titles.length && titles.every((c) => (c[k] || '') === (titles[0][k] || '')) ? titles[0][k] || '' : '__mixed';
}

const fmtDate = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('fr-CH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

/**
 * Ligne de mise en forme : tout ce qui se règle surtitre par surtitre, visible sans ouvrir de menu.
 * Mots (italique, gras, couleur) · cellule (couleur) · surtitre (personnage, mise en page, fond, transition, suivant auto, à revoir, désactivé).
 */
function FormatBar({ s }) {
  const p = s.project;
  const ids = A.selectedIds();
  const titles = ids.map((id) => p.cues.find((c) => c.id === id)).filter((c) => c && c.type === 'title');
  const lang = s.focusLang && p.languages.some((l) => l.id === s.focusLang) ? s.focusLang : p.referenceLanguage;
  const langObj = findById(p.languages, lang) || p.languages[0];
  const [pop, setPop] = useState(null); // { kind: 'words' | 'cell', anchor, cell }
  const none = !titles.length;
  const tids = titles.map((c) => c.id);
  const palette = p.palette || [];
  // Couleur de cellule commune (dans la langue active) pour la sélection
  const cellVals = titles.map((c) => (c.colors && c.colors[lang]) || '');
  const cellCommon = cellVals.length && cellVals.every((v) => v === cellVals[0]) ? cellVals[0] : cellVals.length ? '__mixed' : '';
  const cellHex = cellCommon && cellCommon !== '__mixed' ? resolveColor(cellCommon, palette) : null;
  // Couleur héritée sans couleur de cellule : personnage, sinon langue, sinon couleur générale
  const ch0 = titles[0] && titles[0].character ? findById(p.characters, titles[0].character) : null;
  const chHex = ch0 ? resolveColor(ch0.color, palette) : null;
  const lgHex = resolveColor(langObj.color, palette);
  const inheritedHex = chHex || lgHex || p.style.color;
  const inheritedSrc = chHex ? `personnage ${ch0.name}` : lgHex ? `langue ${langObj.name}` : 'couleur générale';
  const cellLabel = none ? '—' : cellCommon === '__mixed' ? 'Plusieurs' : cellCommon ? (normalizeHex(cellCommon) ? cellCommon.toUpperCase() : cellCommon) : 'Par défaut';
  // Taille de cellule commune (dans la langue active), en %
  const sizeVals = titles.map((c) => String((c.sizes && c.sizes[lang]) || 100));
  const sizeV = !sizeVals.length ? '100' : sizeVals.every((v) => v === sizeVals[0]) ? sizeVals[0] : '__mixed';
  const sizeOptions = [...CELL_SIZES];
  if (sizeV !== '__mixed' && !sizeOptions.includes(Number(sizeV))) sizeOptions.push(Number(sizeV));
  sizeOptions.sort((a, b) => a - b);
  const allReview = titles.length > 0 && titles.every((c) => c.review);
  const allCut = titles.length > 0 && titles.every((c) => c.cut);
  const keep = (e) => e.preventDefault(); // garde le curseur et la sélection dans le texte
  // Couleur actuelle des mots sélectionnés (si elle est la même pour tous)
  const wordsCue = pop && pop.cell ? p.cues.find((c) => c.id === pop.cell.id) : null;
  const wordsColor = wordsCue ? colorAt(wordsCue.texts[pop.cell.lang] || '', pop.cell.start, pop.cell.end) : undefined;

  const charV = commonOf(titles, 'character');
  const layV = commonOf(titles, 'layout');
  const bgV = commonOf(titles, 'bg');
  const defBg = (findById(p.backgrounds, p.defaultBackground) || {}).name;
  return (
    <div class="toolbar formatbar">
      <div class="fb-field">
        <span class="fb-cap">Mots</span>
        <span class="fb-ctl">
          <button class="btn small" onMouseDown={keep} onClick={() => A.toggleStyleTag('i')} title="Italique (mots sélectionnés)">
            <i class="glyph-i">I</i>
          </button>
          <button class="btn small" onMouseDown={keep} onClick={() => A.toggleStyleTag('b')} title="Gras (mots sélectionnés)">
            <b>G</b>
          </button>
          <button
            class={`btn small fb-color ${pop && pop.kind === 'words' ? 'on' : ''}`}
            onMouseDown={(e) => {
              keep(e);
              setPop({ kind: 'words', anchor: e.currentTarget.getBoundingClientRect(), cell: A.currentCell() });
            }}
            title="Couleur des mots sélectionnés"
          >
            <span class="glyph-a">A</span>
            <span class="caret">▾</span>
          </button>
        </span>
      </div>
      <span class="sep" />
      <div class="fb-field">
        <span class="fb-cap" title={`La couleur et la taille de cellule s’appliquent au texte en ${langObj.name} des surtitres sélectionnés`}>
          Cellule · {langObj.name}
        </span>
        <span class="fb-ctl">
          <button
            class={`btn small fb-color ${pop && pop.kind === 'cell' ? 'on' : ''}`}
            disabled={none}
            onMouseDown={(e) => {
              keep(e);
              if (!none) setPop({ kind: 'cell', anchor: e.currentTarget.getBoundingClientRect() });
            }}
            title={`Couleur de la cellule (${langObj.name}) pour la sélection`}
          >
            <Swatch hex={none || cellCommon === '__mixed' ? null : cellHex || inheritedHex} />
            <span class="fb-color-name">{cellLabel}</span>
            <span class="caret">▾</span>
          </button>
          <select
            class={`fb-select fb-size ${sizeV !== '100' && sizeV !== '__mixed' ? 'set' : ''}`}
            disabled={none}
            value={sizeV}
            title={`Taille de la cellule (${langObj.name}), en % de la taille de la langue : à garder pour les exceptions`}
            onChange={(e) => e.target.value !== '__mixed' && A.setCellSize(tids, lang, Number(e.target.value))}
          >
            {sizeV === '__mixed' && <option value="__mixed">Plusieurs</option>}
            {sizeOptions.map((n) => (
              <option value={String(n)} key={n}>
                {n} %
              </option>
            ))}
          </select>
        </span>
      </div>
      <span class="sep" />
      <label class="fb-field">
        <span class="fb-cap">Personnage</span>
        <select class="fb-select" disabled={none} value={charV} onChange={(e) => A.setCueFields(tids, { character: e.target.value || null })}>
          {charV === '__mixed' && <option value="__mixed">Plusieurs</option>}
          <option value="">—</option>
          {p.characters.map((c) => (
            <option value={c.id} key={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label class="fb-field">
        <span class="fb-cap">Mise en page</span>
        <select class="fb-select" disabled={none} value={layV} onChange={(e) => A.setCueFields(tids, { layout: e.target.value || null })}>
          {layV === '__mixed' && <option value="__mixed">Plusieurs</option>}
          <option value="">Par défaut</option>
          {p.layouts.map((l) => (
            <option value={l.id} key={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
      <label class="fb-field">
        <span class="fb-cap">Fond</span>
        <select
          class="fb-select"
          disabled={none}
          value={bgV}
          title={`Fond par défaut du spectacle : ${defBg}`}
          onChange={(e) => A.setCueFields(tids, { bg: e.target.value || null })}
        >
          {bgV === '__mixed' && <option value="__mixed">Plusieurs</option>}
          <option value="">Par défaut</option>
          {p.backgrounds.map((b) => (
            <option value={b.id} key={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </label>
      <TransitionFields s={s} ids={tids} titles={titles} />
      <span class="sep" />
      <button
        class={`btn small ${allReview ? 'on' : ''}`}
        disabled={none}
        onClick={() => A.toggleReview(tids)}
        title="À revoir : à reprendre après le filage (touche R en régie, ou OSC /didascalia/revoir)"
      >
        ⚑<span class="fb-word"> À revoir</span>
      </button>
      <button class={`btn small ${allCut ? 'on' : ''}`} disabled={none} onClick={() => A.toggleCut(tids)} title="Désactivé : le GO passe par-dessus, le numéro est gardé. Le PDF le montre barré.">
        ⊘<span class="fb-word"> Désactivé</span>
      </button>
      {titles.length > 1 && (
        <button class="btn small" onClick={openDurations} title="Reprendre les durées des tops faits pendant un REC">
          Durées depuis un REC…
        </button>
      )}
      {pop && (
        <Popover anchor={pop.anchor} onClose={() => setPop(null)}>
          {pop.kind === 'words' ? (
            <>
              <div class="pop-title">Couleur des mots</div>
              {pop.cell && pop.cell.end > pop.cell.start ? (
                <ColorList
                  palette={palette}
                  value={wordsColor || undefined}
                  noneLabel="Retirer la couleur des mots"
                  hint="Les mots en couleur passent devant la couleur de la cellule, du personnage et de la langue."
                  onPick={(v) => {
                    A.colorWords(pop.cell, v);
                    setPop(null);
                  }}
                />
              ) : (
                <p class="cl-hint">Sélectionnez d’abord des mots dans le texte d’un surtitre, puis choisissez leur couleur ici (ou avec un clic droit).</p>
              )}
            </>
          ) : (
            <>
              <div class="pop-title">
                Couleur de la cellule · {langObj.name}
                {titles.length > 1 ? ` · ${titles.length} surtitres` : ''}
              </div>
              <ColorList
                palette={palette}
                value={cellCommon === '__mixed' ? undefined : cellCommon || null}
                noneLabel={`Par défaut (${inheritedSrc})`}
                noneHex={inheritedHex}
                hint="Une couleur de cellule passe devant celle du personnage et de la langue ; les mots en couleur passent devant elle."
                onPick={(v) => {
                  A.setCellColor(tids, lang, v);
                  setPop(null);
                }}
              />
            </>
          )}
        </Popover>
      )}
    </div>
  );
}

/** Panneau de droite : aperçu, état du surtitre, note et alertes. Les réglages sont dans la ligne de mise en forme. */
function Sidebar({ s }) {
  const p = s.project;
  const ids = A.selectedIds();
  const cue = ids.length === 1 ? p.cues.find((c) => c.id === ids[0]) : null;
  const outputId = s.previewOutput && findById(p.outputs, s.previewOutput) ? s.previewOutput : p.outputs[0].id;
  const numbers = useMemo(() => numberTitles(p.cues), [p.cues]);
  const titles = ids.map((id) => p.cues.find((c) => c.id === id)).filter((c) => c && c.type === 'title');
  const alerts = cue ? analyzeCue(cue, p) : null;
  return (
    <aside class="sidebar">
      <div class="sb-section">
        <div class="sb-head">
          <span>Aperçu</span>
          {p.outputs.length > 1 && (
            <select value={outputId} onChange={(e) => setState({ previewOutput: e.target.value })}>
              {p.outputs.map((o) => (
                <option value={o.id} key={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          )}
        </div>
        <Preview config={p} state={{ cue: cue && cue.type === 'title' ? cue : null, blackout: false }} outputId={outputId} className="sb-preview" />
      </div>
      {titles.length > 0 && (
        <div class="sb-section">
          <div class="sb-head">
            <span>{titles.length === 1 ? `Surtitre n° ${numbers.get(titles[0].id)}` : `${titles.length} surtitres sélectionnés`}</span>
            {titles.length === 1 && (
              <button class="btn small" onClick={() => showCmd('gotoId', titles[0].id)} title="Afficher ce surtitre sur les sorties">
                Envoyer en direct
              </button>
            )}
          </div>
          {titles.length === 1 && titles[0].review && (
            <div class="sb-state review">
              <span>
                ⚑ À revoir — marqué {titles[0].review.source === 'spectacle' ? 'pendant le spectacle' : 'en édition'}
                {fmtDate(titles[0].review.at) ? `, ${fmtDate(titles[0].review.at)}` : ''}
              </span>
              <button class="link" onClick={() => A.toggleReview([titles[0].id])}>
                C’est revu
              </button>
            </div>
          )}
          {titles.length === 1 && titles[0].cut && (
            <div class="sb-state cut">
              <span>Désactivé — le GO passe par-dessus, le n° {numbers.get(titles[0].id)} est gardé.</span>
              <button class="link" onClick={() => A.toggleCut([titles[0].id])}>
                Réactiver
              </button>
            </div>
          )}
          {titles.length === 1 && (
            <label class="sb-field col">
              <span>Note (jamais diffusée)</span>
              <textarea rows={3} value={titles[0].note} onInput={(e) => A.setNote(titles[0].id, e.target.value)} />
            </label>
          )}
          {titles.length === 1 && <OscCueSection cue={titles[0]} project={p} />}
          {alerts && (
            <ul class="sb-alerts">
              {alerts.issues.map((i, k) => (
                <li key={k} class={i.kind}>
                  {i.text}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {cue && cue.type === 'marker' && (
        <div class="sb-section">
          <p class="hint">Les repères structurent le texte (actes, scènes, indications de jeu). Ils apparaissent dans la régie et le PDF, jamais à l’écran.</p>
        </div>
      )}
      <div class="sb-section sb-tips">
        <div class="hint">
          <b>Astuces</b> — Entrée dans un texte : nouvelle ligne à l’écran. {state.platform === 'darwin' ? '⌘' : 'Ctrl'}+Entrée : scinder. Clic droit dans
          un texte : orthographe, couleurs, à revoir, désactivé. Double-clic sur un numéro : envoyer en direct. Échap : quitter le texte pour piloter au clavier.
        </div>
      </div>
    </aside>
  );
}

function Transport({ s }) {
  const sh = s.show;
  const p = s.project;
  const ref = p.referenceLanguage;
  return (
    <footer class="transport">
      <button class="btn" onClick={() => showCmd('back')} title="Précédent">
        ◀
      </button>
      <button class={`btn black-btn ${sh.blackout ? 'on' : ''}`} onClick={() => showCmd('black')}>
        {sh.blackout ? 'Rétablir' : 'Noir'}
      </button>
      <button class="btn go-small" onClick={() => showCmd('go')}>
        GO ▶
      </button>
      <div class="tr-live" onClick={() => sh.currentId && A.focusCell(sh.currentId, ref, 'end')} title="Aller à la ligne en direct">
        {onAir(s) ? <span class="onair-pill">En direct</span> : <span class="tr-label">En cours</span>}
        <b>{sh.number ? `n° ${sh.number}` : '—'}</b>
        <span class="tr-total">/ {sh.total}</span>
        {sh.blackout && <span class="black-pill">NOIR</span>}
        <span class="tr-text">{sh.cue ? stripMarkup(sh.cue.texts[ref] || '').replace(/\n/g, ' / ') : ''}</span>
      </div>
      <RecButton s={s} />
      <StatusLights s={s} compact />
      <button
        class={`btn small ${s.outputsVisible ? 'live-on' : ''}`}
        onClick={() => window.api.invoke(s.outputsVisible ? 'outputs:hide' : 'outputs:show')}
        title={s.outputsVisible ? 'Sorties affichées : cliquer pour les masquer' : 'Sorties masquées : cliquer pour les afficher'}
      >
        {s.outputsVisible ? 'Sorties ●' : 'Sorties ○'}
      </button>
    </footer>
  );
}

function Toasts({ s }) {
  return (
    <div class="toasts">
      {s.toasts.map((t) => (
        <div class={`toast ${t.kind}`} key={t.id} onClick={() => setState({ toasts: state.toasts.filter((x) => x.id !== t.id) })}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

function Modals({ s }) {
  const m = s.modal;
  if (!m) return null;
  if (m.type === 'settings') return <SettingsModal s={s} tab={m.tab} />;
  if (m.type === 'import') return <ImportModal s={s} data={m.data} />;
  if (m.type === 'glypheo') return <GlypheoModal data={m.data} />;
  if (m.type === 'update') return <UpdateModal s={s} />;
  if (m.type === 'export') return <ExportModal s={s} format={m.format} />;
  if (m.type === 'help') return <HelpModal />;
  if (m.type === 'quickedit') return <QuickEditModal s={s} id={m.id} />;
  if (m.type === 'resplit') return <ResplitModal s={s} />;
  if (m.type === 'srt') return <SrtModal s={s} />;
  if (m.type === 'durations') return <DurationsModal s={s} ids={m.ids} />;
  if (m.type === 'color') return <ColorModal kind={m.kind} cell={m.cell} ids={m.ids} />;
  return null;
}

function FontWarning({ s }) {
  const f = useMemo(() => fontStatus(s.project), [s.project.style.fontFamily, s.project.fonts]);
  if (f.ok) return null;
  return (
    <button class="btn warn" onClick={() => openModal('settings', { tab: 'text' })} title={`L’écran utilise « ${f.used} » à la place.`}>
      ⚠ Police « {f.name} » absente
    </button>
  );
}

/** Transition d'arrivée et enchaînement automatique des surtitres sélectionnés (ligne de mise en forme). */
function TransitionFields({ s, ids, titles }) {
  const p = s.project;
  const none = !titles.length;
  const key = (c) => (c.transition ? `${c.transition.type}:${c.transition.ms}` : '');
  const same = titles.every((c) => key(c) === key(titles[0]));
  const tr = same && titles.length ? titles[0].transition : undefined;
  const sameAuto = titles.every((c) => (c.autoNext || null) === (titles[0].autoNext || null));
  const auto = sameAuto && titles.length ? titles[0].autoNext : undefined;
  const def = { type: p.style.transition, ms: p.style.fadeMs };
  const defShort = { cut: 'cut', fade: 'fondu', dip: 'fondu noir' }[def.type] || 'cut';
  const setTr = (t) => A.setCueFields(ids, { transition: t });
  return (
    <>
      <label class="fb-field" title={`Transition d’arrivée de ce surtitre. Par défaut du spectacle : ${transitionLabel(def).toLowerCase() || 'cut'}`}>
        <span class="fb-cap">Transition</span>
        <span class="fb-ctl">
          <select
            class="fb-select"
            disabled={none}
            value={same ? (tr ? tr.type : '') : '__mixed'}
            onChange={(e) => {
              const v = e.target.value;
              if (v === '__mixed') return;
              setTr(v ? { type: v, ms: tr && tr.ms ? tr.ms : v === 'cut' ? 0 : Math.max(400, p.style.fadeMs) } : null);
            }}
          >
            {!same && <option value="__mixed">Plusieurs</option>}
            <option value="">Par défaut ({defShort})</option>
            {TRANSITIONS.map((t) => (
              <option value={t.id} key={t.id}>
                {t.label}
              </option>
            ))}
          </select>
          {tr && tr.type !== 'cut' && (
            <NumberInput value={tr.ms / 1000} min={0} max={20} step={0.1} width={42} suffix="s" onChange={(v) => setTr({ ...tr, ms: Math.round(v * 1000) })} />
          )}
        </span>
      </label>
      <label class="fb-field" title="Suivant automatique : passe seul au surtitre suivant après ce délai (vide = manuel)">
        <span class="fb-cap">Suivant auto</span>
        <span class="fb-ctl">
          <NumberInput
            value={auto === undefined ? '' : auto || ''}
            min={0}
            max={600}
            step={0.5}
            width={44}
            suffix="s"
            disabled={none}
            onChange={(v) => A.setCueFields(ids, { autoNext: v > 0 ? Math.round(v * 10) / 10 : null })}
          />
        </span>
      </label>
    </>
  );
}

/** Couleur libre (« Autre couleur… » du clic droit) pour des mots ou une cellule. */
function ColorModal({ kind, cell, ids }) {
  const [hex, setHex] = useState('#ffd166');
  const apply = () => {
    if (kind === 'words') A.colorWords(cell, hex);
    else A.setCellColor(ids || [cell.id], cell.lang, hex);
    closeModal();
  };
  return (
    <Modal
      title={kind === 'words' ? 'Couleur des mots' : 'Couleur de la cellule'}
      onClose={closeModal}
      footer={
        <>
          <button class="btn" onClick={closeModal}>
            Annuler
          </button>
          <button class="btn primary" onClick={apply}>
            Appliquer
          </button>
        </>
      }
    >
      <Field label="Couleur">
        <ColorInput value={hex} onChange={setHex} />
      </Field>
      <p class="hint">Pour réutiliser une couleur dans tout le spectacle, ajoutez-la à la palette (Réglages › Texte) : changer la palette change ensuite tous ses usages.</p>
    </Modal>
  );
}

export function App() {
  const s = useStore();
  useEffect(() => {
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keydown', onUndoKeys, true);
    // Après un clic de souris, un bouton ou une liste ne garde pas le focus : la barre d'espace
    // doit rester le GO, pas « recliquer » le dernier bouton ni ouvrir une liste.
    const onClick = (e) => {
      const b = e.target.closest && e.target.closest('button');
      if (b && e.detail > 0 && !b.closest('.modal')) b.blur();
    };
    const onChange = (e) => {
      if (e.target.tagName === 'SELECT' && !e.target.closest('.modal') && !e.target.closest('.grid') && !e.target.closest('.sidebar')) e.target.blur();
    };
    document.addEventListener('click', onClick);
    document.addEventListener('change', onChange);
    const offs = [
      window.api.on('menu', onMenu),
      window.api.on('show:state', (show) => setState({ show })),
      window.api.on('control:status', (status) => setState({ status })),
      window.api.on('outputs:state', ({ visible, windows }) => setState({ outputsVisible: visible, outputWindows: windows || [] })),
      window.api.on('displays:changed', (displays) => setState({ displays })),
      window.api.on('project:status', ({ filePath, dirty }) => setState({ filePath, dirty })),
      window.api.on('project:loaded', (init) => loadInit(init)),
      window.api.on('glypheo:show', (data) => setState({ modal: { type: 'glypheo', data } })),
      initUpdates(),
      window.api.on('rec:status', (rec) => setState({ rec })),
      window.api.on('review:mark', ({ cueId, at }) => {
        if (!cueId) return toast('Aucun surtitre en cours : rien à marquer « à revoir ».', 'warn');
        const n = A.markReview(cueId, at);
        if (n) toast(`⚑ N° ${n} marqué « à revoir ».`, 'ok', 2500);
      }),
      window.api.on('ctx:action', ({ action, arg, cell }) => A.contextAction(action, arg, cell)),
      window.api.on('rec:finished', (rec) => {
        const n = addRecordings([rec]);
        const shows = rec.events.filter((e) => e.kind === 'show').length;
        toast(
          n
            ? `Enregistrement terminé : ${shows} tops sur ${durationText(rec.durationMs)}. Il est rangé dans le projet (Exporter › Sous-titres SRT). Pensez à enregistrer.`
            : 'Enregistrement terminé.',
          'ok',
          9000,
        );
      }),
      window.api.on('midi:learned', ({ action, binding }) => {
        setState({ midiLearning: null });
        const p = state.project;
        commit({ ...p, control: { ...p.control, midi: { ...p.control.midi, [action]: binding } } });
        const label = (CONTROL_ACTIONS.find((a) => a.id === action) || {}).label || action;
        toast(`MIDI appris pour « ${label} ».`, 'ok');
      }),
    ];
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keydown', onUndoKeys, true);
      document.removeEventListener('click', onClick);
      document.removeEventListener('change', onChange);
      offs.forEach((off) => off());
    };
  }, []);

  if (!s.ready) return <div class="loading">Chargement…</div>;
  const alerts = s.mode === 'edit' ? countAlerts(s.project) : 0;
  return (
    <div class={`app mode-${s.mode} ${onAir(s) ? 'on-air' : ''}`}>
      <TopBar s={s} />
      <UpdateBanner s={s} />
      {s.mode === 'edit' ? (
        <div class="edit-view">
          <div class="edit-main">
            <div class="toolbars">
              <Toolbar s={s} alerts={alerts} />
              <FormatBar s={s} />
            </div>
            {s.findOpen && <FindPanel s={s} />}
            <Grid s={s} />
            <Transport s={s} />
          </div>
          <Sidebar s={s} />
        </div>
      ) : (
        <ShowView s={s} />
      )}
      <Modals s={s} />
      <Toasts s={s} />
    </div>
  );
}

export function loadInit(init) {
  resetHistory();
  const first = init.project.cues[0];
  setState({
    ready: true,
    project: init.project,
    filePath: init.filePath,
    dirty: init.dirty,
    show: init.show,
    outputsVisible: init.outputsVisible,
    outputWindows: init.outputWindows || [],
    status: init.status,
    platform: init.platform,
    version: init.version,
    selection: new Set(first ? [first.id] : []),
    anchor: first ? first.id : null,
    focus: first ? first.id : null,
    focusLang: init.project.referenceLanguage,
    modal: null,
    findOpen: false,
    rec: init.rec || { recording: false },
  });
  if (init.notice) toast(init.notice, 'warn', 12000);
  // Enregistrements REC terminés mais pas encore rangés dans ce projet (après un plantage, par exemple).
  const added = addRecordings(init.pendingRecordings || []);
  if (added) toast(`${added} enregistrement(s) REC ajouté(s) au projet. Pensez à enregistrer.`, 'ok', 8000);
  // Police absente sur cet ordinateur : on prévient tout de suite.
  setTimeout(() => {
    const f = fontStatus(state.project);
    if (!f.ok) toast(`La police « ${f.name} » n’est pas installée sur cet ordinateur : l’écran utilise « ${f.used} ». Réglages › Texte pour l’intégrer au projet.`, 'warn', 15000);
  }, 300);
  bump();
}

