// Vérifie qu'une police est disponible sur cet ordinateur (ou intégrée au projet).

const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-sans-serif', 'ui-serif', 'ui-monospace']);
const cache = new Map();

export function families(fontFamily) {
  return String(fontFamily || '')
    .split(',')
    .map((f) => f.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean);
}

/** Compare la largeur d'un texte dans la police demandée et dans des polices de repli. */
export function fontInstalled(name) {
  if (GENERIC.has(name.toLowerCase())) return true;
  if (cache.has(name)) return cache.get(name);
  const ctx = document.createElement('canvas').getContext('2d');
  const sample = 'mmmmmmmmmmlliWWQ@#éàü 0123';
  let installed = false;
  for (const fb of ['monospace', 'serif', 'sans-serif']) {
    ctx.font = `72px ${fb}`;
    const base = ctx.measureText(sample).width;
    ctx.font = `72px "${name}", ${fb}`;
    if (ctx.measureText(sample).width !== base) {
      installed = true;
      break;
    }
  }
  cache.set(name, installed);
  return installed;
}

/**
 * État de la police principale du projet :
 * { name, ok, embedded, used } — used = police réellement utilisée à l'écran.
 */
export function fontStatus(project) {
  const list = families(project.style.fontFamily);
  const embedded = new Set((project.fonts || []).map((f) => f.family));
  const name = list[0] || 'sans-serif';
  const avail = (n) => embedded.has(n) || fontInstalled(n);
  const used = list.find(avail) || 'police par défaut du système';
  return { name, ok: avail(name), embedded: embedded.has(name), used };
}
