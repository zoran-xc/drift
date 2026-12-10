import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatKeyCode } from '../dist/index.js';

test('Escape uses the same ESC label in settings, keycaps and HUD hints', () => {
  assert.equal(formatKeyCode('Escape'), 'ESC');
});
