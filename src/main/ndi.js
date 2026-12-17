// Sortie NDI facultative. Chaque sortie réglée en « NDI » ou « Écran + NDI » est rendue
// dans une fenêtre invisible (rendu hors écran), et chaque image est envoyée en NDI.
// La bibliothèque NDI n'est chargée qu'au premier besoin : si elle manque ou ne se charge
// pas, Didascalia continue sans NDI et affiche la raison.
//
// NDI® est une marque déposée de Vizrt NDI AB — https://ndi.video

import { app, BrowserWindow } from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Chromium fournit des couleurs prémultipliées par l'alpha ; NDI attend des couleurs « droites ». */
export function unpremultiply(buf) {
  for (let i = 0; i < buf.length; i += 4) {
    const a = buf[i + 3];
    if (a === 0 || a === 255) continue;
    const f = 255 / a;
    buf[i] = Math.min(255, Math.round(buf[i] * f));
    buf[i + 1] = Math.min(255, Math.round(buf[i + 1] * f));
    buf[i + 2] = Math.min(255, Math.round(buf[i + 2] * f));
  }
  return buf;
}

export class NdiManager {
  constructor({ preload, htmlFile, onStatus }) {
    this.preload = preload;
    this.htmlFile = htmlFile;
    this.onStatus = onStatus || (() => {});
    this.lib = null;
    this.loading = null;
    this.loadError = '';
    this.entries = new Map(); // outputId -> entrée
    this.pollTimer = null;
  }

  /** Charge la bibliothèque NDI depuis le dossier décompressé de l'application. */
  async loadLib() {
    if (this.lib) return this.lib;
    if (this.loadError) return null;
    if (!this.loading) {
      this.loading = (async () => {
        try {
          const base = app.isPackaged ? path.join(process.resourcesPath, 'app.asar.unpacked') : app.getAppPath();
          const entry = path.join(base, 'node_modules', 'grandi', 'dist', 'index.mjs');
          const mod = await import(pathToFileURL(entry).href);
          const lib = mod.default || mod;
          if (lib.isSupportedCPU && !lib.isSupportedCPU()) throw new Error('processeur non pris en charge par NDI');
          if (lib.initialize) lib.initialize();
          this.lib = lib;
        } catch (e) {
          this.loadError = String((e && e.message) || e).split('\n')[0];
          console.error('NDI', e);
        }
        return this.lib;
      })();
    }
    return this.loading;
  }

  keyOf(o) {
    return JSON.stringify([this.sourceName(o), o.width, o.height, !!o.ndiAlpha, o.ndiFps]);
  }

  sourceName(o) {
    return (o.ndiName || '').trim() || `Didascalia - ${o.name}`;
  }

  /** Démarre ou arrête les émetteurs pour suivre le projet. visible = sorties affichées. */
  async sync(project, visible) {
    const wanted = visible ? project.outputs.filter((o) => o.send === 'ndi' || o.send === 'both') : [];
    const ids = new Set(wanted.map((o) => o.id));
    for (const [id, e] of [...this.entries]) {
      const o = wanted.find((x) => x.id === id);
      if (!ids.has(id) || !o || e.key !== this.keyOf(o)) this.stop(id);
    }
    if (!wanted.length) {
      this.emitStatus();
      return;
    }
    const lib = await this.loadLib();
    for (const o of wanted) {
      if (this.entries.has(o.id)) continue;
      if (!lib) {
        this.entries.set(o.id, { key: this.keyOf(o), name: this.sourceName(o), outputId: o.id, error: `NDI indisponible : ${this.loadError}`, dead: true });
        continue;
      }
      await this.start(lib, o);
    }
    this.startPolling();
    this.emitStatus();
  }

