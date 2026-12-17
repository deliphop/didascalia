// Moteur de spectacle : sait quel surtitre est affiché, gère GO / retour / noir,
// la mise en page et le fond en direct. Il vit dans le processus principal, si bien
// que les sorties continuent de fonctionner même si la fenêtre d'édition plante.

import { EventEmitter } from 'node:events';
import {
  nextPlayableIndex,
  prevPlayableIndex,
  titleIndexByNumber,
  numberTitles,
  titleCount,
  findByRef,
} from '../shared/model.js';

export class ShowEngine extends EventEmitter {
  constructor() {
    super();
    this.project = null;
    this.currentId = null;
    this.blackout = false;
    this.layoutId = null; // mise en page choisie en direct (null = celle du projet)
    this.bgId = null; // fond forcé en direct (null = automatique)
    this.lastIndex = -1;
    this.displayed = null; // copie du surtitre affiché (reste visible si on le supprime pendant le spectacle)
    this.autoTimer = null; // enchaînement automatique en attente
    this.autoAt = null; // heure prévue du passage automatique (ms depuis 1970)
    this.autoMs = 0;
    this.indexById = new Map();
    this.numbers = new Map();
    this.cause = null; // action de la régie qui a produit le prochain état (go, auto, back, goto, first, black, restore)
  }

  setProject(project, { reset = false } = {}) {
    this.project = project;
    this.indexById = new Map(project.cues.map((c, i) => [c.id, i]));
    this.numbers = numberTitles(project.cues);
    if (reset) {
      this.currentId = null;
      this.blackout = false;
      this.layoutId = null;
      this.bgId = null;
      this.lastIndex = -1;
      this.displayed = null;
    } else {
      const idx = this.indexById.get(this.currentId);
      if (idx !== undefined) {
        this.lastIndex = idx;
        this.displayed = project.cues[idx];
      }
      if (this.layoutId && !project.layouts.some((l) => l.id === this.layoutId)) this.layoutId = null;
      if (this.bgId && !project.backgrounds.some((b) => b.id === this.bgId)) this.bgId = null;
    }
    this.emitState();
  }

  /** Position à partir de laquelle chercher le suivant / précédent. */
  position() {
    if (this.currentId === null) return -1;
    const idx = this.indexById.get(this.currentId);
    if (idx !== undefined) return idx;
    // Le surtitre affiché a été supprimé : on repart de l'endroit où il était.
    return this.lastIndex - 0.5;
  }

  setCurrentIndex(i) {
    const cues = this.project.cues;
    if (i < 0 || i >= cues.length || cues[i].type !== 'title') {
      this.currentId = null;
      this.displayed = null;
      this.lastIndex = -1;
    } else {
      this.currentId = cues[i].id;
      this.displayed = cues[i];
      this.lastIndex = i;
    }
  }

  // --- Enchaînement automatique ----------------------------------------------
  // Un surtitre qui a un délai « autoNext » passe seul au suivant. GO, Précédent, NOIR
  // ou tout saut annulent l'attente en cours ; seuls GO et les sauts en arment une nouvelle.

  clearAuto() {
    if (this.autoTimer) clearTimeout(this.autoTimer);
    this.autoTimer = null;
    this.autoAt = null;
    this.autoMs = 0;
  }

  armAuto() {
    this.clearAuto();
    const sec = this.displayed && !this.blackout ? Number(this.displayed.autoNext) : 0;
    if (!(sec > 0) || this.currentId === null) return;
    this.autoMs = Math.round(sec * 1000);
    this.autoAt = Date.now() + this.autoMs;
    this.autoTimer = setTimeout(() => {
      this.autoTimer = null;
      this.go('auto');
    }, this.autoMs);
  }

  /** cause : 'go' (GO de la régie) ou 'auto' (suivant automatique). Elle part avec l'état (pour l'envoi OSC). */
  go(cause = 'go') {
    if (!this.project) return;
    this.cause = cause === 'auto' ? 'auto' : 'go';
    this.clearAuto();
    const pos = this.position();
    // Les surtitres désactivés sont sautés (ils gardent leur numéro).
    const i = nextPlayableIndex(this.project.cues, Math.floor(pos));
    if (i >= 0) this.setCurrentIndex(i);
    this.blackout = false;
    if (i >= 0) this.armAuto();
    this.emitState();
  }

