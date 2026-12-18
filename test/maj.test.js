// Mises à jour : signatures minisign, liste des versions, téléchargement vérifié, garde-fous de l'installation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { generateKeyPair, signHash, signFile, verify, verifyFile, publicKeyFromSecret, parsePublicKey, createBlake2b } from '../src/main/signature.js';
import { Updater, compareVersions, validDepot, releaseUrls, signsFile, platformKey, relaunchArgs, MANIFEST } from '../src/main/updater.js';
import { notesFor, plainText, releaseNotes } from '../scripts/manifest.mjs';
import { Blake2b512, blake2b512 } from '../src/main/blake2b.js';
import crypto from 'node:crypto';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'didascalia-maj-'));
const trusted = (name) => `timestamp:1765000000\tfile:${name}\thashed`;
const signText = (text, secret, name) => signHash(createBlake2b().update(text).digest(), secret, trusted(name));
// Sous Electron (ELECTRON_RUN_AS_NODE=1 electron --test), BoringSSL n'a pas BLAKE2b : tout passe par la version JavaScript.
const nativeBlake = crypto.getHashes().includes('blake2b512');
let hasMinisign = false;
try {
  execFileSync('minisign', ['-v'], { stdio: 'ignore' });
  hasMinisign = true;
} catch {
  /* outil absent : le test de compatibilité est sauté */
}

test('signature : aller-retour, fichier modifié, autre clé, commentaire modifié', async () => {
  const k = generateKeyPair();
  const other = generateKeyPair();
  const data = Buffer.from('Didascalia 0.8.1');
  const sig = signText(data, k.secretPem, 'paquet.deb');
  assert.equal(verify(data, sig, k.publicKeyText).ok, true);
  assert.equal(verify(data, sig, k.publicKeyText).trusted, trusted('paquet.deb'));
  assert.equal(verify(Buffer.from('Didascalia 0.8.2'), sig, k.publicKeyText).ok, false);
  assert.match(verify(data, sig, other.publicKeyText).error, /autre clé/);
  assert.match(verify(data, sig.replace('paquet.deb', 'autre.deb'), k.publicKeyText).error, /Commentaire/);
  assert.equal(verify(data, 'n’importe quoi', k.publicKeyText).ok, false);
  assert.equal(publicKeyFromSecret(k.secretPem), k.publicKeyText);
  assert.equal(parsePublicKey(k.publicKeyText).keyId.length, 8);
  // Gros fichier lu par morceaux.
  const dir = tmp();
  const f = path.join(dir, 'gros.bin');
  fs.writeFileSync(f, crypto.randomBytes(3 * 1024 * 1024));
  const fsig = await signFile(f, k.secretPem, trusted('gros.bin'));
  assert.equal((await verifyFile(f, fsig, k.publicKeyText)).ok, true);
  fs.appendFileSync(f, 'x');
  assert.equal((await verifyFile(f, fsig, k.publicKeyText)).ok, false);
});

test('signature : compatible avec l’outil minisign, dans les deux sens', { skip: !hasMinisign && 'minisign absent' }, async () => {
  const dir = tmp();
  const f = path.join(dir, 'paquet.bin');
  fs.writeFileSync(f, crypto.randomBytes(500000));
  // Didascalia signe, minisign vérifie.
  const k = generateKeyPair();
  fs.writeFileSync(path.join(dir, 'k.pub'), k.publicKeyText);
  fs.writeFileSync(`${f}.minisig`, await signFile(f, k.secretPem, trusted('paquet.bin')));
  const out = execFileSync('minisign', ['-Vm', f, '-p', path.join(dir, 'k.pub')], { encoding: 'utf8' });
  assert.match(out, /verified/);
  // minisign signe, Didascalia vérifie.
  execFileSync('minisign', ['-G', '-W', '-p', path.join(dir, 'm.pub'), '-s', path.join(dir, 'm.key'), '-f'], { stdio: 'ignore' });
  fs.rmSync(`${f}.minisig`);
  execFileSync('minisign', ['-S', '-s', path.join(dir, 'm.key'), '-m', f], { stdio: 'ignore' });
  const r = await verifyFile(f, fs.readFileSync(`${f}.minisig`, 'utf8'), fs.readFileSync(path.join(dir, 'm.pub'), 'utf8'));
  assert.equal(r.ok, true);
  assert.equal(signsFile(r.trusted, 'paquet.bin'), true);
});