  async start(lib, o) {
    const entry = {
      key: this.keyOf(o),
      name: this.sourceName(o),
      outputId: o.id,
      running: true,
      frame: null,
      sender: null,
      win: null,
      error: '',
      connections: 0,
      frames: 0,
    };
    this.entries.set(o.id, entry);
    try {
      entry.sender = await lib.send({ name: entry.name, clockVideo: true, clockAudio: false });
    } catch (e) {
      entry.error = `Impossible de créer la source NDI : ${String(e.message || e)}`;
      entry.dead = true;
      return;
    }
    const fps = Number(o.ndiFps) || 25;
    const alpha = !!o.ndiAlpha;
    const win = new BrowserWindow({
      show: false,
      width: o.width,
      height: o.height,
      useContentSize: true,
      frame: false,
      transparent: alpha,
      enableLargerThanScreen: true,
      backgroundColor: alpha ? '#00000000' : '#000000',
      webPreferences: {
        offscreen: true,
        preload: this.preload,
        contextIsolation: true,
        sandbox: true,
        backgroundThrottling: false,
      },
    });
    entry.win = win;
    win.webContents.setFrameRate(fps);
    win.webContents.on('paint', (_e, _dirty, image) => {
      let img = image;
      const s = img.getSize();
      if (s.width !== o.width || s.height !== o.height) img = img.resize({ width: o.width, height: o.height, quality: 'good' });
      const buf = img.toBitmap();
      entry.frame = alpha ? unpremultiply(buf) : buf;
    });
    win.webContents.on('render-process-gone', () => {
      if (entry.running && !win.isDestroyed()) win.reload();
    });
    win.loadFile(this.htmlFile, { query: { output: o.id, ndi: '1', alpha: alpha ? '1' : '' } });

    // Boucle d'envoi : NDI cadence elle-même les images (clockVideo), la dernière image est renvoyée en continu.
    const frameMs = 1000 / fps;
    (async () => {
      while (entry.running) {
        const f = entry.frame;
        if (!f) {
          await new Promise((r) => setTimeout(r, frameMs));
          continue;
        }
        try {
          await entry.sender.video({
            xres: o.width,
            yres: o.height,
            frameRateN: fps * 1000,
            frameRateD: 1000,
            pictureAspectRatio: o.width / o.height,
            fourCC: alpha ? lib.FourCC.BGRA : lib.FourCC.BGRX,
            frameFormatType: lib.FrameType.Progressive,
            lineStrideBytes: o.width * 4,
            timecode: lib.TIMECODE_SYNTHESIZE,
            data: f,
          });
          entry.frames++;
        } catch (e) {
          entry.error = `Erreur d'envoi NDI : ${String(e.message || e)}`;
          this.emitStatus();
          await new Promise((r) => setTimeout(r, 1000));
        }
      }
    })();
  }

  stop(id) {
    const e = this.entries.get(id);
    if (!e) return;
    this.entries.delete(id);
    e.running = false;
    if (e.win && !e.win.isDestroyed()) e.win.destroy();
    // Laisse la boucle d'envoi se terminer avant de détruire l'émetteur.
    if (e.sender) setTimeout(() => e.sender.destroy(), 300);
  }

  stopAll() {
    for (const id of [...this.entries.keys()]) this.stop(id);
    this.emitStatus();
  }

  broadcast(channel, payload) {
    for (const e of this.entries.values()) if (e.win && !e.win.isDestroyed()) e.win.webContents.send(channel, payload);
  }

  startPolling() {
    if (this.pollTimer) return;
    this.pollTimer = setInterval(() => {
      if (!this.entries.size) {
        clearInterval(this.pollTimer);
        this.pollTimer = null;
        return;
      }
      let changed = false;
      for (const e of this.entries.values()) {
        if (!e.sender) continue;
        try {
          const n = e.sender.connections();
          if (n !== e.connections) {
            e.connections = n;
            changed = true;
          }
        } catch {}
      }
      if (changed) this.emitStatus();
    }, 2000);
  }

  status() {
    return {
      loaded: !!this.lib,
      error: this.loadError,
      version: this.lib && this.lib.version ? String(this.lib.version()) : '',
      outputs: [...this.entries.values()].map((e) => ({
        outputId: e.outputId,
        name: e.name,
        active: !!e.sender && !e.dead && e.running,
        connections: e.connections,
        error: e.error,
      })),
    };
  }

  emitStatus() {
    this.onStatus(this.status());
  }
}
