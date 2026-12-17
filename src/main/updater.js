// Mises à jour : versions publiées sur GitHub (dépôt public), vérifiées par signature .minisig avant d'installer.
//
// Règles : la recherche ne fait que regarder s'il existe une version plus récente ; rien ne se télécharge
// ni ne s'installe sans un clic ; l'installation est refusée quand les sorties sont affichées ou qu'un
// enregistrement REC tourne ; le spectacle ouvert est enregistré (ou non, au choix) avant de redémarrer.
//
// Chaque version publiée contient « didascalia-maj.json » (version, notes, fichier par système) et, pour
// chaque fichier, sa signature « .minisig ». La clé publique est intégrée à l'application (dist/minisign.pub)
// ainsi que le dépôt (dist/depot.json), tous deux écrits à la construction par GitHub.

import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawn, execFile } from 'node:child_process';
import { verify, createBlake2b } from './signature.js';

export const MANIFEST = 'didascalia-maj.json';
const CHECK_TIMEOUT = 20000;

/** Compare deux numéros de version « 0.8.1 » : négatif, zéro ou positif. */
export function compareVersions(a, b) {
  const pa = String(a).replace(/^v/, '').split(/[.+-]/).map((x) => parseInt(x, 10) || 0);
  const pb = String(b).replace(/^v/, '').split(/[.+-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

/** Clé du fichier à installer pour cet ordinateur dans le manifeste : darwin-arm64, darwin-x64, win32-x64, linux-x64. */
export const platformKey = (platform = process.platform, arch = process.arch) => `${platform}-${arch}`;

/** Dépôt GitHub valable « compte/nom » (pas l'exemple du modèle). */
export const validDepot = (d) => typeof d === 'string' && /^[\w.-]+\/[\w.-]+$/.test(d) && !/^VOTRE-COMPTE\//i.test(d);

/** Adresses du manifeste et des fichiers d'une version (GitHub, ou un serveur de test qui a la même forme). */
export function releaseUrls(depot, base) {
  const root = (base || `https://github.com/${depot}/releases`).replace(/\/$/, '');
  return {
    manifest: `${root}/latest/download/${MANIFEST}`,
    file: (version, name) => `${root}/download/v${version}/${encodeURIComponent(name)}`,
  };
}

/** Le commentaire de confiance d'une signature nomme le fichier signé (comme minisign : « file:nom »). */
export const signsFile = (trusted, name) => String(trusted).split('\t').includes(`file:${name}`);

/** Nom de fichier acceptable venu du manifeste : pas de dossier, pas de caractères bizarres. */
const safeName = (n) => typeof n === 'string' && /^[\w.+-]{1,200}$/.test(n) && !n.startsWith('.');

const run = (cmd, args) =>
  new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (!err) return resolve(stdout);
      const e = new Error(String(stderr || err.message || err).trim().split('\n').slice(-3).join(' '));
      e.code = err.code;
      reject(e);
    });
  });

export class Updater extends EventEmitter {
  /**
   * opts : currentVersion, depot, publicKey (texte), fetch, dir (dossier de téléchargement), platform, arch,
   * exePath, packaged, busyReason() (texte si l'installation doit attendre), prepareQuit() (demande d'enregistrer ;
   * false = annulé), quitNow(), relaunch(execPath, args), baseUrl (serveur de test), simulate (tests : n'installe pas).
   */
  constructor(opts) {
    super();
    this.o = opts;
    this.abort = null;
    this.state = {
      status: this.configured ? 'idle' : 'disabled',
      current: opts.currentVersion,
      configured: this.configured,
      latest: null,
      notes: '',
      date: '',
      file: '',
      size: 0,
      received: 0,
      error: '',
      checkedAt: null,
      verified: false,
    };
  }

  get configured() {
    return validDepot(this.o.depot) && !!this.o.publicKey;
  }

  set(patch) {
    this.state = { ...this.state, ...patch };
    this.emit('status', this.state);
    return this.state;
  }

  async text(url, signal) {
    const res = await this.o.fetch(url, { cache: 'no-store', signal });
    if (!res.ok) throw new Error(res.status === 404 ? 'aucune version publiée trouvée' : `réponse ${res.status} du serveur`);
    return res.text();
  }

