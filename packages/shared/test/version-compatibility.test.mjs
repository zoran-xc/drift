import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkVersionCompatibility } from '../dist/index.js';
const server = { appVersion: '0.9.0', protocolVersion: 6, worldSchemaVersion: 1, assetVersion: '2', serverTime: 0 };

test('app updates are discoverable without forcing players off the same wire protocol', () => {
  assert.deepEqual(checkVersionCompatibility('0.8.0', 6, server), { compatible: true, needsUpdate: true });
  assert.deepEqual(checkVersionCompatibility('0.9.0', 6, server), { compatible: true, needsUpdate: false });
  assert.equal(checkVersionCompatibility('0.9.0', 5, server).compatible, false);
});