test('BLAKE2b en JavaScript (pour Electron) : identique à OpenSSL', { skip: !nativeBlake && 'pas de BLAKE2b natif ici' }, () => {
  // Vecteur de la RFC 7693.
  assert.equal(
    blake2b512(Buffer.from('abc')).toString('hex'),
    'ba80a53f981c4d0d6a2797b69f12f6e94c212f14685ac4b74b12bb6fdbffa2d17d87c5392aab792dc252d5de4533cc9518d38aa8dbf1925ab92386edd4009923',
  );
  const ref = (b) => crypto.createHash('blake2b512').update(b).digest('hex');
  for (const n of [0, 1, 63, 64, 127, 128, 129, 255, 256, 257, 1000, 65536, 100003]) {
    const b = crypto.randomBytes(n);
    assert.equal(blake2b512(b).toString('hex'), ref(b), `longueur ${n}`);
  }
  for (let k = 0; k < 50; k++) {
    const b = crypto.randomBytes(Math.floor(Math.random() * 3000));
    const h = new Blake2b512();
    for (let i = 0; i < b.length; ) {
      const step = Math.floor(Math.random() * 300);
      h.update(b.subarray(i, i + step));
      i += step;
    }
    assert.equal(h.digest().toString('hex'), ref(b), `morceaux, longueur ${b.length}`);
  }
});

test('versions, dépôt, adresses', () => {
  assert.ok(compareVersions('0.8.1', '0.8.0') > 0);
  assert.ok(compareVersions('0.10.0', '0.9.9') > 0);
  assert.equal(compareVersions('v0.8.0', '0.8.0'), 0);
  assert.ok(compareVersions('0.7.0', '0.8.0') < 0);
  assert.equal(validDepot('compagnie/didascalia'), true);
  assert.equal(validDepot('VOTRE-COMPTE/didascalia'), false);
  assert.equal(validDepot('pas un dépôt'), false);
  assert.equal(validDepot(''), false);
  const u = releaseUrls('compagnie/didascalia');
  assert.equal(u.manifest, 'https://github.com/compagnie/didascalia/releases/latest/download/didascalia-maj.json');
  assert.equal(u.file('0.8.1', 'Didascalia-0.8.1-Linux.deb'), 'https://github.com/compagnie/didascalia/releases/download/v0.8.1/Didascalia-0.8.1-Linux.deb');
  assert.equal(signsFile(trusted('a.deb'), 'a.deb'), true);
  assert.equal(signsFile(trusted('a.deb.old'), 'a.deb'), false);
  assert.equal(platformKey('darwin', 'arm64'), 'darwin-arm64');
  // Relance sous Linux : X11 par défaut, options utiles gardées, le reste (fichiers, débogage) laissé.
  assert.deepEqual(relaunchArgs(['/opt/Didascalia/didascalia', '--ozone-platform=x11', '/home/a/b.dida']), ['--ozone-platform=x11']);
  assert.deepEqual(relaunchArgs(['x', '--inspect=0', '--no-sandbox']), ['--ozone-platform=x11', '--no-sandbox']);
  assert.deepEqual(relaunchArgs(['x', '--ozone-platform=wayland']), ['--ozone-platform=wayland']);
});

