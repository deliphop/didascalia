// Lance les tests des mises à jour dans le Node d'Electron (BoringSSL, sans BLAKE2b natif), comme dans l'application.
// Usage : npm run test:electron
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const electron = createRequire(import.meta.url)('electron'); // chemin de l'exécutable
const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
delete env.NODE_OPTIONS; // certaines options de Node ne sont pas acceptées par Electron
const r = spawnSync(electron, ['test/maj.test.js'], { stdio: 'inherit', env });
process.exit(r.status ?? 1);
