// État réel d'une sortie, pour la régie : où part l'image, et si quelqu'un la reçoit.
// L'aperçu montre ce que Didascalia envoie ; cet état dit si l'envoi a lieu (fenêtre ouverte, sur quel écran, NDI reçu).
// Il ne sait pas ce que le projecteur affiche vraiment (câble, source choisie sur le mélangeur…).
import { ndiSizeIssue } from './model.js';

/**
 * Niveaux : 'ok' (ça part), 'off' (arrêté parce que les sorties sont masquées), 'idle' (ça part, mais vers personne
 * ou vers une fenêtre de test), 'warn' (ça devrait partir et ça ne part pas).
 * Renvoie { screen, ndi } : chacun nul si la sortie n'est pas concernée, sinon { level, short, text }.
 *   visible : sorties affichées ; windows : [{ outputId, displayId }] ; displays : écrans branchés ; ndi : état NDI.
 */
export function outputStatus(o, { visible = false, windows = [], displays = [], ndi = null } = {}) {
  let screen = null;
  let net = null;
  if (o.send !== 'ndi') {
    const win = windows.find((w) => w.outputId === o.id);
    if (!visible) screen = { level: 'off', short: 'Écran', text: 'Écran : sorties masquées' };
    else if (!win) screen = { level: 'warn', short: 'Fenêtre fermée', text: 'Écran : la fenêtre de cette sortie est fermée' };
    else if (!o.display) screen = { level: 'idle', short: 'Fenêtre de test', text: 'Écran : fenêtre de test (aucun écran choisi)' };
    else if (win.displayId === null || win.displayId === undefined) {
      screen = { level: 'warn', short: 'Écran non branché', text: `Écran « ${o.display.label || '?'} » non branché : l’image est dans une fenêtre ordinaire` };
    } else {
      const d = displays.find((x) => x.id === win.displayId);
      const name = d ? `Écran ${d.index}` : 'Écran';
      screen = { level: 'ok', short: name, text: d ? `${name} — ${d.label} (${d.pixels.width} × ${d.pixels.height})` : 'Écran : plein écran' };
    }
  }
  if (o.send === 'ndi' || o.send === 'both') {
    const e = ndi && Array.isArray(ndi.outputs) ? ndi.outputs.find((x) => x.outputId === o.id) : null;
    if (!visible) net = { level: 'off', short: 'NDI', text: 'NDI : arrêté (sorties masquées)' };
    else if (e && e.error) net = { level: 'warn', short: 'NDI en erreur', text: `NDI : ${e.error}` };
    else if (!e && ndi && ndi.error) net = { level: 'warn', short: 'NDI indisponible', text: `NDI indisponible : ${ndi.error}` };
    else if (!e) net = { level: 'idle', short: 'NDI…', text: 'NDI : démarrage' };
    else if (!e.active) net = { level: 'warn', short: 'NDI arrêté', text: 'NDI : l’envoi est arrêté' };
    else {
      const n = Number(e.connections);
      if (Number.isFinite(n) && n > 0) net = { level: 'ok', short: `NDI ${n}`, text: `NDI : ${n} récepteur${n > 1 ? 's' : ''} connecté${n > 1 ? 's' : ''}` };
      else if (Number.isFinite(n)) net = { level: 'idle', short: 'NDI 0', text: 'NDI : envoi en cours, aucun récepteur connecté' };
      else net = { level: 'ok', short: 'NDI', text: 'NDI : envoi en cours' };
    }
    // Taille qui n'est pas une taille vidéo : beaucoup de récepteurs étirent l'image.
    const issue = ndiSizeIssue(o);
    if (issue && net.level !== 'off') {
      net = {
        level: net.level === 'ok' ? 'idle' : net.level,
        short: net.short,
        text: `${net.text} · ${issue === 'odd' ? 'taille impaire (une ligne perdue)' : 'taille non vidéo (image souvent étirée)'}`,
      };
    }
  }
  return { screen, ndi: net };
}

/** Pire niveau des deux états (pour le contour d'une vignette). */
export function worstLevel(st) {
  const order = ['ok', 'off', 'idle', 'warn'];
  return [st.screen, st.ndi].filter(Boolean).reduce((w, x) => (order.indexOf(x.level) > order.indexOf(w) ? x.level : w), 'ok');
}
