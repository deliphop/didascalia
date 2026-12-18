// Écrit la liste des fichiers d'une version (didascalia-maj.json) dans un dossier de paquets, et le texte de la page de
// la version sur GitHub (markdown : quel fichier télécharger, installation, nouveautés) dans un fichier à part.
//   node scripts/manifest.mjs DOSSIER [NOTES.md]
// Les notes viennent de la section « ## Nouveautés de la X.Y » (ou « X.Y.Z ») du README.
// Le manifeste est ensuite signé comme les paquets : node scripts/signature.mjs signer DOSSIER/*
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.resolve(process.argv[2] || path.join(root, 'release'));
const notesFile = path.resolve(process.argv[3] || path.join(root, 'notes-de-version.md'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const v = pkg.version;
const NAME = pkg.productName || 'Didascalia';

// Nom de chaque paquet, par système (mêmes noms que scripts/package-mac.mjs et la configuration electron-builder).
const WANTED = {
  'darwin-arm64': `${NAME}-${v}-mac-AppleSilicon.zip`,
  'darwin-x64': `${NAME}-${v}-mac-Intel.zip`,
  'win32-x64': `${NAME}-${v}-Windows-installation.exe`,
  'linux-x64': `${NAME}-${v}-Linux.deb`,
};

/** Section du README pour cette version, en markdown. */
export function notesFor(readme, version) {
  const [maj, min] = version.split('.');
  const lines = readme.split('\n');
  // La section du numéro exact (« 0.8.1 ») passe avant celle de la série (« 0.8 »).
  let start = lines.findIndex((l) => l.trim() === `## Nouveautés de la ${version}`);
  if (start < 0) start = lines.findIndex((l) => l.trim() === `## Nouveautés de la ${maj}.${min}`);
  if (start < 0) return '';
  const end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n').trim();
}

/** Markdown simple → texte lisible dans la fenêtre de mise à jour. */
export function plainText(md) {
  return md
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^> ?/gm, '')
    .replace(/^[-*] /gm, '• ')
    .replace(/^\s+[-*] /gm, '   – ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const SYSTEMS = {
  'darwin-arm64': 'Mac à puce Apple (M1, M2, M3, M4…)',
  'darwin-x64': 'Mac à processeur Intel',
  'win32-x64': 'Windows',
  'linux-x64': 'Linux (Ubuntu, Debian)',
};

/**
 * Texte de la page d'une version sur GitHub : quel fichier télécharger, comment l'installer, puis les nouveautés.
 * files : { 'darwin-arm64': nom du fichier, … } (seuls les systèmes publiés apparaissent) ; whatsNew : section du README ;
 * publicKey : texte de build/minisign.pub (pour la commande de vérification à la main).
 */
export function releaseNotes({ files, whatsNew = '', publicKey = '' }) {
  const out = [];
  out.push('## Quel fichier télécharger', '', '| Système | Fichier |', '| --- | --- |');
  for (const [key, label] of Object.entries(SYSTEMS)) if (files[key]) out.push(`| ${label} | \`${files[key]}\` |`);
  out.push(
    '',
    'Les fichiers `.minisig` et `didascalia-maj.json` servent aux mises à jour automatiques : inutile de les télécharger. « Source code » contient le code, pas l’application.',
    '',
    '**Didascalia est déjà installé ?** Il propose cette version de lui-même (bandeau en mode Édition, ou menu Aide › Rechercher une mise à jour…) : rien à télécharger ici.',
    '',
    '## Première installation',
    '',
    'Installez les fichiers de cette page : ce sont eux qui savent se mettre à jour. Les versions suivantes s’installeront depuis Didascalia.',
  );
  if (files['darwin-arm64'] || files['darwin-x64']) {
    out.push(
      '',
      '### Mac',
      '',
      '1. Dézippez le fichier et glissez `Didascalia.app` dans le dossier **Applications**.',
      '2. Didascalia n’est pas signé par Apple. Ouvrez le **Terminal** et lancez ces deux commandes :',
      '',
      '   ```',
      '   xattr -cr /Applications/Didascalia.app',
      '   codesign --force --deep --sign - /Applications/Didascalia.app',
      '   ```',
      '',
      '3. Lancez Didascalia. S’il est encore bloqué : **Réglages Système › Confidentialité et sécurité › Ouvrir quand même**.',
      '4. Acceptez l’accès au **réseau local** : sans lui, l’OSC, la télécommande web et le NDI ne fonctionnent pas.',
    );
  }
  if (files['win32-x64']) {
    out.push(
      '',
      '### Windows',
      '',
      '1. Lancez l’installateur. À l’avertissement « Windows a protégé votre ordinateur », cliquez sur **Informations complémentaires**, puis sur **Exécuter quand même**.',
      '2. Choisissez l’installation **pour vous seulement** : les mises à jour s’installeront ensuite sans droits d’administrateur.',
      '3. Si le pare-feu le demande, autorisez Didascalia sur le **réseau privé**.',
    );
  }
  if (files['linux-x64']) {
    out.push(
      '',
      '### Linux',
      '',
      `1. Dans un terminal, depuis le dossier du fichier : \`sudo apt install ./${files['linux-x64']}\``,
      '2. Lancez Didascalia depuis le menu des applications.',
    );
  }
  if (whatsNew.trim()) out.push('', '## Nouveautés', '', whatsNew.trim());
  // Clé publique : la ligne en base64 du fichier (la première est un commentaire).
  const key = String(publicKey)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l && !/comment:/i.test(l));
  out.push(
    '',
    '---',
    '',
    'Chaque fichier est accompagné de sa signature `.minisig`. Didascalia vérifie les mises à jour automatiquement. Pour vérifier un fichier à la main :',
    '',
    '```',
    `minisign -Vm FICHIER -P ${key || '<clé publique : build/minisign.pub dans le dépôt>'}`,
    '```',
    '',
  );
  return out.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = {};
  const sizes = {};
  for (const [key, name] of Object.entries(WANTED)) {
    const f = path.join(dir, name);
    if (!fs.existsSync(f)) continue;
    files[key] = name;
    sizes[key] = fs.statSync(f).size;
  }
  const missing = Object.keys(WANTED).filter((k) => !files[k]);
  if (!Object.keys(files).length) {
    console.error(`✗ Aucun paquet de la version ${v} dans ${dir}.`);
    process.exit(1);
  }
  if (missing.length) console.warn(`⚠ Paquets absents : ${missing.join(', ')} (ces ordinateurs ne verront pas cette version).`);
  const md = notesFor(fs.readFileSync(path.join(root, 'README.md'), 'utf8'), v);
  if (!md) console.warn(`⚠ Pas de section « ## Nouveautés de la ${v} » dans le README : notes vides.`);
  const manifest = { version: v, date: new Date().toISOString().slice(0, 10), notes: plainText(md), files, sizes };
  fs.writeFileSync(path.join(dir, 'didascalia-maj.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const pubFile = path.join(root, 'build', 'minisign.pub');
  fs.writeFileSync(notesFile, releaseNotes({ files, whatsNew: md, publicKey: fs.existsSync(pubFile) ? fs.readFileSync(pubFile, 'utf8') : '' }));
  console.log(`✓ didascalia-maj.json (${v}) : ${Object.keys(files).join(', ')}`);
}
