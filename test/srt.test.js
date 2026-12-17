import { test } from 'node:test';
import assert from 'node:assert/strict';
import { segmentsFromRecording, estimatedSegments, buildSrt, srtTime, msOfDay } from '../src/shared/srt.js';
import { normalizeProject, defaultProject } from '../src/shared/model.js';

const rec = {
  durationMs: 20000,
  startEpoch: new Date(2026, 1, 3, 20, 0, 0, 0).getTime(),
  events: [
    { t: 0, kind: 'clear' },
    { t: 1000, kind: 'show', cueId: 'a', number: 1, texts: { fr: 'Bonjour', de: 'Guten Tag' } },
    { t: 4000, kind: 'show', cueId: 'b', number: 2, texts: { fr: '<i>Au revoir</i>', de: 'Tschüss' } },
    { t: 6000, kind: 'show', cueId: 'c', number: 3, texts: { fr: 'Éclair', de: 'Blitz' } }, // 100 ms : ignoré
    { t: 6100, kind: 'show', cueId: 'd', number: 4, texts: { fr: 'Ligne 1\nLigne 2', de: '' } },
    { t: 9000, kind: 'black' },
    { t: 12000, kind: 'show', cueId: 'd', number: 4, texts: { fr: 'Ligne 1\nLigne 2', de: '' } },
    { t: 20000, kind: 'end' },
  ],
};

test('format des temps SRT', () => {
  assert.equal(srtTime(0), '00:00:00,000');
  assert.equal(srtTime(3723045), '01:02:03,045');
});

test('segments : durées, passages éclair ignorés, noir', () => {
  const segs = segmentsFromRecording(rec);
  assert.deepEqual(
    segs.map((s) => [s.cueId, s.start, s.end]),
    [
      ['a', 1000, 4000],
      ['b', 4000, 6000],
      ['d', 6100, 9000],
      ['d', 12000, 20000],
    ],
  );
});

test('SRT : une langue, italique conservé, langue vide sautée, décalage', () => {
  const segs = segmentsFromRecording(rec);
  const fr = buildSrt(segs, ['fr'], { offsetMs: 500 });
  assert.match(fr, /^1\r\n00:00:01,500 --> 00:00:04,500\r\nBonjour\r\n/);
  assert.match(fr, /<i>Au revoir<\/i>/);
  assert.match(fr, /Ligne 1\r\nLigne 2/);
  const de = buildSrt(segs, ['de']);
  assert.equal((de.match(/-->/g) || []).length, 2, 'les sous-titres sans texte allemand sont sautés');
  const both = buildSrt(segs, ['fr', 'de']);
  assert.match(both, /Bonjour\r\nGuten Tag/);
});

test('SRT : décalage négatif et heure du jour', () => {
  const segs = segmentsFromRecording(rec);
  const neg = buildSrt(segs, ['fr'], { offsetMs: -2000 });
  assert.match(neg, /^1\r\n00:00:00,000 --> 00:00:02,000\r\n/);
  const clock = buildSrt(segs, ['fr'], { clockStart: rec.startEpoch });
  assert.match(clock, /^1\r\n20:00:01,000 --> 20:00:04,000/);
  assert.equal(msOfDay(rec.startEpoch), 20 * 3600000);
});

test('durées estimées sans enregistrement', () => {
  const p = normalizeProject({ ...defaultProject(), cues: [{ type: 'title', texts: { fr: 'Court' } }, { type: 'title', texts: { fr: 'x'.repeat(200) } }] });
  const segs = estimatedSegments(p);
  assert.equal(segs.length, 2);
  assert.equal(segs[0].end - segs[0].start, 1500);
  assert.equal(segs[1].end - segs[1].start, 7000);
});