test('notes de version tirées du README', () => {
  const readme = '# Titre\n\n## Nouveautés de la 0.8\n\n> **Format 4**.\n\n- **Glypheo** : tailles `exactes`.\n  - détail\n- [Lien](https://x.invalid) ici.\n\n## Nouveautés de la 0.7\n\n- ancien\n';
  const md = notesFor(readme, '0.8.0');
  assert.match(md, /Glypheo/);
  assert.doesNotMatch(md, /ancien/);
  assert.equal(plainText(md), 'Format 4.\n\n• Glypheo : tailles exactes.\n   – détail\n• Lien ici.');
  assert.equal(notesFor(readme, '0.9.0'), '');
  // La section du numéro exact passe avant celle de la série, où qu'elle soit dans le fichier.
  const two = '## Nouveautés de la 0.8\n\n- série\n\n## Nouveautés de la 0.8.1\n\n- correctif\n';
  assert.equal(notesFor(two, '0.8.1'), '- correctif');
  assert.equal(notesFor(two, '0.8.0'), '- série');
});

test('page d’une version sur GitHub : fichiers, installation, nouveautés, clé', () => {
  const files = { 'darwin-arm64': 'Didascalia-0.8.1-mac-AppleSilicon.zip', 'linux-x64': 'Didascalia-0.8.1-Linux.deb' };
  const key = 'untrusted comment: minisign public key ABC\nRWRexempleDeCle\n';
  const md = releaseNotes({ files, whatsNew: '- **Mire** de réglage.', publicKey: key });
  assert.match(md, /^## Quel fichier télécharger/);
  assert.match(md, /\| Mac à puce Apple \(M1, M2, M3, M4…\) \| `Didascalia-0\.8\.1-mac-AppleSilicon\.zip` \|/);
  assert.match(md, /sudo apt install \.\/Didascalia-0\.8\.1-Linux\.deb/);
  assert.match(md, /### Mac\n/);
  assert.match(md, /### Linux\n/);
  // Systèmes non publiés : ni dans le tableau, ni dans l'installation.
  assert.doesNotMatch(md, /Windows-installation|### Windows|Intel/);
  assert.match(md, /## Nouveautés\n\n- \*\*Mire\*\* de réglage\./);
  assert.match(md, /minisign -Vm FICHIER -P RWRexempleDeCle\n/);
  assert.doesNotMatch(md, /untrusted comment/);
  // Sans clé ni nouveautés : la page reste utilisable.
  const bare = releaseNotes({ files: { 'win32-x64': 'Didascalia-0.8.1-Windows-installation.exe' } });
  assert.match(bare, /### Windows\n/);
  assert.doesNotMatch(bare, /## Nouveautés/);
  assert.match(bare, /build\/minisign\.pub/);
});

// --- Serveur de versions local, même forme que GitHub ------------------------------------------------

function releaseServer(files, { slow = false } = {}) {
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push(req.url);
    const m = req.url.match(/^\/(?:latest\/download|download\/v[\d.]+)\/(.+)$/);
    const name = m && decodeURIComponent(m[1]);
    const body = name && files[name];
    if (body === undefined) {
      res.writeHead(404).end('absent');
      return;
    }
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
    res.writeHead(200, { 'content-length': buf.length });
    if (!slow) return res.end(buf);
    let i = 0;
    const step = () => {
      if (res.destroyed) return;
      if (i >= buf.length) return res.end();
      res.write(buf.subarray(i, i + 65536));
      i += 65536;
      setTimeout(step, 30);
    };
    step();
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, hits, url: `http://127.0.0.1:${server.address().port}` })));
}

function release(k, { version = '0.8.1', paquet = crypto.randomBytes(400000), tamper = false, wrongName = false } = {}) {
  const name = `Didascalia-${version}-Linux.deb`;
  const manifest = JSON.stringify({ version, date: '2026-12-17', notes: '• Nouveau', files: { 'linux-x64': name }, sizes: { 'linux-x64': paquet.length } });
  const sig = signText(paquet, k.secretPem, wrongName ? 'Didascalia-0.7.0-Linux.deb' : name);
  return {
    name,
    paquet,
    files: {
      [MANIFEST]: manifest,
      [`${MANIFEST}.minisig`]: signText(manifest, k.secretPem, MANIFEST),
      [name]: tamper ? Buffer.concat([paquet, Buffer.from('!')]) : paquet,
      [`${name}.minisig`]: sig,
    },
  };
}

function makeUpdater(k, url, extra = {}) {
  const calls = [];
  const u = new Updater({
    currentVersion: '0.8.0',
    depot: 'essai/didascalia',
    publicKey: k.publicKeyText,
    baseUrl: url,
    fetch: (a, b) => fetch(a, b),
    dir: tmp(),
    platform: 'linux',
    arch: 'x64',
    exePath: '/opt/Didascalia/didascalia',
    packaged: true,
    busyReason: () => '',
    prepareQuit: async () => {
      calls.push('prepareQuit');
      return true;
    },
    quitNow: () => calls.push('quit'),
    relaunch: () => calls.push('relaunch'),
    simulate: true,
    ...extra,
  });
  return { u, calls };
}

test('mise à jour : recherche, téléchargement vérifié, installation simulée', async () => {
  const k = generateKeyPair();
  const r = release(k);
  const { server, url, hits } = await releaseServer(r.files);
  try {
    const { u, calls } = makeUpdater(k, url);
    const seen = [];
    u.on('status', (s) => seen.push(s.status));
    let s = await u.check();
    assert.equal(s.status, 'available', s.error);
    assert.equal(s.latest, '0.8.1');
    assert.equal(s.file, r.name);
    assert.equal(s.size, r.paquet.length);
    assert.equal(s.notes, '• Nouveau');
    assert.ok(!hits.some((h) => h.endsWith('.deb')), 'la recherche ne télécharge pas le paquet');
    s = await u.download();
    assert.equal(s.status, 'ready', s.error);
    assert.equal(s.verified, true);
    assert.deepEqual(fs.readFileSync(path.join(u.o.dir, r.name)), r.paquet);
    assert.deepEqual(fs.readdirSync(u.o.dir), [r.name], 'pas de fichier partiel qui traîne');
    // Une nouvelle recherche garde le téléchargement vérifié, même si elle échoue (réseau coupé).
    assert.equal((await u.check()).status, 'ready');
    const base = u.o.baseUrl;
    u.o.baseUrl = 'http://127.0.0.1:9';
    const offline = await u.check();
    assert.equal(offline.status, 'ready');
    assert.equal(offline.error, '');
    u.o.baseUrl = base;
    const res = await u.install();
    assert.deepEqual(res, { ok: true, simulated: true });
    assert.deepEqual(calls, ['prepareQuit']);
    assert.equal(u.state.status, 'simulated');
    assert.ok(seen.includes('checking') && seen.includes('downloading'));
  } finally {
    server.close();
  }
});

test('mise à jour : déjà à jour, ou pas publiée pour ce système', async () => {
  const k = generateKeyPair();
  const { server, url } = await releaseServer(release(k, { version: '0.8.0' }).files);
  try {
    const { u } = makeUpdater(k, url);
    assert.equal((await u.check()).status, 'none');
    const { u: mac } = makeUpdater(k, url, { platform: 'darwin', arch: 'arm64', currentVersion: '0.7.0' });
    const s = await mac.check();
    assert.equal(s.status, 'none');
    assert.match(s.error, /darwin-arm64/);
  } finally {
    server.close();
  }
});

test('mise à jour : liste des versions ou paquet falsifiés → refusés', async () => {
  const k = generateKeyPair();
  const pirate = generateKeyPair();
  // Liste signée par une autre clé.
  const r1 = release(pirate);
  let srv = await releaseServer(r1.files);
  try {
    const s = await makeUpdater(k, srv.url).u.check();
    assert.equal(s.status, 'error');
    assert.match(s.error, /refusée/);
  } finally {
    srv.server.close();
  }
  // Liste modifiée après signature.
  const r2 = release(k);
  r2.files[MANIFEST] = r2.files[MANIFEST].replace('0.8.1', '9.9.9');
  srv = await releaseServer(r2.files);
  try {
    assert.equal((await makeUpdater(k, srv.url).u.check()).status, 'error');
  } finally {
    srv.server.close();
  }
  // Signature valide d'un autre fichier présentée comme liste des versions.
  const r3 = release(k);
  r3.files[`${MANIFEST}.minisig`] = signText(r3.files[MANIFEST], k.secretPem, 'autre.json');
  srv = await releaseServer(r3.files);
  try {
    assert.match((await makeUpdater(k, srv.url).u.check()).error, /autre fichier/);
  } finally {
    srv.server.close();
  }
  // Paquet modifié : refusé et supprimé.
  for (const opts of [{ tamper: true }, { wrongName: true }]) {
    const r = release(k, opts);
    srv = await releaseServer(r.files);
    try {
      const { u } = makeUpdater(k, srv.url);
      assert.equal((await u.check()).status, 'available');
      const s = await u.download();
      assert.equal(s.status, 'error');
      assert.match(s.error, /signature refusée/);
      assert.deepEqual(fs.readdirSync(u.o.dir), [], 'rien ne reste sur le disque');
      assert.deepEqual(await u.install(), { error: 'Aucune mise à jour vérifiée à installer.' });
    } finally {
      srv.server.close();
    }
  }
});

test('mise à jour : annuler le téléchargement, serveur absent', async () => {
  const k = generateKeyPair();
  const r = release(k, { paquet: crypto.randomBytes(3 * 1024 * 1024) });
  const srv = await releaseServer(r.files, { slow: true });
  try {
    const { u } = makeUpdater(k, srv.url);
    await u.check();
    const p = u.download();
    await new Promise((res) => setTimeout(res, 200));
    assert.equal(u.state.status, 'downloading');
    u.cancel();
    const s = await p;
    assert.equal(s.status, 'available');
    assert.equal(s.error, '');
    assert.deepEqual(fs.readdirSync(u.o.dir), []);
  } finally {
    srv.server.close();
  }
  const { u } = makeUpdater(k, 'http://127.0.0.1:9');
  const s = await u.check();
  assert.equal(s.status, 'error');
  assert.match(s.error, /Recherche impossible/);
});

test('mise à jour : garde-fous de l’installation', async () => {
  const k = generateKeyPair();
  const r = release(k);
  const srv = await releaseServer(r.files);
  try {
    // Non configurée : dépôt d'exemple ou clé absente.
    assert.equal(makeUpdater(k, srv.url, { depot: 'VOTRE-COMPTE/didascalia' }).u.state.status, 'disabled');
    assert.equal((await makeUpdater({ publicKeyText: '' }, srv.url).u.check()).status, 'disabled');
    // Sorties affichées : téléchargement et installation refusés, rien n'est demandé.
    let busy = 'Masquez les sorties';
    const { u, calls } = makeUpdater(k, srv.url, { busyReason: () => busy });
    await u.check();
    const refused = await u.download();
    assert.equal(refused.status, 'available');
    assert.equal(refused.error, 'Masquez les sorties');
    assert.deepEqual(fs.readdirSync(u.o.dir), []);
    busy = '';
    assert.equal((await u.download()).status, 'ready');
    busy = 'Masquez les sorties';
    assert.deepEqual(await u.install(), { error: 'Masquez les sorties' });
    assert.deepEqual(calls, []);
    // L'utilisateur annule la demande d'enregistrement : rien n'est installé.
    busy = '';
    u.o.prepareQuit = async () => false;
    assert.deepEqual(await u.install(), { error: '' });
    assert.equal(u.state.status, 'ready');
    // Version de développement : jamais d'installation réelle.
    u.o.simulate = false;
    u.o.packaged = false;
    assert.match((await u.install()).error, /développement/);
  } finally {
    srv.server.close();
  }
});
