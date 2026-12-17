// Construit les applications macOS (Apple Silicon et Intel) et leurs archives .zip.
// Fonctionne aussi depuis Linux ou Windows : l'application n'est pas signée par un développeur Apple,
// voir LISEZMOI.md pour la première ouverture (xattr + signature locale).
// Usage : npm run dist:mac   (après npm run build)
import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const out = join(root, 'release', 'mac');
const NAME = 'Didascalia';
const KEEP_LOCALES = new Set(['fr', 'de', 'it', 'en', 'en_GB']);

if (!existsSync(join(root, 'dist', 'main.cjs'))) throw new Error('Lancer « npm run build » d’abord.');
// Sans ses binaires NDI, l'application Mac d'une architecture serait livrée sans sortie NDI : on s'arrête.
for (const a of ['arm64', 'x64']) {
  if (!existsSync(join(root, 'node_modules', '@grandi', `darwin-${a}`, 'grandi.node'))) {
    throw new Error(`Binaires NDI absents pour darwin-${a} : npm install --no-save --force @grandi/darwin-arm64 @grandi/darwin-x64`);
  }
}

const targets = [
  ['arm64', 'mac-AppleSilicon'],
  ['x64', 'mac-Intel'],
];

for (const [arch, label] of targets) {
  const other = arch === 'arm64' ? 'x64' : 'arm64';
  const [appDir] = await packager({
    dir: root,
    out,
    overwrite: true,
    platform: 'darwin',
    arch,
    name: NAME,
    executableName: NAME,
    appBundleId: pkg.build.appId,
    appVersion: pkg.version,
    buildVersion: pkg.version,
    appCopyright: pkg.build.copyright,
    appCategoryType: 'public.app-category.productivity',
    darwinDarkModeSupport: true,
    icon: join(root, 'build', 'icon.icns'),
    extendInfo: join(root, 'build', 'Info-extra.plist'),
    prune: true,
    asar: { unpackDir: '{node_modules/grandi,node_modules/@grandi,node_modules/node-gyp-build}' },
    ignore: [
      /^\/(src|scripts|test|release|build|charte|exemples|\.git|\.gitignore|\.vscode)(\/|$)/,
      /\.map$/,
      /^\/README\.md$/,
      new RegExp(`^/node_modules/@grandi/(linux-|win32-|darwin-${other})`),
    ],
  });

  // Langues de l'interface système (menus, boîtes de dialogue) : on ne garde que celles utiles en Suisse.
  const res = join(appDir, `${NAME}.app`, 'Contents', 'Resources');
  for (const d of readdirSync(res)) {
    if (d.endsWith('.lproj') && !KEEP_LOCALES.has(d.replace('.lproj', ''))) rmSync(join(res, d), { recursive: true, force: true });
  }

  // Sur un Mac (publication par GitHub), signature locale « ad hoc » : l'application est cohérente dès le départ.
  // Ce n'est pas une signature de développeur Apple : la première ouverture demande toujours xattr (voir LISEZMOI.md).
  if (process.platform === 'darwin') {
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', join(appDir, `${NAME}.app`)], { stdio: 'inherit' });
  }

  const zip = join(root, 'release', `${NAME}-${pkg.version}-${label}.zip`);
  rmSync(zip, { force: true });
  // -y garde les liens symboliques des frameworks, indispensables sur macOS.
  execFileSync('zip', ['-qry', zip, `${NAME}.app`], { cwd: appDir, stdio: 'inherit' });
  console.log(`→ ${zip}`);
}
