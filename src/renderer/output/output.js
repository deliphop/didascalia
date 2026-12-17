// Fenêtre de sortie : affiche le surtitre en cours, rien d'autre.
import { createStage } from '../../shared/render.js';

const params = new URLSearchParams(location.search);
const outputId = params.get('output');
const covers = params.get('covers') === '1';
const alpha = params.get('alpha') === '1'; // rendu NDI avec transparence
if (alpha) {
  document.documentElement.style.background = 'transparent';
  document.body.style.background = 'transparent';
}
const stage = createStage(document.getElementById('stage'), { transparent: alpha });
let config = null;
let state = null;

function draw(animate) {
  if (!config || !state) return;
  if (!alpha) document.body.style.background = '#000';
  const contentId = `${state.blackout ? 'noir' : state.currentId}|${state.layoutId}|${state.bgId}`;
  stage.update(config, state, outputId, { animate, contentId });
}

const hideOutputs = () => window.api.invoke('outputs:hide');

// Sortie de secours : Échap, ou Cmd/Ctrl + Maj + P, quand cette fenêtre a le focus.
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' || ((e.metaKey || e.ctrlKey) && e.shiftKey && e.code === 'KeyP')) {
    e.preventDefault();
    hideOutputs();
  }
});

// Si la sortie recouvre l'écran de la régie, on affiche comment la masquer :
// au démarrage, puis à chaque mouvement de souris.
if (covers) {
  const mac = navigator.platform.toLowerCase().includes('mac');
  const banner = document.createElement('div');
  banner.id = 'escape-banner';
  const text = document.createElement('div');
  text.textContent = `Cette sortie recouvre l’écran de la régie. Échap ou ${mac ? '⌘' : 'Ctrl'} + Maj + P pour la masquer.`;
  const btn = document.createElement('button');
  btn.textContent = 'Masquer les sorties';
  btn.addEventListener('click', hideOutputs);
  banner.append(text, btn);
  document.body.append(banner);
  let timer = null;
  const showBanner = (ms) => {
    banner.classList.add('on');
    document.body.classList.add('pointer');
    clearTimeout(timer);
    timer = setTimeout(() => {
      banner.classList.remove('on');
      document.body.classList.remove('pointer');
    }, ms);
  };
  showBanner(10000);
  window.addEventListener('mousemove', () => showBanner(4000));
}

window.api.invoke('output:init').then((init) => {
  config = init.config;
  state = init.state;
  draw(false);
});
window.api.on('show:config', (c) => {
  config = c;
  draw(false);
});
window.api.on('show:state', (s) => {
  state = s;
  draw(true);
});
