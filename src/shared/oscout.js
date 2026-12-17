// Envoi OSC personnalisable : des destinations (Eos, Companion, QLab, Ableton…), des messages déclenchés
// par un événement de la régie ou attachés à un surtitre, avec des variables dans l'adresse et les arguments.
// Fonctions pures : le processus principal s'en sert pour savoir quoi envoyer, l'éditeur pour les tests et l'aide.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v, d = '') => (typeof v === 'string' ? v : v === undefined || v === null ? d : String(v));
const rid = (p) => `${p}${Math.random().toString(36).slice(2, 9)}`;

export const OSC_EVENTS = [
  { id: 'cue', label: 'Surtitre affiché' },
  { id: 'black', label: 'Noir' },
  { id: 'unblack', label: 'Fin du noir' },
  { id: 'empty', label: 'Retour au début (écran vide)' },
  { id: 'change', label: 'Tout changement (surtitre ou noir)' },
];
const EVENT_IDS = new Set(OSC_EVENTS.map((e) => e.id));

export const OSC_ARG_TYPES = [
  { id: 'i', label: 'Entier' },
  { id: 'f', label: 'Décimal' },
  { id: 's', label: 'Texte' },
];

export const OSC_VARIABLES = [
  ['{numero}', 'numéro du surtitre affiché (0 si aucun)'],
  ['{suivant}', 'numéro du surtitre suivant (0 s’il n’y en a pas)'],
  ['{texte}', 'texte affiché, dans la langue de référence, sans balises'],
  ['{texte:de}', 'texte dans une autre langue (son code ou son nom)'],
  ['{personnage}', 'nom du personnage'],
  ['{noir}', '1 au noir, 0 sinon'],
  ['{total}', 'nombre de surtitres du spectacle'],
];

/** Modèles proposés à l'ajout d'un message (adresses et arguments, à adapter). */
export const OSC_TEMPLATES = [
  { id: 'blank', label: 'Message vide', address: '/', args: [] },
  { id: 'companion-var', label: 'Companion · variable « surtitre » = numéro', address: '/custom-variable/surtitre/value', args: [{ type: 's', value: '{numero}' }] },
  { id: 'companion-press', label: 'Companion · appuyer sur un bouton', address: '/location/1/0/0/press', args: [] },
  { id: 'eos-same', label: 'Eos · lancer le cue du même numéro (liste 1)', address: '/eos/cue/1/{numero}/fire', args: [] },
  { id: 'eos-cue', label: 'Eos · lancer un cue précis (liste 1, cue 1)', address: '/eos/cue/1/1/fire', args: [] },
  { id: 'qlab-same', label: 'QLab · lancer le cue du même numéro', address: '/cue/{numero}/start', args: [] },
  { id: 'qlab-cue', label: 'QLab · lancer un cue précis (cue 1)', address: '/cue/1/start', args: [] },
  {
    id: 'didascalia',
    label: 'Retour d’état Didascalia (numéro et texte)',
    address: '/didascalia/current',
    args: [
      { type: 'i', value: '{numero}' },
      { type: 's', value: '{texte}' },
    ],
  },
];

function normalizeArgs(list) {
  return (Array.isArray(list) ? list : [])
    .filter(isObj)
    .slice(0, 16)
    .map((a) => ({ type: ['i', 'f', 's'].includes(a.type) ? a.type : 's', value: str(a.value).slice(0, 500) }));
}

/** Un message : destination, adresse, arguments typés, « seulement au GO » ; un événement s'il n'est pas attaché à un surtitre. */
export function normalizeOscMessage(m, withEvent = true) {
  if (!isObj(m)) return null;
  const out = {
    id: str(m.id) || rid('osc'),
    enabled: m.enabled !== false,
    dest: str(m.dest),
    address: str(m.address).trim().slice(0, 300),
    args: normalizeArgs(m.args),
    goOnly: !!m.goOnly,
  };
  if (withEvent) out.event = EVENT_IDS.has(m.event) ? m.event : 'cue';
  return out;
}