  /**
   * Regarde s'il existe une version plus récente. Ne télécharge que la liste des versions (quelques octets).
   * Une version déjà annoncée ou téléchargée reste affichée pendant la recherche, et après si celle-ci échoue
   * (réseau coupé) : un téléchargement vérifié n'est jamais perdu pour une recherche manquée.
   */
  async check() {
    if (!this.configured) return this.set({ status: 'disabled' });
    if (this.checking || ['downloading', 'installing'].includes(this.state.status)) return this.state;
    const prev = this.state.status;
    const prevFile = this.state.file;
    const keep = prev === 'available' || (prev === 'ready' && fs.existsSync(path.join(this.o.dir, prevFile)));
    this.checking = true;
    if (!keep) this.set({ status: 'checking', error: '' });
    try {
      const urls = releaseUrls(this.o.depot, this.o.baseUrl);
      const signal = AbortSignal.timeout(CHECK_TIMEOUT);
      const [text, sig] = await Promise.all([this.text(urls.manifest, signal), this.text(`${urls.manifest}.minisig`, signal)]);
      const v = verify(Buffer.from(text, 'utf8'), sig, this.o.publicKey);
      if (!v.ok) throw new Error(`liste des versions refusée : ${v.error}`);
      if (!signsFile(v.trusted, MANIFEST)) throw new Error('liste des versions refusée : signature d’un autre fichier');
      const m = JSON.parse(text);
      if (!m || !/^\d+\.\d+\.\d+$/.test(m.version) || !m.files || typeof m.files !== 'object') throw new Error('liste des versions illisible');
      const key = platformKey(this.o.platform, this.o.arch);
      const file = m.files[key];
      const base = {
        latest: m.version,
        notes: String(m.notes || '').slice(0, 20000),
        date: String(m.date || '').slice(0, 40),
        checkedAt: Date.now(),
        error: '',
      };
      if (compareVersions(m.version, this.o.currentVersion) <= 0) return this.set({ ...base, status: 'none', file: '' });
      if (!safeName(file)) {
        return this.set({ ...base, status: 'none', file: '', error: `La version ${m.version} n’est pas publiée pour cet ordinateur (${key}).` });
      }
      // Le fichier de cette version, déjà téléchargé et vérifié, n'est pas retéléchargé.
      if (prev === 'ready' && prevFile === file && keep) return this.set({ ...base, status: 'ready' });
      const size = m.sizes && Number(m.sizes[key]) > 0 ? Number(m.sizes[key]) : 0;
      return this.set({ ...base, status: 'available', file, size, received: 0, verified: false });
    } catch (e) {
      if (keep) return this.set({ status: prev, checkedAt: Date.now() });
      const msg = e && e.name === 'TimeoutError' ? 'pas de réponse (réseau coupé ?)' : String((e && e.message) || e);
      return this.set({ status: 'error', error: `Recherche impossible : ${msg}.`, checkedAt: Date.now() });
    } finally {
      this.checking = false;
    }
  }

  /** Supprime les téléchargements précédents (garde la copie de l'ancienne version, sur Mac). */
  async cleanDir(keep) {
    let names = [];
    try {
      names = await fsp.readdir(this.o.dir);
    } catch {
      return;
    }
    for (const n of names) {
      if (n === keep || n === 'ancienne version') continue;
      await fsp.rm(path.join(this.o.dir, n), { recursive: true, force: true }).catch(() => {});
    }
  }

