import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readProject, writeProject, setUserDir } from '../src/main/files.js';
import { defaultProject, normalizeProject, FORMAT, isProjectFile } from '../src/shared/model.js';

test('Un projet .surt de Surtitreur se lit, un projet neuf porte le format Didascalia', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dida-'));
  setUserDir(path.join(dir, 'user'));
  const old = { ...normalizeProject(defaultProject()), format: 'surtitreur-projet', title: 'Ancien' };
  const surt = path.join(dir, 'ancien.surt');
  fs.writeFileSync(surt, JSON.stringify(old));
  const p = await readProject(surt);
  assert.equal(p.title, 'Ancien');
  assert.equal(p.format, FORMAT);
  const dida = path.join(dir, 'neuf.dida');
  await writeProject(dida, p);
  assert.equal(JSON.parse(fs.readFileSync(dida, 'utf8')).format, 'didascalia-projet');
  // Deuxième enregistrement : une copie de secours .dida est créée.
  await writeProject(dida, p);
  const backups = fs.readdirSync(path.join(dir, 'user', 'Copies de secours', 'neuf'));
  assert.equal(backups.length, 1);
  assert.match(backups[0], /\.dida$/);
});

test('Extensions de projet reconnues', () => {
  assert.ok(isProjectFile('/a/b/Spectacle.dida'));
  assert.ok(isProjectFile('C:\\Spectacles\\Ancien.SURT'));
  assert.ok(!isProjectFile('/a/b/traduction.xlsx'));
});
