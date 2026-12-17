// Enregistrement des tops (REC) : note le moment exact de chaque surtitre affiché,
// de chaque noir et de chaque retour au début, pour produire un SRT de captation.
// L'enregistrement en cours est écrit sur le disque toutes les secondes : un plantage
// ne fait perdre au plus que la dernière seconde.

import fs from 'node:fs';
import path from 'node:path';

const pad = (n) => String(n).padStart(2, '0');

export class Recorder {
  constructor({ dir, onChange }) {
    this.dir = dir;
    this.onChange = onChange || (() => {});
    this.rec = null;
    this.hr0 = 0n;
    this.lastKey = null;
    this.writeTimer = null;
    fs.mkdirSync(dir, { recursive: true });
    this.liveFile = path.join(dir, 'en-cours.json');
    this.pendingFile = path.join(dir, 'a-integrer.json');
    this.pending = this.readJson(this.pendingFile, []);
  }

  readJson(file, fallback) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return fallback;
    }
  }

  isRecording() {
    return !!this.rec;
  }

  status() {
    return this.rec
      ? { recording: true, startEpoch: this.rec.startEpoch, count: this.rec.events.filter((e) => e.kind === 'show').length }
      : { recording: false };
  }

  elapsed() {
    return Number((process.hrtime.bigint() - this.hr0) / 1000000n);
  }

  start(project) {
    if (this.rec) return false;
    const now = Date.now();
    const d = new Date(now);
    this.hr0 = process.hrtime.bigint();
    this.lastKey = null;
    this.rec = {
      id: `rec${now.toString(36)}`,
      projectId: project.id,
      name: `REC ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`,
      startedAt: d.toISOString(),
      startEpoch: now,
      durationMs: 0,
      events: [],
    };
    this.writeLive();
    this.onChange(this.status());
    return true;
  }

  /** Appelé à chaque changement d'état du spectacle. */
  record(snap) {
    if (!this.rec) return;
    const kind = snap.blackout ? 'black' : snap.cue ? 'show' : 'clear';
    const key = `${kind}|${snap.cue ? snap.cue.id : ''}`;
    if (key === this.lastKey) return; // une correction de texte en direct ne crée pas de nouveau top
    this.lastKey = key;
    this.rec.events.push({
      t: this.elapsed(),
      kind,
      cueId: snap.cue ? snap.cue.id : null,
      number: snap.number ?? null,
      texts: kind === 'show' ? { ...snap.cue.texts } : null,
    });
    this.scheduleWrite();
    this.onChange(this.status());
  }

  scheduleWrite() {
    if (this.writeTimer) return;
    this.writeTimer = setTimeout(() => {
      this.writeTimer = null;
      this.writeLive();
    }, 1000);
  }

  writeLive() {
    if (!this.rec) return;
    try {
      fs.writeFileSync(this.liveFile + '.tmp', JSON.stringify({ ...this.rec, durationMs: this.elapsed() }));
      fs.renameSync(this.liveFile + '.tmp', this.liveFile);
    } catch (e) {
      console.error('REC', e);
    }
  }

  finish(rec) {
    const name = `${rec.name.replace(/[:/\\]/g, '-')}.json`;
    try {
      fs.writeFileSync(path.join(this.dir, name), JSON.stringify(rec));
    } catch (e) {
      console.error('REC', e);
    }
    this.pending.push(rec);
    this.savePending();
    try {
      fs.unlinkSync(this.liveFile);
    } catch {}
  }

  stop() {
    if (!this.rec) return null;
    clearTimeout(this.writeTimer);
    this.writeTimer = null;
    const rec = this.rec;
    rec.durationMs = this.elapsed();
    rec.events.push({ t: rec.durationMs, kind: 'end', cueId: null, number: null, texts: null });
    this.rec = null;
    this.finish(rec);
    this.onChange(this.status());
    return rec;
  }

  /** Au démarrage : récupère un enregistrement interrompu par un plantage. */
  recoverCrashed() {
    const rec = this.readJson(this.liveFile, null);
    if (!rec || !Array.isArray(rec.events)) return null;
    const last = rec.events.length ? rec.events[rec.events.length - 1].t : 0;
    rec.durationMs = Math.max(rec.durationMs || 0, last);
    rec.name = `${rec.name} (interrompu)`;
    rec.events.push({ t: rec.durationMs, kind: 'end', cueId: null, number: null, texts: null });
    this.finish(rec);
    return rec;
  }

  savePending() {
    try {
      fs.writeFileSync(this.pendingFile, JSON.stringify(this.pending));
    } catch {}
  }

  /** Enregistrements terminés pas encore rangés dans leur projet. */
  pendingFor(projectId) {
    return this.pending.filter((r) => r.projectId === projectId);
  }

  ack(id) {
    this.pending = this.pending.filter((r) => r.id !== id);
    this.savePending();
  }
}