function normalizeDestination(d) {
  if (!isObj(d)) return null;
  const port = Math.round(Number(d.port));
  return {
    id: str(d.id) || rid('dst'),
    name: str(d.name).trim().slice(0, 60) || 'Destination',
    host: str(d.host).trim().slice(0, 200),
    port: port > 0 && port <= 65535 ? port : 0,
    enabled: d.enabled !== false,
  };
}

/**
 * Réglage complet de l'envoi. Sans réglage (fichier d'une version précédente), l'ancien « Renvoyer l'état vers »
 * devient une destination et deux messages, armés, pour que ce qui marchait continue de marcher.
 */
export function normalizeOscOut(input, legacy = {}) {
  if (!isObj(input)) {
    const host = str(legacy.feedbackHost).trim();
    const port = Math.round(Number(legacy.feedbackPort));
    if (host && port > 0 && port <= 65535) {
      return {
        armed: true,
        destinations: [{ id: 'retour', name: 'Retour d’état', host, port, enabled: true }],
        messages: [
          { id: 'retour-current', enabled: true, event: 'change', dest: 'retour', address: '/didascalia/current', args: [{ type: 'i', value: '{numero}' }, { type: 's', value: '{texte}' }], goOnly: false },
          { id: 'retour-black', enabled: true, event: 'change', dest: 'retour', address: '/didascalia/black', args: [{ type: 'i', value: '{noir}' }], goOnly: false },
        ],
      };
    }
    return { armed: false, destinations: [], messages: [] };
  }
  const seen = new Set();
  const destinations = (Array.isArray(input.destinations) ? input.destinations : [])
    .map(normalizeDestination)
    .filter(Boolean)
    .slice(0, 32)
    .map((d) => {
      if (seen.has(d.id)) d.id = rid('dst');
      seen.add(d.id);
      return d;
    });
  const messages = (Array.isArray(input.messages) ? input.messages : [])
    .map((m) => normalizeOscMessage(m, true))
    .filter(Boolean)
    .slice(0, 200);
  return { armed: !!input.armed, destinations, messages };
}

// --- Événements ----------------------------------------------------------------------------------------------

const NAV = new Set(['go', 'auto', 'back', 'goto', 'first', 'black']);

/**
 * Événements entre deux états de la régie. Seules les actions de la régie en produisent (GO, Précédent, Aller au n°,
 * noir, retour au début, suivant automatique) : une modification du texte, une restauration au démarrage, non.
 */
export function oscEvents(prev, next) {
  if (!next || !NAV.has(next.cause)) return [];
  const p = prev || { currentId: null, blackout: false };
  const cueChanged = (p.currentId || null) !== (next.currentId || null);
  const blackChanged = !!p.blackout !== !!next.blackout;
  const ev = [];
  if (cueChanged && next.currentId) ev.push('cue');
  if (cueChanged && !next.currentId) ev.push('empty');
  if (blackChanged) ev.push(next.blackout ? 'black' : 'unblack');
  if (cueChanged || blackChanged) ev.push('change');
  return ev;
}

// --- Variables -----------------------------------------------------------------------------------------------

const plain = (t) => String(t ?? '').replace(/<\/?(i|b)>|<c=[^<>\n]{1,40}>|<\/c>/gi, '');

function findLang(project, ref) {
  const k = String(ref || '').trim().toLowerCase();
  if (!k) return null;
  // Identifiant (« de-a1b2 »), son code (« de ») ou le nom de la langue (« Deutsch »).
  return (
    project.languages.find((l) => l.id.toLowerCase() === k || String(l.name || '').toLowerCase() === k) ||
    project.languages.find((l) => l.id.toLowerCase().split('-')[0] === k) ||
    null
  );
}

