// Envoi OSC : réglages, événements, variables, messages à envoyer, encodage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeOscOut, oscEvents, oscVariables, expandTemplate, typedArgs, planSends, planTest } from '../src/shared/oscout.js';
import { defaultProject, makeTitle, makeLanguage, addLanguage, normalizeProject, removeLanguage, cellScale } from '../src/shared/model.js';
import { encodeMessage, decodePacket } from '../src/main/osc.js';

function project() {
  let p = defaultProject();
  p = addLanguage(p, makeLanguage('Deutsch', 'de'));
  const de = p.languages[1].id;
  p.characters = [{ id: 'c1', name: 'Hamlet', color: '' }];
  p.cues = [
    { ...makeTitle({ fr: 'Bonjour <i>à tous</i>', [de]: 'Hallo' }), id: 't1', character: 'c1' },
    { ...makeTitle({ fr: 'Deux', [de]: 'Zwei' }), id: 't2', osc: [{ id: 'm1', dest: 'eos', address: '/eos/cue/1/45/fire', args: [], goOnly: true }] },
    { ...makeTitle({ fr: 'Trois', [de]: 'Drei' }), id: 't3' },
  ];
  p.control = {
    ...p.control,
    oscOut: {
      armed: true,
      destinations: [
        { id: 'eos', name: 'Eos', host: '127.0.0.1', port: 8000, enabled: true },
        { id: 'comp', name: 'Companion', host: '127.0.0.1', port: 12321, enabled: true },
      ],
      messages: [
        { id: 'e1', event: 'cue', dest: 'comp', address: '/custom-variable/surtitre/value', args: [{ type: 's', value: '{numero}' }] },
        { id: 'e2', event: 'black', dest: 'comp', address: '/location/1/0/1/press', args: [] },
      ],
    },
  };
  return normalizeProject(p);
}
const snap = (over) => ({ currentId: null, number: null, nextNumber: null, total: 3, blackout: false, cause: 'go', ...over });

test('Ancien « Renvoyer l’état vers » : devient une destination et deux messages, armés', () => {
  const p = defaultProject();
  const n = normalizeProject({ ...p, control: { ...p.control, oscOut: undefined, feedbackHost: '10.0.0.5', feedbackPort: 9000 } });
  const o = n.control.oscOut;
  assert.equal(o.armed, true);
  assert.deepEqual(o.destinations.map((d) => [d.host, d.port]), [['10.0.0.5', 9000]]);
  assert.deepEqual(o.messages.map((m) => m.address), ['/didascalia/current', '/didascalia/black']);
  assert.equal(n.control.feedbackHost, '', 'l’ancien réglage n’est pas gardé en double');
  // Sans ancien réglage : rien, désarmé
  const vide = normalizeProject(defaultProject()).control.oscOut;
  assert.deepEqual(vide, { armed: false, destinations: [], messages: [] });
  // Valeurs invalides nettoyées
  const bad = normalizeOscOut({ armed: 1, destinations: [{ id: 'a', port: 99999 }, { id: 'a', host: 'x', port: '53000' }, 'n'], messages: [{ event: 'nope', args: [{ type: 'z', value: 3 }] }] });
  assert.equal(bad.destinations[0].port, 0);
  assert.notEqual(bad.destinations[1].id, 'a', 'identifiant en double régénéré');
  assert.equal(bad.destinations[1].port, 53000);
  assert.equal(bad.messages[0].event, 'cue');
  assert.deepEqual(bad.messages[0].args, [{ type: 's', value: '3' }]);
});

test('Événements : seulement les actions de la régie', () => {
  assert.deepEqual(oscEvents(null, snap({ currentId: 't1' })), ['cue', 'change']);
  assert.deepEqual(oscEvents(snap({ currentId: 't1' }), snap({ currentId: 't1', blackout: true, cause: 'black' })), ['black', 'change']);
  assert.deepEqual(oscEvents(snap({ currentId: 't1', blackout: true }), snap({ currentId: 't2', cause: 'go' })), ['cue', 'unblack', 'change']);
  assert.deepEqual(oscEvents(snap({ currentId: 't2' }), snap({ currentId: null, cause: 'first' })), ['empty', 'change']);
  assert.deepEqual(oscEvents(snap({ currentId: 't1' }), snap({ currentId: 't2', cause: 'update' })), [], 'une modification du projet n’envoie rien');
  assert.deepEqual(oscEvents(null, snap({ currentId: 't2', blackout: true, cause: 'restore' })), [], 'pas d’envoi au démarrage');
  assert.deepEqual(oscEvents(snap({ currentId: 't2' }), snap({ currentId: 't2', cause: 'goto' })), [], 'même surtitre : rien');
});

