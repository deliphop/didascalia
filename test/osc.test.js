import test from 'node:test';
import assert from 'node:assert/strict';
import { oscToCommand } from '../src/main/osc.js';

test('OSC : préfixe /didascalia, ancien préfixe /surtitreur, ou aucun', () => {
  for (const address of ['/didascalia/go', '/surtitreur/go', '/go', '/Didascalia/GO']) {
    assert.deepEqual(oscToCommand({ address, args: [] }), { cmd: 'go' }, address);
  }
  assert.deepEqual(oscToCommand({ address: '/didascalia/goto/12', args: [] }), { cmd: 'goto', arg: 12 });
  assert.equal(oscToCommand({ address: '/didascalia/go', args: [0] }), null, 'relâchement TouchOSC ignoré');
});

test('OSC : /didascalia/revoir marque le surtitre en cours', () => {
  assert.deepEqual(oscToCommand({ address: '/didascalia/revoir', args: [] }), { cmd: 'review' });
  assert.deepEqual(oscToCommand({ address: '/review', args: [1] }), { cmd: 'review' });
  assert.equal(oscToCommand({ address: '/didascalia/revoir', args: [0] }), null, 'relâchement ignoré');
});
