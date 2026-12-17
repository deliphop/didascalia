// Génère les icônes de l'application depuis la charte (charte/logos/didascalia-icone-app.svg).
//   build/icon.icns : macOS. Le carré arrondi occupe 824 px sur 1024 (gabarit Apple depuis Big Sur),
//                     sinon l'icône paraît plus grosse que les autres dans le Dock.
//   build/icon.ico  : Windows, 16 à 256 px, pleine taille.
//   build/icon.png  : 1024 px, pleine taille (Linux, aperçus).
// Outils nécessaires (au moment de générer seulement) : rsvg-convert et ImageMagick (convert).
// Usage : npm run icons
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const svg = join(root, 'charte/logos/didascalia-icone-app.svg');
const out = join(root, 'build');
const tmp = mkdtempSync(join(tmpdir(), 'icones-'));

const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'ignore', 'inherit'] });
const png = (name) => join(tmp, name);

// Rendu net à 2048 px, puis réductions (au-dessous de 32 px, la grille devient un triangle dégradé : prévu par la charte).
run('rsvg-convert', ['-w', '2048', '-h', '2048', svg, '-o', png('full.png')]);
run('convert', [png('full.png'), '-filter', 'Lanczos', '-resize', '824x824', '-background', 'none', '-gravity', 'center', '-extent', '1024x1024', png('mac.png')]);

const resized = (src, size) => {
  const f = png(`${src}-${size}.png`);
  run('convert', [png(`${src}.png`), '-filter', 'Lanczos', '-resize', `${size}x${size}`, '-strip', `PNG32:${f}`]);
  return readFileSync(f);
};

// --- ICNS (macOS) : entrées PNG.
const icnsTypes = [
  ['icp4', 16], ['icp5', 32], ['icp6', 64], ['ic07', 128], ['ic08', 256], ['ic09', 512], ['ic10', 1024],
  ['ic11', 32], ['ic12', 64], ['ic13', 256], ['ic14', 512],
];
const entries = icnsTypes.map(([type, size]) => {
  const data = resized('mac', size);
  const head = Buffer.alloc(8);
  head.write(type, 0, 'ascii');
  head.writeUInt32BE(data.length + 8, 4);
  return Buffer.concat([head, data]);
});
const body = Buffer.concat(entries);
const icnsHead = Buffer.alloc(8);
icnsHead.write('icns', 0, 'ascii');
icnsHead.writeUInt32BE(body.length + 8, 4);
writeFileSync(join(out, 'icon.icns'), Buffer.concat([icnsHead, body]));

// --- ICO (Windows) : entrées PNG (Windows Vista et suivants).
const icoSizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
const images = icoSizes.map((s) => resized('full', s));
const dir = Buffer.alloc(6 + 16 * images.length);
dir.writeUInt16LE(0, 0);
dir.writeUInt16LE(1, 2);
dir.writeUInt16LE(images.length, 4);
let offset = dir.length;
images.forEach((img, i) => {
  const s = icoSizes[i];
  const e = 6 + 16 * i;
  dir.writeUInt8(s >= 256 ? 0 : s, e);
  dir.writeUInt8(s >= 256 ? 0 : s, e + 1);
  dir.writeUInt8(0, e + 2);
  dir.writeUInt8(0, e + 3);
  dir.writeUInt16LE(1, e + 4);
  dir.writeUInt16LE(32, e + 6);
  dir.writeUInt32LE(img.length, e + 8);
  dir.writeUInt32LE(offset, e + 12);
  offset += img.length;
});
writeFileSync(join(out, 'icon.ico'), Buffer.concat([dir, ...images]));

// --- PNG
writeFileSync(join(out, 'icon.png'), resized('full', 1024));
writeFileSync(join(out, 'icon-512.png'), resized('full', 512));

rmSync(tmp, { recursive: true, force: true });
console.log('Icônes générées dans build/ : icon.icns, icon.ico, icon.png, icon-512.png');
