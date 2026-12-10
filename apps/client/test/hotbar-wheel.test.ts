import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getHotbarWheelStep } from '../src/ui/hud/hotbar-wheel.js';

test('Mac shortcut-wheel direction is corrected without changing other platforms or the explicit toggle', () => {
  assert.equal(getHotbarWheelStep(-120, true, false), 1);
  assert.equal(getHotbarWheelStep(120, true, false), -1);
  assert.equal(getHotbarWheelStep(-120, true, true), -1);
  assert.equal(getHotbarWheelStep(120, false, false), 1);
  assert.equal(getHotbarWheelStep(120, false, true), -1);
});