  back() {
    if (!this.project) return;
    this.cause = 'back';
    this.clearAuto();
    const pos = this.position();
    const i = prevPlayableIndex(this.project.cues, Math.ceil(pos));
    this.setCurrentIndex(i);
    this.blackout = false;
    this.emitState();
  }

  /** Aller à un numéro : demande explicite, elle est suivie même si le surtitre est désactivé (la régie l'indique). */
  gotoNumber(n) {
    if (!this.project) return false;
    const i = titleIndexByNumber(this.project.cues, Math.round(Number(n)));
    if (i < 0) return false;
    this.cause = 'goto';
    this.setCurrentIndex(i);
    this.blackout = false;
    this.armAuto();
    this.emitState();
    return true;
  }

  gotoId(id) {
    if (!this.project) return false;
    const i = this.indexById.get(id);
    if (i === undefined || this.project.cues[i].type !== 'title') return false;
    this.cause = 'goto';
    this.setCurrentIndex(i);
    this.blackout = false;
    this.armAuto();
    this.emitState();
    return true;
  }

  first() {
    this.cause = 'first';
    this.clearAuto();
    this.setCurrentIndex(-1);
    this.blackout = false;
    this.emitState();
  }

  black(on) {
    this.cause = 'black';
    this.clearAuto();
    this.blackout = on === undefined ? !this.blackout : !!on;
    this.emitState();
  }

  setLayout(ref) {
    if (!this.project) return false;
    if (ref === null || ref === '' || ref === 0 || ref === '0') this.layoutId = null;
    else {
      const l = findByRef(this.project.layouts, ref);
      if (!l) return false;
      this.layoutId = l.id;
    }
    this.emitState();
    return true;
  }

  setBackground(ref) {
    if (!this.project) return false;
    if (ref === null || ref === '' || ref === 0 || ref === '0') this.bgId = null;
    else {
      const b = findByRef(this.project.backgrounds, ref);
      if (!b) return false;
      this.bgId = b.id;
    }
    this.emitState();
    return true;
  }

  /** Restaure une position après un redémarrage, en noir par sécurité. */
  restore(currentId) {
    if (!this.project || !this.indexById.has(currentId)) return false;
    this.cause = 'restore';
    this.setCurrentIndex(this.indexById.get(currentId));
    this.blackout = true;
    this.emitState();
    return true;
  }

  snapshot() {
    const cues = this.project ? this.project.cues : [];
    const pos = this.position();
    const nextIdx = this.project ? nextPlayableIndex(cues, Math.floor(pos)) : -1;
    const next = nextIdx >= 0 ? cues[nextIdx] : null;
    const cue = this.displayed;
    return {
      currentId: this.currentId,
      number: this.currentId ? this.numbers.get(this.currentId) ?? null : null,
      total: titleCount(cues),
      blackout: this.blackout,
      layoutId: this.layoutId,
      bgId: this.bgId,
      cue: cue
        ? {
            id: cue.id,
            texts: cue.texts,
            colors: cue.colors || {},
            character: cue.character,
            layout: cue.layout,
            bg: cue.bg,
            transition: cue.transition || null,
            autoNext: cue.autoNext || null,
            cut: !!cue.cut,
            sizes: cue.sizes || {},
          }
        : null,
      nextId: next ? next.id : null,
      nextNumber: next ? this.numbers.get(next.id) : null,
      next: next
        ? {
            id: next.id,
            texts: next.texts,
            colors: next.colors || {},
            sizes: next.sizes || {},
            character: next.character,
            transition: next.transition || null,
            autoNext: next.autoNext || null,
          }
        : null,
      autoAt: this.autoAt,
      autoMs: this.autoMs,
      cause: this.cause || 'update',
    };
  }

  /** Publie l'état. La cause (GO, Précédent…) ne vaut que pour cet envoi : une mise à jour du projet n'en a pas. */
  emitState() {
    const snap = this.snapshot();
    this.cause = null;
    this.emit('state', snap);
  }
}
