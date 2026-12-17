// Signatures des mises à jour, au format de minisign (fichiers .minisig).
//
// Une version publiée est signée avec une clé secrète Ed25519 (gardée hors du dépôt, dans les secrets de GitHub).
// Didascalia contient la clé publique et refuse d'installer un fichier dont la signature ne correspond pas.
// Les signatures produites ici se vérifient aussi avec l'outil minisign : minisign -Vm fichier -P clé.
//
// Format (https://jedisct1.github.io/minisign/) :
//   clé publique : base64("Ed" ‖ identifiant (8 octets) ‖ clé (32 octets))
//   signature    : base64("ED" ‖ identifiant ‖ Ed25519(BLAKE2b-512(fichier)))   (« Ed » : sans hachage préalable)
//                  puis « trusted comment: … » et base64(Ed25519(signature ‖ commentaire de confiance))

import crypto from 'node:crypto';
import fs from 'node:fs';
import { Blake2b512 } from './blake2b.js';

// BLAKE2b-512 : celui d'OpenSSL quand il existe (Node), sinon la version JavaScript (Electron, dont le BoringSSL
// ne le propose pas). Les deux donnent le même résultat (vérifié dans les tests).
const NATIVE_BLAKE = crypto.getHashes().includes('blake2b512');
export const createBlake2b = () => (NATIVE_BLAKE ? crypto.createHash('blake2b512') : new Blake2b512());

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');

/** Identifiant de clé (8 octets) dérivé de la clé publique : la clé secrète seule suffit pour signer. */
function keyIdOf(rawPublic) {
  return crypto.createHash('sha256').update(rawPublic).digest().subarray(0, 8);
}
const keyIdHex = (id) => Buffer.from(id).reverse().toString('hex').toUpperCase();

/** Dernière ligne utile en base64 d'un texte de clé (accepte le fichier complet ou la seule ligne). */
function base64Line(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^(untrusted|trusted) comment:/i.test(l));
  return lines[0] || '';
}

/** Clé publique minisign → { keyId, key (KeyObject) }. */
export function parsePublicKey(text) {
  const raw = Buffer.from(base64Line(text), 'base64');
  if (raw.length !== 42 || raw.toString('latin1', 0, 2) !== 'Ed') throw new Error('Clé publique de signature illisible.');
  const keyId = raw.subarray(2, 10);
  const key = crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: b64url(raw.subarray(10, 42)) }, format: 'jwk' });
  return { keyId, key };
}

/** Fichier .minisig → { alg, keyId, sig, trusted, globalSig }. */
export function parseSignature(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\r$/, ''));
  const i = lines.findIndex((l) => /^untrusted comment:/i.test(l));
  const sigLine = i >= 0 ? lines[i + 1] : lines.find((l) => l.trim() && !/comment:/i.test(l));
  const tIdx = lines.findIndex((l) => /^trusted comment: ?/i.test(l));
  if (!sigLine || tIdx < 0 || !lines[tIdx + 1]) throw new Error('Signature illisible.');
  const raw = Buffer.from(sigLine.trim(), 'base64');
  const alg = raw.toString('latin1', 0, 2);
  if (raw.length !== 74 || (alg !== 'Ed' && alg !== 'ED')) throw new Error('Signature illisible.');
  const trusted = lines[tIdx].replace(/^trusted comment: ?/i, '');
  const globalSig = Buffer.from(lines[tIdx + 1].trim(), 'base64');
  if (globalSig.length !== 64) throw new Error('Signature illisible.');
  return { alg, keyId: raw.subarray(2, 10), sig: raw.subarray(10, 74), trusted, globalSig };
}

/** BLAKE2b-512 d'un fichier, lu par morceaux (les paquets font plus de 100 Mo). */
export function hashFile(file) {
  return new Promise((resolve, reject) => {
    const h = createBlake2b();
    fs.createReadStream(file)
      .on('data', (d) => h.update(d))
      .on('error', reject)
      .on('end', () => resolve(h.digest()));
  });
}

/**
 * Vérifie une signature. data : contenu (Buffer) ou { hash } (BLAKE2b-512 déjà calculé, signature « ED » seulement).
 * Renvoie { ok: true, trusted } ou { ok: false, error }.
 */
export function verify(data, signatureText, publicKeyText) {
  try {
    const pub = parsePublicKey(publicKeyText);
    const s = parseSignature(signatureText);
    if (!s.keyId.equals(pub.keyId)) return { ok: false, error: 'Signature faite avec une autre clé que celle de Didascalia.' };
    let message;
    if (s.alg === 'ED') message = data && data.hash ? data.hash : createBlake2b().update(data).digest();
    else if (Buffer.isBuffer(data)) message = data;
    else return { ok: false, error: 'Signature sans hachage préalable : non prise en charge pour un fichier.' };
    if (!crypto.verify(null, message, pub.key, s.sig)) return { ok: false, error: 'Signature invalide : le fichier a été modifié ou ne vient pas de la bonne source.' };
    if (!crypto.verify(null, Buffer.concat([s.sig, Buffer.from(s.trusted, 'utf8')]), pub.key, s.globalSig)) {
      return { ok: false, error: 'Commentaire de la signature modifié.' };
    }
    return { ok: true, trusted: s.trusted };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}

/** Vérifie un fichier sur le disque avec le texte de sa signature. */
export async function verifyFile(file, signatureText, publicKeyText) {
  return verify({ hash: await hashFile(file) }, signatureText, publicKeyText);
}

// --- Côté publication : clés et signatures ----------------------------------------------------------

/** Nouvelle paire de clés → { secretPem, publicKeyText, keyIdHex }. */
export function generateKeyPair() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const raw = fromB64url(publicKey.export({ format: 'jwk' }).x);
  const id = keyIdOf(raw);
  const pubText = `untrusted comment: minisign public key ${keyIdHex(id)}\n${Buffer.concat([Buffer.from('Ed'), id, raw]).toString('base64')}\n`;
  return { secretPem: privateKey.export({ format: 'pem', type: 'pkcs8' }), publicKeyText: pubText, keyIdHex: keyIdHex(id) };
}

/** Clé publique minisign correspondant à une clé secrète (PEM). */
export function publicKeyFromSecret(secretPem) {
  const priv = crypto.createPrivateKey(secretPem);
  const raw = fromB64url(crypto.createPublicKey(priv).export({ format: 'jwk' }).x);
  const id = keyIdOf(raw);
  return `untrusted comment: minisign public key ${keyIdHex(id)}\n${Buffer.concat([Buffer.from('Ed'), id, raw]).toString('base64')}\n`;
}

/** Signe un contenu (ou un hachage BLAKE2b-512 déjà calculé) → texte du fichier .minisig. */
export function signHash(hash, secretPem, trustedComment, untrustedComment = 'signature de Didascalia') {
  const priv = crypto.createPrivateKey(secretPem);
  const raw = fromB64url(crypto.createPublicKey(priv).export({ format: 'jwk' }).x);
  const id = keyIdOf(raw);
  const sig = crypto.sign(null, hash, priv);
  const trusted = String(trustedComment).replace(/[\r\n]+/g, ' ');
  const globalSig = crypto.sign(null, Buffer.concat([sig, Buffer.from(trusted, 'utf8')]), priv);
  return `untrusted comment: ${untrustedComment}\n${Buffer.concat([Buffer.from('ED'), id, sig]).toString('base64')}\ntrusted comment: ${trusted}\n${globalSig.toString('base64')}\n`;
}

export async function signFile(file, secretPem, trustedComment) {
  return signHash(await hashFile(file), secretPem, trustedComment);
}
