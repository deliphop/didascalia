// Clé et signatures des versions publiées (format minisign, fichiers .minisig).
//
//   node scripts/signature.mjs cle                 crée la paire de clés (une seule fois, sur votre ordinateur)
//   node scripts/signature.mjs signer FICHIER…     signe des fichiers (clé secrète dans DIDASCALIA_CLE_SECRETE
//                                                  ou --cle chemin/vers/la-cle.pem)
//   node scripts/signature.mjs verifier FICHIER…   vérifie FICHIER avec FICHIER.minisig et build/minisign.pub
//
// La clé publique va dans build/minisign.pub (à committer : elle est intégrée à l'application).
// La clé secrète ne va JAMAIS dans le dépôt : elle est rangée dans les secrets de GitHub.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateKeyPair, publicKeyFromSecret, signFile, verifyFile, parsePublicKey } from '../src/main/signature.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const [cmd, ...rest] = process.argv.slice(2);
const flag = (name) => {
  const i = rest.indexOf(name);
  if (i < 0) return null;
  const v = rest[i + 1];
  rest.splice(i, 2);
  return v;
};
// --pub et --secret : autres emplacements (essais), sinon build/minisign.pub et ~/didascalia-signature/.
const PUB = path.resolve(flag('--pub') || path.join(root, 'build', 'minisign.pub'));
const SECRET = path.resolve(flag('--secret') || path.join(os.homedir(), 'didascalia-signature', 'didascalia-cle-secrete.pem'));
const fail = (msg) => {
  console.error(`✗ ${msg}`);
  process.exit(1);
};

if (cmd === 'cle') {
  const replace = rest.includes('--remplacer');
  if (fs.existsSync(PUB) && !replace) {
    fail(
      `${path.relative(root, PUB)} existe déjà. Changer de clé empêche les copies déjà installées de se mettre à jour ` +
        '(elles refuseront les versions signées avec la nouvelle clé). Si c’est voulu : --remplacer.',
    );
  }
  const secretFile = SECRET;
  if (fs.existsSync(secretFile) && !replace) fail(`${secretFile} existe déjà : rien n’est écrasé.`);
  const k = generateKeyPair();
  fs.mkdirSync(path.dirname(secretFile), { recursive: true, mode: 0o700 });
  fs.writeFileSync(secretFile, k.secretPem, { mode: 0o600 });
  fs.mkdirSync(path.dirname(PUB), { recursive: true });
  fs.writeFileSync(PUB, k.publicKeyText);
  console.log(`Clé ${k.keyIdHex} créée.

  Clé publique : ${path.relative(root, PUB) || PUB}
    → à committer : chaque version de Didascalia la contient et vérifie les mises à jour avec.

  Clé secrète : ${secretFile}
    → NE PAS la mettre dans le dépôt. Sur GitHub : Settings › Secrets and variables › Actions ›
      New repository secret, nom DIDASCALIA_CLE_SECRETE, valeur : tout le contenu du fichier.
    → Gardez-en une copie hors de cet ordinateur (clé USB, gestionnaire de mots de passe).
      Sans elle, plus aucune mise à jour ne pourra être publiée pour les copies installées.`);
} else if (cmd === 'signer') {
  const keyFile = flag('--cle');
  const secret = keyFile ? fs.readFileSync(keyFile, 'utf8') : process.env.DIDASCALIA_CLE_SECRETE;
  if (!secret || !secret.includes('PRIVATE KEY')) fail('Clé secrète absente : variable DIDASCALIA_CLE_SECRETE ou --cle fichier.pem.');
  let pubText;
  try {
    pubText = publicKeyFromSecret(secret);
  } catch {
    fail('Clé secrète illisible.');
  }
  // La clé secrète doit correspondre à la clé publique intégrée à l'application, sinon les copies installées
  // refuseraient la version publiée.
  if (fs.existsSync(PUB) && !parsePublicKey(fs.readFileSync(PUB, 'utf8')).keyId.equals(parsePublicKey(pubText).keyId)) {
    fail(`La clé secrète ne correspond pas à ${path.relative(root, PUB)}.`);
  }
  if (!rest.length) fail('Aucun fichier à signer.');
  for (const f of rest) {
    if (f.endsWith('.minisig')) continue;
    const trusted = `timestamp:${Math.floor(Date.now() / 1000)}\tfile:${path.basename(f)}\thashed`;
    fs.writeFileSync(`${f}.minisig`, await signFile(f, secret, trusted));
    console.log(`✓ ${path.basename(f)}.minisig`);
  }
} else if (cmd === 'verifier') {
  const pub = fs.readFileSync(flag('--cle') || PUB, 'utf8');
  let bad = 0;
  const files = rest.filter((f) => !f.endsWith('.minisig'));
  if (!files.length) fail('Aucun fichier à vérifier.');
  for (const f of files) {
    if (!fs.existsSync(`${f}.minisig`)) {
      console.log(`✗ ${path.basename(f)} : pas de signature ${path.basename(f)}.minisig`);
      bad++;
      continue;
    }
    const r = await verifyFile(f, fs.readFileSync(`${f}.minisig`, 'utf8'), pub);
    console.log(`${r.ok ? '✓' : '✗'} ${path.basename(f)}${r.ok ? '' : ` : ${r.error}`}`);
    if (!r.ok) bad++;
  }
  process.exit(bad ? 1 : 0);
} else {
  console.log('Usage : node scripts/signature.mjs cle | signer FICHIER… | verifier FICHIER…');
  process.exit(cmd ? 1 : 0);
}