test('Variables dans l’adresse et les arguments', () => {
  const p = project();
  const v = oscVariables(p, snap({ currentId: 't1', number: 1, nextNumber: 2 }));
  assert.equal(expandTemplate('/eos/cue/1/{numero}/fire', v), '/eos/cue/1/1/fire');
  assert.equal(expandTemplate('{numéro}·{suivant}·{total}·{noir}', v), '1·2·3·0');
  assert.equal(expandTemplate('{texte}', v), 'Bonjour à tous', 'langue de référence, sans balises');
  assert.equal(expandTemplate('{texte:de} / {texte:Deutsch}', v), 'Hallo / Hallo', 'par code ou par nom');
  assert.equal(expandTemplate('{personnage}', v), 'Hamlet');
  assert.equal(expandTemplate('{inconnue}', v), '{inconnue}', 'une variable inconnue reste visible');
  assert.deepEqual(typedArgs([{ type: 'i', value: '{numero}' }, { type: 'f', value: '1,5' }, { type: 's', value: 'n° {numero}' }, { type: 'i', value: 'abc' }], v), [
    { type: 'i', value: 1 },
    { type: 'f', value: 1.5 },
    { type: 's', value: 'n° 1' },
    { type: 'i', value: 0 },
  ]);
});

test('Messages à envoyer : armé, événements, messages du surtitre, « seulement au GO »', () => {
  const p = project();
  const go2 = planSends(p, snap({ currentId: 't1', number: 1 }), snap({ currentId: 't2', number: 2, cause: 'go' }));
  assert.deepEqual(
    go2.map((m) => [m.dest.name, m.address, m.args.map((a) => a.value).join(',')]),
    [
      ['Companion', '/custom-variable/surtitre/value', '2'],
      ['Eos', '/eos/cue/1/45/fire', ''],
    ],
  );
  const back2 = planSends(p, snap({ currentId: 't3', number: 3 }), snap({ currentId: 't2', number: 2, cause: 'back' }));
  assert.deepEqual(back2.map((m) => m.address), ['/custom-variable/surtitre/value'], 'Précédent : pas le message « au GO »');
  const auto2 = planSends(p, snap({ currentId: 't1' }), snap({ currentId: 't2', number: 2, cause: 'auto' }));
  assert.equal(auto2.length, 2, 'le suivant automatique compte comme un GO');
  const black = planSends(p, snap({ currentId: 't2' }), snap({ currentId: 't2', blackout: true, cause: 'black' }));
  assert.deepEqual(black.map((m) => m.address), ['/location/1/0/1/press']);
  // Désarmé : rien
  const off = { ...p, control: { ...p.control, oscOut: { ...p.control.oscOut, armed: false } } };
  assert.deepEqual(planSends(off, snap({ currentId: 't1' }), snap({ currentId: 't2', cause: 'go' })), []);
  // Destination inactive : ses messages ne partent pas
  const noEos = { ...p, control: { ...p.control, oscOut: { ...p.control.oscOut, destinations: p.control.oscOut.destinations.map((d) => (d.id === 'eos' ? { ...d, enabled: false } : d)) } } };
  assert.equal(planSends(noEos, snap({ currentId: 't1' }), snap({ currentId: 't2', cause: 'go' })).length, 1);
  // Test : part même désarmé, refuse une adresse sans « / »
  assert.equal(planTest(off, snap({ currentId: 't2', number: 2 }), { dest: 'eos', address: '/x/{numero}', args: [] }).address, '/x/2');
  assert.match(planTest(off, snap({}), { dest: 'eos', address: 'x', args: [] }).error, /commencer par/);
  assert.match(planTest(off, snap({}), { dest: 'zzz', address: '/x', args: [] }).error, /destination/);
});

test('Encodage OSC : arguments typés', () => {
  const buf = encodeMessage('/test', [{ type: 'i', value: 42 }, { type: 'f', value: 1.5 }, { type: 's', value: 'Ça va' }, { type: 'i', value: 1e12 }]);
  const [m] = decodePacket(buf);
  assert.equal(m.address, '/test');
  assert.deepEqual(m.args, [42, 1.5, 'Ça va', 2147483647]);
});

test('Taille de cellule : bornée, 100 % n’est pas gardé, suit la suppression d’une langue', () => {
  let p = defaultProject();
  p = addLanguage(p, makeLanguage('Deutsch', 'de'));
  const de = p.languages[1].id;
  p.cues = [{ ...makeTitle({ fr: 'a', [de]: 'b' }), id: 't1', sizes: { fr: 125, [de]: 100, xx: 80 } }, { ...makeTitle({ fr: 'c' }), id: 't2', sizes: { fr: 999 } }];
  const n = normalizeProject(p);
  assert.deepEqual(n.cues[0].sizes, { fr: 125 });
  assert.equal(n.cues[1].sizes, undefined);
  assert.equal(cellScale(n.cues[0], 'fr'), 1.25);
  assert.equal(cellScale(n.cues[0], de), 1);
  const without = removeLanguage({ ...n, cues: [{ ...n.cues[0], sizes: { fr: 125, [de]: 80 } }] }, de);
  assert.deepEqual(without.cues[0].sizes, { fr: 125 });
});