  /** Télécharge le fichier de la nouvelle version et vérifie sa signature. */
  async download() {
    if (!['available', 'error'].includes(this.state.status) || !this.state.file || !this.state.latest) return this.state;
    // Pas de gros téléchargement (réseau, calcul de la signature) pendant que les surtitres sont à l'écran.
    const busy = this.o.busyReason && this.o.busyReason('download');
    if (busy) return this.set({ error: busy });
    const { latest, file } = this.state;
    const url = releaseUrls(this.o.depot, this.o.baseUrl).file(latest, file);
    const dest = path.join(this.o.dir, file);
    const part = `${dest}.part`;
    const abort = (this.abort = new AbortController());
    this.set({ status: 'downloading', received: 0, error: '', verified: false });
    try {
      await fsp.mkdir(this.o.dir, { recursive: true });
      await this.cleanDir(null);
      const sig = await this.text(`${url}.minisig`, abort.signal);
      const res = await this.o.fetch(url, { cache: 'no-store', signal: abort.signal });
      if (!res.ok || !res.body) throw new Error(`réponse ${res.status} du serveur`);
      const size = Number(res.headers.get('content-length')) || this.state.size || 0;
      this.set({ size });
      const hash = createBlake2b();
      let received = 0;
      let last = 0;
      const self = this;
      const meter = new Transform({
        transform(chunk, _enc, cb) {
          hash.update(chunk);
          received += chunk.length;
          if (Date.now() - last > 250) {
            last = Date.now();
            self.set({ received });
          }
          cb(null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(res.body), meter, fs.createWriteStream(part), { signal: abort.signal });
      const v = verify({ hash: hash.digest() }, sig, this.o.publicKey);
      // La signature d'un fichier nomme ce fichier, donc sa version : impossible de glisser un autre fichier signé.
      if (!v.ok || !signsFile(v.trusted, file)) {
        await fsp.rm(part, { force: true });
        throw new Error(`signature refusée, fichier supprimé (${v.ok ? 'signature d’un autre fichier' : v.error})`);
      }
      await fsp.rename(part, dest);
      return this.set({ status: 'ready', received, size: size || received, verified: true });
    } catch (e) {
      await fsp.rm(part, { force: true }).catch(() => {});
      if (abort.signal.aborted) return this.set({ status: 'available', received: 0, error: '' });
      return this.set({ status: 'error', error: `Téléchargement impossible : ${String((e && e.message) || e)}.` });
    } finally {
      if (this.abort === abort) this.abort = null;
    }
  }

  cancel() {
    if (this.abort) this.abort.abort();
  }

  /** Installe la version téléchargée et redémarre Didascalia. Renvoie { ok } ou { error } (texte vide : annulé). */
  async install() {
    if (this.state.status !== 'ready' || !this.state.verified) return { error: 'Aucune mise à jour vérifiée à installer.' };
    const busy = this.o.busyReason && this.o.busyReason();
    if (busy) return { error: busy };
    if (!this.o.packaged && !this.o.simulate) return { error: 'Version de développement : installez la nouvelle version à la main.' };
    const file = path.join(this.o.dir, this.state.file);
    if (!fs.existsSync(file)) {
      this.set({ status: 'available', verified: false });
      return { error: 'Le fichier téléchargé a disparu : téléchargez-le à nouveau.' };
    }
    this.set({ status: 'installing', error: '' });
    try {
      // 1. Préparation (Mac : décompression et signature locale), sans rien changer à l'application en place.
      const prepared = this.o.simulate ? null : this.o.platform === 'darwin' ? await this.prepareMac(file) : null;
      // 2. Le spectacle ouvert : enregistrer ou non (comme en quittant). Annuler ici n'installe rien.
      if (this.o.prepareQuit && !(await this.o.prepareQuit())) {
        this.set({ status: 'ready' });
        return { error: '' };
      }
      if (this.o.simulate) {
        this.set({ status: 'simulated' });
        return { ok: true, simulated: true };
      }
      // 3. Remplacement et redémarrage.
      if (this.o.platform === 'darwin') this.finishMac(prepared);
      else if (this.o.platform === 'win32') this.finishWindows(file);
      else await this.finishLinux(file);
      return { ok: true };
    } catch (e) {
      this.set({ status: 'ready', error: `Installation impossible : ${String((e && e.message) || e)}.` });
      return { error: this.state.error };
    }
  }

  // macOS : l'archive est décompressée et signée localement (comme « codesign --force --deep --sign - »), puis un
  // petit script remplace l'application une fois Didascalia fermé et la relance. L'ancienne version est gardée.
  async prepareMac(zip) {
    const bundle = path.resolve(this.o.exePath, '..', '..', '..');
    if (!bundle.endsWith('.app')) throw new Error('emplacement de l’application inattendu');
    if (bundle.includes('/AppTranslocation/')) {
      throw new Error('macOS fait tourner Didascalia depuis un emplacement provisoire. Placez Didascalia dans Applications, relancez-le, puis recommencez');
    }
    try {
      await fsp.access(path.dirname(bundle), fs.constants.W_OK);
      await fsp.access(bundle, fs.constants.W_OK);
    } catch {
      throw new Error(`pas le droit de modifier ${bundle}. Installez cette version à la main`);
    }
    const stage = path.join(this.o.dir, 'nouvelle version');
    await fsp.rm(stage, { recursive: true, force: true });
    await fsp.mkdir(stage, { recursive: true });
    await run('/usr/bin/ditto', ['-x', '-k', zip, stage]);
    const name = (await fsp.readdir(stage)).find((f) => f.endsWith('.app'));
    if (!name) throw new Error('archive sans application');
    const fresh = path.join(stage, name);
    await run('/usr/bin/xattr', ['-cr', fresh]).catch(() => {});
    await run('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', fresh]);
    return { bundle, fresh };
  }

  finishMac({ bundle, fresh }) {
    const backup = path.join(this.o.dir, 'ancienne version', path.basename(bundle));
    const script = path.join(this.o.dir, 'installer.sh');
    fs.writeFileSync(
      script,
      [
        '#!/bin/bash',
        '# Remplace Didascalia par la nouvelle version une fois l’application fermée, puis la relance.',
        'PID="$1"; OLD="$2"; NEW="$3"; BACKUP="$4"',
        'for i in $(seq 1 300); do kill -0 "$PID" 2>/dev/null || break; sleep 0.2; done',
        'rm -rf "$BACKUP"; mkdir -p "$(dirname "$BACKUP")"',
        'if mv "$OLD" "$BACKUP"; then',
        '  if mv "$NEW" "$OLD"; then open "$OLD"; exit 0; fi',
        '  mv "$BACKUP" "$OLD"',
        'fi',
        'open "$OLD"; exit 1',
        '',
      ].join('\n'),
      { mode: 0o755 },
    );
    spawn('/bin/bash', [script, String(process.pid), bundle, fresh, backup], { detached: true, stdio: 'ignore' }).unref();
    this.o.quitNow();
  }

  // Windows : l'installateur (par utilisateur, sans droits d'administrateur) s'exécute en silence et relance Didascalia.
  finishWindows(installer) {
    spawn(installer, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' }).unref();
    this.o.quitNow();
  }

  // Linux : le paquet .deb s'installe après la demande de mot de passe administrateur du système (pkexec).
  async finishLinux(deb) {
    try {
      await run('pkexec', ['/usr/bin/apt-get', 'install', '-y', deb]);
    } catch (e) {
      // pkexec : 126 = fenêtre du mot de passe fermée, 127 = autorisation refusée.
      const why =
        e.code === 'ENOENT'
          ? 'pkexec (demande du mot de passe administrateur) est absent de ce système'
          : e.code === 126
            ? 'demande du mot de passe administrateur annulée'
            : e.code === 127
              ? 'autorisation refusée'
              : String((e && e.message) || e);
      throw new Error(`${why}. Pour installer depuis un terminal : sudo apt install "${deb}"`);
    }
    const exe = fs.existsSync('/opt/Didascalia/didascalia') ? '/opt/Didascalia/didascalia' : this.o.exePath;
    this.o.relaunch(exe, relaunchArgs(this.o.argv || process.argv));
  }
}

/** Options de lancement gardées au redémarrage (Linux) : bac à sable, X11 ou Wayland, carte graphique. X11 par défaut. */
export function relaunchArgs(argv) {
  const keep = argv.slice(1).filter((a) => /^--(no-sandbox$|ozone-platform=|disable-gpu$|use-gl=|enable-features=|disable-features=)/.test(a));
  return keep.some((a) => a.startsWith('--ozone-platform=')) ? keep : ['--ozone-platform=x11', ...keep];
}
