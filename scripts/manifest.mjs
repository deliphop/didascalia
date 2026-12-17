// Écrit la liste des fichiers d'une version (didascalia-maj.json) dans un dossier de paquets, et ses notes (markdown,
// pour la page de la version sur GitHub) dans un fichier à part.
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
  const heads = [`## Nouveautés de la ${version}`, `## Nouveautés de la ${maj}.${min}`];
  const start = lines.findIndex((l) => heads.includes(l.trim()));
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
  fs.writeFileSync(
    notesFile,
    `${md}\n\n---\nChaque fichier est accompagné de sa signature \`.minisig\`. Didascalia vérifie les mises à jour automatiquement ; ` +
      'pour vérifier un fichier à la main : `minisign -Vm FICHIER -P <clé publique du dépôt>`.\n',
  );
  console.log(`✓ didascalia-maj.json (${v}) : ${Object.keys(files).join(', ')}`);
}
