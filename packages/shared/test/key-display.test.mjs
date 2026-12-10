import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_USER_SETTINGS, formatKeyCode } from '../dist/index.js';

test('Escape uses the same ESC label in settings, keycaps and HUD hints', () => {
  assert.equal(formatKeyCode('Escape'), 'ESC');
});

test('default movement bindings use Ctrl to sprint and Shift to crouch or dive', () => {
  const { sprint, crouchDive } = DEFAULT_USER_SETTINGS.keyBindings;
  assert.equal(sprint, 'ControlLeft');
  assert.equal(crouchDive, 'ShiftLeft');
  assert.equal(formatKeyCode(sprint), 'Ctrl');
  assert.equal(formatKeyCode(crouchDive), 'Shift');
});
