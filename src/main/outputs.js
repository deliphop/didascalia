// Fenêtres de sortie : une par sortie du projet, en plein écran sur l'écran choisi
// (vidéoprojecteur, écran LED…) ou dans une fenêtre de test.

import { BrowserWindow, screen, powerSaveBlocker } from 'electron';

export function listDisplays() {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({
    id: d.id,
    index: i + 1,
    label: d.label || `Écran ${i + 1}`,
    bounds: d.bounds,
    pixels: { width: Math.round(d.bounds.width * d.scaleFactor), height: Math.round(d.bounds.height * d.scaleFactor) },
    scaleFactor: d.scaleFactor,
    primary: d.id === primary,
  }));
}

/** Retrouve l'écran enregistré dans le projet, même si son identifiant a changé. */
export function findDisplay(ref) {
  if (!ref) return null;
  const all = screen.getAllDisplays();
  return (
    all.find((d) => d.id === ref.id) ||
    all.find((d) => ref.label && d.label === ref.label) ||
    all.find((d) => ref.bounds && d.bounds.x === ref.bounds.x && d.bounds.y === ref.bounds.y) ||
    null
  );
}

export class OutputManager {
  constructor({ preload, htmlFile, identifyFile, onChange, regieDisplay }) {
    this.regieDisplay = regieDisplay || (() => null);
    this.preload = preload;
    this.htmlFile = htmlFile;
    this.identifyFile = identifyFile;
    this.onChange = onChange || (() => {});
    this.wins = new Map(); // outputId -> { win, key }
    this.visible = false;
    this.blocker = null;
  }

  isVisible() {
    return this.visible;
  }

  /** Fenêtres réellement ouvertes : { outputId, displayId } (displayId nul : fenêtre ordinaire, pas de plein écran). */
  status() {
    return [...this.wins.entries()].filter(([, e]) => !e.win.isDestroyed()).map(([outputId, e]) => ({ outputId, displayId: e.displayId ?? null }));
  }

  show(project) {
    this.visible = true;
    this.sync(project);
    if (this.blocker === null) this.blocker = powerSaveBlocker.start('prevent-display-sleep');
    this.onChange();
  }

  hide() {
    this.visible = false;
    const list = [...this.wins.values()];
    this.wins.clear();
    for (const { win } of list) if (!win.isDestroyed()) win.destroy();
    if (this.blocker !== null) {
      powerSaveBlocker.stop(this.blocker);
      this.blocker = null;
    }
    this.onChange();
  }

  /** Ouvre, ferme ou déplace les fenêtres pour suivre la configuration du projet. */
  sync(project) {
    if (!this.visible) return;
    // Les sorties « NDI seulement » n'ont pas de fenêtre à l'écran.
    const screenOutputs = project.outputs.filter((o) => o.send !== 'ndi');
    const wanted = new Set(screenOutputs.map((o) => o.id));
    // On retire chaque fenêtre de la liste AVANT de la détruire : sinon son événement « closed »
    // croirait que l'utilisateur a fermé la dernière sortie et masquerait tout
    // (cas d'un câble HDMI débranché puis rebranché pendant le spectacle).
    for (const [id, entry] of [...this.wins]) {
      if (!wanted.has(id)) {
        this.wins.delete(id);
        if (!entry.win.isDestroyed()) entry.win.destroy();
      }
    }
    for (const output of screenOutputs) {
      const display = findDisplay(output.display);
      const key = display ? `d:${display.id}:${JSON.stringify(display.bounds)}` : 'window';
      const entry = this.wins.get(output.id);
      if (entry && entry.key === key && !entry.win.isDestroyed()) {
        entry.win.setTitle(`Sortie — ${output.name}`);
        continue;
      }
      if (entry) {
        this.wins.delete(output.id);
        if (!entry.win.isDestroyed()) entry.win.destroy();
      }
      this.wins.set(output.id, { win: this.createWindow(output, display), key, displayId: display ? display.id : null });
    }
  }

  /** Vrai si une sortie plein écran recouvre l'écran où se trouve la régie. */
  coversRegie() {
    const id = this.regieDisplay();
    return id !== null && [...this.wins.values()].some((e) => e.displayId === id && !e.win.isDestroyed());
  }

  createWindow(output, display) {
    // Sortie en plein écran sur l'écran de la régie : on prend le focus pour qu'Échap fonctionne
    // tout de suite, et la sortie affiche comment la masquer.
    const covers = !!display && display.id === this.regieDisplay();
    const common = {
      title: `Sortie — ${output.name}`,
      backgroundColor: '#000000',
      show: false,
      webPreferences: {
        preload: this.preload,
        contextIsolation: true,
        sandbox: true,
        backgroundThrottling: false,
      },
    };
    let win;
    if (display) {
      const b = display.bounds;
      win = new BrowserWindow({
        ...common,
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        frame: false,
        resizable: false,
        movable: false,
        skipTaskbar: true,
        enableLargerThanScreen: true,
        hasShadow: false,
        roundedCorners: false,
      });
      win.once('ready-to-show', () => {
        win.setBounds(b);
        if (process.platform === 'darwin') {
          win.setSimpleFullScreen(true);
          win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
        } else {
          win.setFullScreen(true);
        }
        win.setAlwaysOnTop(true, 'screen-saver');
        if (covers) {
          win.show();
          win.focus();
        } else win.showInactive();
      });
    } else {
      win = new BrowserWindow({ ...common, width: 960, height: 540, useContentSize: true });
      win.once('ready-to-show', () => win.showInactive());
    }
    win.setMenuBarVisibility(false);
    win.loadFile(this.htmlFile, { query: { output: output.id, covers: covers ? '1' : '' } });
    win.on('closed', () => {
      // Seule une fenêtre encore suivie a été fermée par l'utilisateur (une fenêtre remplacée
      // ou masquée a déjà été retirée de la liste) : si c'était la dernière, on masque les sorties.
      const entry = this.wins.get(output.id);
      if (!entry || entry.win !== win) return;
      this.wins.delete(output.id);
      if (this.visible && this.wins.size === 0) this.hide();
      else this.onChange(); // une fenêtre de moins : la régie le voit dans l'état des sorties
    });
    return win;
  }

  broadcast(channel, payload) {
    for (const { win } of this.wins.values()) if (!win.isDestroyed()) win.webContents.send(channel, payload);
  }

  /** Affiche le numéro de chaque écran pendant quelques secondes. */
  identify() {
    for (const d of listDisplays()) {
      const w = 520;
      const h = 260;
      const win = new BrowserWindow({
        x: Math.round(d.bounds.x + (d.bounds.width - w) / 2),
        y: Math.round(d.bounds.y + (d.bounds.height - h) / 2),
        width: w,
        height: h,
        frame: false,
        transparent: false,
        backgroundColor: '#1d4ed8',
        alwaysOnTop: true,
        skipTaskbar: true,
        focusable: false,
        resizable: false,
        show: false,
        webPreferences: { sandbox: true },
      });
      win.loadFile(this.identifyFile, {
        query: { n: String(d.index), label: d.label, size: `${d.pixels.width} × ${d.pixels.height}`, primary: d.primary ? '1' : '' },
      });
      win.once('ready-to-show', () => win.showInactive());
      setTimeout(() => !win.isDestroyed() && win.destroy(), 3500);
    }
  }
}
