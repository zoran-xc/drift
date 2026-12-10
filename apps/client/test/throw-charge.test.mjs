import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const url = new URL('../src/ui/hud/throw-charge.ts', import.meta.url);
const { outputText } = ts.transpileModule(readFileSync(url, 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { createThrowCharge, getThrowLevel } = await import('data:text/javascript,' + encodeURIComponent(outputText));

const selection = { slot: 0, item: { itemId: 'plank', count: 3 } };
const setup = () => createThrowCharge(() => {});

test('throws with four bounded tiers, from tap to charged', () => {
  assert.deepEqual([0, 219, 220, 459, 460, 719, 720, 5000].map(getThrowLevel), [1, 1, 2, 2, 3, 3, 4, 4]);
});

test('release consumes a hold once and repeated start does not reset its power', () => {
  const charge = setup();
  charge.start(selection, 100);
  charge.start(selection, 700);
  assert.deepEqual(charge.release(selection, 820), { slot: 0, level: 4 });
  assert.equal(charge.release(selection, 820), null);
  charge.start(selection, 900);
  assert.deepEqual(charge.release(selection, 920), { slot: 0, level: 1 });
});

test('cancel, blocked play, or changed selection never throw later', () => {
  const charge = setup();
  const invalidSelections = [
    null,
    { ...selection, slot: 1 },
    { ...selection, item: { itemId: 'plastic', count: 3 } },
    { ...selection, item: { ...selection.item, durability: 2 } },
  ];
  for (const invalid of invalidSelections) {
    charge.start(selection, 100);
    charge.update(invalid);
    assert.equal(charge.release(selection, 500), null);
  }
  charge.start(selection, 100);
  charge.cancel();
  assert.equal(charge.release(selection, 500), null);
});

test('equivalent snapshots or stack-count changes keep the charge', () => {
  const charge = setup();
  const updated = { slot: 0, item: { itemId: 'plank', count: 4 } };
  charge.start(selection, 100);
  charge.update(updated);
  assert.deepEqual(charge.release(updated, 500), { slot: 0, level: 2 });
});
