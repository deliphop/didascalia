// Construit l'application dans dist/ avec esbuild.
// Usage : node scripts/build.mjs [--watch]
import * as esbuild from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const watch = process.argv.includes('--watch');

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

// Fichiers statiques (HTML, CSS)
const statics = [
  ['src/renderer/editor/index.html', 'editor.html'],
  ['src/renderer/editor/editor.css', 'editor.css'],
  ['src/renderer/output/output.html', 'output.html'],
  ['src/renderer/output/output.css', 'output.css'],
  ['src/renderer/midi/midi.html', 'midi.html'],
  ['src/renderer/remote/remote.html', 'remote.html'],
  ['src/renderer/remote/remote.css', 'remote.css'],
  ['src/renderer/identify/identify.html', 'identify.html'],
];
function copyStatics() {
  for (const [from, to] of statics) cpSync(join(root, from), join(dist, to));
}
copyStatics();

// Charte graphique (interface seulement) : jetons, polices intégrées, symbole.
function copyBrand() {
  const read = (f) => readFileSync(join(root, f), 'utf8');
  writeFileSync(
    join(dist, 'brand.css'),
    [read('src/renderer/brand/fonts.css'), read('charte/tokens.css'), read('src/renderer/brand/overrides.css')].join('\n'),
  );
  mkdirSync(join(dist, 'fonts'), { recursive: true });
  const fonts = [
    ['@fontsource-variable/space-grotesk', 'space-grotesk', 'OFL-Space-Grotesk.txt'],
    ['@fontsource-variable/jetbrains-mono', 'jetbrains-mono', 'OFL-JetBrains-Mono.txt'],
  ];
  for (const [pkg, prefix, license] of fonts) {
    for (const sub of ['latin', 'latin-ext']) {
      const f = `${prefix}-${sub}-wght-normal.woff2`;
      cpSync(join(root, 'node_modules', pkg, 'files', f), join(dist, 'fonts', f));
    }
    cpSync(join(root, 'node_modules', pkg, 'LICENSE'), join(dist, 'fonts', license));
  }
  mkdirSync(join(dist, 'brand'), { recursive: true });
  for (const f of ['didascalia-symbole-nuit.svg', 'didascalia-symbole-clair.svg']) {
    cpSync(join(root, 'charte/logos', f), join(dist, 'brand', f));
  }
}
copyBrand();

// Mises à jour : clé publique de signature et dépôt GitHub des versions publiées. Sans les deux (construction locale),
// l'application ne cherche pas de mises à jour. Le dépôt vient de DIDASCALIA_DEPOT (« compte/nom », fourni par GitHub
// lors de la publication) ou du champ « repository » de package.json.
function writeUpdateConfig() {
  const pub = join(root, 'build', 'minisign.pub');
  if (existsSync(pub)) cpSync(pub, join(dist, 'minisign.pub'));
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const repo = typeof pkg.repository === 'string' ? pkg.repository : (pkg.repository && pkg.repository.url) || '';
  const fromPkg = (repo.match(/github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?$/) || [])[1] || '';
  const depot = (process.env.DIDASCALIA_DEPOT || fromPkg).trim();
  if (depot) writeFileSync(join(dist, 'depot.json'), JSON.stringify({ depot }));
  const ok = depot && existsSync(pub);
  console.log(ok ? `Mises à jour : ${depot}` : `Mises à jour non configurées (${!depot ? 'dépôt inconnu' : 'pas de build/minisign.pub'}).`);
}
writeUpdateConfig();

const common = { bundle: true, sourcemap: 'linked', logLevel: 'info', legalComments: 'none' };

const builds = [
  // Processus principal (Node, CommonJS). Les dépendances npm restent dans node_modules.
  {
    ...common,
    entryPoints: [join(root, 'src/main/main.js')],
    outfile: join(dist, 'main.cjs'),
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    // Tout est regroupé dans main.cjs : l'application livrée n'a pas besoin de node_modules.
    external: ['electron', 'bufferutil', 'utf-8-validate', 'grandi'],
  },
  {
    ...common,
    entryPoints: [join(root, 'src/main/preload.js')],
    outfile: join(dist, 'preload.cjs'),
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron'],
  },
  // Interfaces (navigateur)
  ...[
    ['src/renderer/editor/main.jsx', 'editor.js'],
    ['src/renderer/output/output.js', 'output.js'],
    ['src/renderer/midi/midi.js', 'midi.js'],
    ['src/renderer/remote/remote.js', 'remote.js'],
    ['src/renderer/identify/identify.js', 'identify.js'],
  ].map(([entry, out]) => ({
    ...common,
    entryPoints: [join(root, entry)],
    outfile: join(dist, out),
    platform: 'browser',
    format: 'iife',
    target: 'chrome120',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    loader: { '.js': 'jsx' },
  })),
];

if (watch) {
  for (const b of builds) {
    const ctx = await esbuild.context(b);
    await ctx.watch();
  }
  console.log('Surveillance active…');
} else {
  await Promise.all(builds.map((b) => esbuild.build(b)));
}
