// État de l'interface, historique (annuler / rétablir) et synchronisation avec le processus principal.

import { useEffect, useReducer } from 'preact/hooks';

export const state = {
  ready: false,
  project: null,
  filePath: null,
  dirty: false,
  mode: 'edit', // 'edit' | 'show'
  selection: new Set(),
  anchor: null,
  focus: null, // id du surtitre actif
  focusLang: null,
  show: { currentId: null, number: null, total: 0, blackout: false, layoutId: null, bgId: null, cue: null, nextId: null, next: null },
  outputsVisible: false,
  outputWindows: [], // fenêtres de sortie réellement ouvertes : { outputId, displayId }
  showAll: true, // mode Spectacle, plusieurs sorties : toutes les sorties côte à côte (sinon une seule, agrandie)
  status: { osc: {}, remote: {}, midi: { devices: [] } },
  displays: [],
  modal: null, // { type, ... }
  findOpen: false,
  focusRequest: null, // { id, lang, caret: 'start' | 'end' | number, sel: [a, b] }
  toasts: [],
  showNotes: false,
  previewOutput: null,
  rec: { recording: false },
  update: null, // état des mises à jour (processus principal)
  gotoBuffer: '',
  platform: 'darwin',
};

const listeners = new Set();
let scheduled = false;
export function bump() {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    for (const fn of listeners) fn();
  });
}
export function setState(patch) {
  Object.assign(state, patch);
  bump();
}
export function useStore() {
  const [, force] = useReducer((x) => x + 1, 0);
  useEffect(() => {
    listeners.add(force);
    return () => listeners.delete(force);
  }, []);
  return state;
}

// --- Historique et synchronisation ------------------------------------------

const history = { past: [], future: [], lastKey: null, lastTime: 0 };
const LIMIT = 300;

export function resetHistory() {
  history.past = [];
  history.future = [];
  history.lastKey = null;
}

export function canUndo() {
  return history.past.length > 0;
}
export function canRedo() {
  return history.future.length > 0;
}

/**
 * Applique un nouveau projet. coalesce : clé qui regroupe les frappes successives
 * dans une seule étape d'annulation (même cellule, moins de 1,5 s d'écart).
 */
export function commit(next, { coalesce = null } = {}) {
  const prev = state.project;
  if (next === prev) return;
  const now = Date.now();
  if (!(coalesce && coalesce === history.lastKey && now - history.lastTime < 1500)) {
    history.past.push(prev);
    if (history.past.length > LIMIT) history.past.shift();
  }
  history.future = [];
  history.lastKey = coalesce;
  history.lastTime = now;
  state.project = next;
  syncDiff(prev, next);
  bump();
}

export function undo() {
  if (!history.past.length) return;
  history.future.push(state.project);
  state.project = history.past.pop();
  history.lastKey = null;
  window.api.send('project:sync', { kind: 'full', project: state.project });
  bump();
}

export function redo() {
  if (!history.future.length) return;
  history.past.push(state.project);
  state.project = history.future.pop();
  history.lastKey = null;
  window.api.send('project:sync', { kind: 'full', project: state.project });
  bump();
}

function syncDiff(prev, next) {
  if (prev.cues !== next.cues) {
    let sent = false;
    if (prev.cues.length === next.cues.length) {
      let changed = -1;
      let count = 0;
      for (let i = 0; i < next.cues.length; i++) {
        if (prev.cues[i] !== next.cues[i]) {
          changed = i;
          if (++count > 1) break;
        }
      }
      if (count === 1 && prev.cues[changed].id === next.cues[changed].id) {
        window.api.send('project:sync', { kind: 'cue', cue: next.cues[changed] });
        sent = true;
      }
    }
    if (!sent) window.api.send('project:sync', { kind: 'cues', cues: next.cues });
  }
  const patch = {};
  let any = false;
  for (const k of Object.keys(next)) {
    if (k !== 'cues' && prev[k] !== next[k]) {
      patch[k] = next[k];
      any = true;
    }
  }
  if (any) window.api.send('project:sync', { kind: 'meta', patch });
}

/** Modifie le projet avec une fonction p => nouveau p. */
export function update(fn, opts) {
  commit(fn(state.project), opts);
}

// --- Messages ---------------------------------------------------------------

let toastId = 0;
export function toast(text, kind = 'info', ms = 4000) {
  const id = ++toastId;
  setState({ toasts: [...state.toasts, { id, text, kind }] });
  if (ms) setTimeout(() => setState({ toasts: state.toasts.filter((t) => t.id !== id) }), ms);
}

export function openModal(type, extra = {}) {
  setState({ modal: { type, ...extra } });
}
export function closeModal() {
  setState({ modal: null });
}

export function showCmd(cmd, arg) {
  return window.api.invoke('show:cmd', cmd, arg);
}

/** Le public voit un surtitre : sorties affichées, pas au noir, un surtitre en cours. */
export const onAir = (s) => !!(s.outputsVisible && !s.show.blackout && s.show.currentId);