/** Valeurs des variables pour un état de la régie. */
export function oscVariables(project, snap) {
  const s = snap || {};
  const cue = s.currentId ? project.cues.find((c) => c.id === s.currentId) : null;
  const ch = cue && cue.character ? (project.characters || []).find((c) => c.id === cue.character) : null;
  return {
    numero: s.number || 0,
    suivant: s.nextNumber || 0,
    total: s.total || 0,
    noir: s.blackout ? 1 : 0,
    personnage: ch ? ch.name : '',
    texte: (ref) => {
      if (!cue) return '';
      const lang = ref ? findLang(project, ref) : findLang(project, project.referenceLanguage) || project.languages[0];
      return lang ? plain(cue.texts[lang.id] || '') : '';
    },
  };
}

/** Remplace les variables d'un modèle : {numero}, {numéro}, {texte:de}… Une variable inconnue reste telle quelle. */
export function expandTemplate(template, vars) {
  return String(template ?? '').replace(/\{(num[eé]ro|suivant|total|noir|personnage|texte)(?::([^{}]{1,40}))?\}/gi, (m, name, param) => {
    const key = name.toLowerCase().replace('é', 'e');
    if (key === 'texte') return vars.texte(param);
    const v = vars[key];
    return v === undefined ? m : String(v);
  });
}

const clampInt = (n) => Math.max(-2147483648, Math.min(2147483647, n));

/** Arguments typés, prêts pour l'encodeur. */
export function typedArgs(args, vars) {
  return (args || []).map((a) => {
    const v = expandTemplate(a.value, vars).trim();
    if (a.type === 'i') {
      const n = Math.round(Number(v.replace(',', '.')));
      return { type: 'i', value: Number.isFinite(n) ? clampInt(n) : 0 };
    }
    if (a.type === 'f') {
      const n = Number(v.replace(',', '.'));
      return { type: 'f', value: Number.isFinite(n) ? n : 0 };
    }
    return { type: 's', value: expandTemplate(a.value, vars) };
  });
}

function buildSend(project, m, vars) {
  const out = project.control.oscOut;
  const dest = out.destinations.find((d) => d.id === m.dest);
  if (!dest) return { error: 'pas de destination' };
  if (!dest.host || !dest.port) return { error: 'destination sans adresse ou sans port', dest };
  const address = expandTemplate(m.address, vars).trim();
  if (!address.startsWith('/')) return { error: 'l’adresse doit commencer par /', dest };
  return { dest, address, args: typedArgs(m.args, vars) };
}

/**
 * Messages à envoyer pour un changement d'état : ceux des événements, puis ceux attachés au surtitre qui s'affiche.
 * Rien si l'envoi n'est pas armé. « Seulement au GO » : ni Précédent, ni Aller au n°.
 */
export function planSends(project, prev, next) {
  const out = project.control && project.control.oscOut;
  if (!out || !out.armed) return [];
  const events = oscEvents(prev, next);
  if (!events.length) return [];
  const fromGo = next.cause === 'go' || next.cause === 'auto';
  const vars = oscVariables(project, next);
  const sends = [];
  const add = (m, source, cueRelated) => {
    if (!m.enabled || (m.goOnly && cueRelated && !fromGo)) return;
    const s = buildSend(project, m, vars);
    if (s.error || !s.dest.enabled) return;
    sends.push({ ...s, source, id: m.id });
  };
  for (const m of out.messages) if (events.includes(m.event)) add(m, 'event', m.event === 'cue');
  if (events.includes('cue')) {
    const cue = project.cues.find((c) => c.id === next.currentId);
    for (const m of (cue && cue.osc) || []) add(m, 'cue', true);
  }
  return sends;
}

/** Un message à tester tout de suite, avec l'état actuel de la régie (même désarmé, même destination inactive). */
export function planTest(project, snap, m) {
  const msg = normalizeOscMessage(m, false);
  if (!msg) return { error: 'message invalide' };
  return buildSend(project, msg, oscVariables(project, snap));
}

/** Résumé lisible d'un message : « Eos · /eos/cue/1/45/fire ». */
export function describeOsc(project, m) {
  const out = project.control && project.control.oscOut;
  const dest = out && out.destinations.find((d) => d.id === m.dest);
  return `${dest ? dest.name : '(sans destination)'} · ${m.address || '/'}${m.args && m.args.length ? ' ' + m.args.map((a) => a.value).join(' ') : ''}`;
}
