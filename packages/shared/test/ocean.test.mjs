import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getOceanEnvironment, getRaftDeckOffset, getRaftWaveTransform, getWaveHeight, RAFT_DECK_TOP_Y,
  SEA_STATES, WAVE_PERIOD_SEC,
} from '../dist/index.js';

test('more intense seas have stronger physical heave and stay within the tilt cap', () => {
  let lastRange = 0;
  for (const sea of SEA_STATES) {
    const samples = Array.from({ length: 301 }, (_, i) => getRaftWaveTransform(2, 6, i / 10, 2.4, sea, 0.8));
    const range = Math.max(...samples.map((v) => v.y)) - Math.min(...samples.map((v) => v.y));
    assert.ok(range > lastRange);
    lastRange = range;
    assert.ok(samples.every((v) => Math.abs(v.roll) <= sea.maxTilt && Math.abs(v.pitch) <= sea.maxTilt));
  }
});

test('collision deck matches the rotated contact plane, including yaw', () => {
  const yaw = 0.83;
  const pitch = 0.21;
  const roll = -0.19;
  const wave = { y: 1.4, pitch, roll };
  const lx = 1.8;
  const ly = RAFT_DECK_TOP_Y;
  const lz = -0.92;
  const ax = lx * Math.cos(roll) - ly * Math.sin(roll);
  const ay = lx * Math.sin(roll) + ly * Math.cos(roll);
  const by = ay * Math.cos(pitch) - lz * Math.sin(pitch);
  const bz = ay * Math.sin(pitch) + lz * Math.cos(pitch);
  const wx = 4 + ax * Math.cos(yaw) + bz * Math.sin(yaw);
  const wz = 3 - ax * Math.sin(yaw) + bz * Math.cos(yaw);
  const sampledY = RAFT_DECK_TOP_Y + getRaftDeckOffset(wx, wz, 4, 3, yaw, ly, wave);
  assert.ok(Math.abs(sampledY - (wave.y + by)) < 1e-9);
});

test('weather boundaries blend continuously; broad wave period wraps without a jump', () => {
  assert.deepEqual(getOceanEnvironment(429, 197), getOceanEnvironment(429, 197));
  for (let t = 75; t <= 450; t += 75) {
    const a = getOceanEnvironment(t - 0.001);
    const b = getOceanEnvironment(t + 0.001);
    assert.ok(Math.abs(a.sea.waveScale - b.sea.waveScale) < 0.0001);
    assert.ok(Math.abs(a.sky.storm - b.sky.storm) < 0.0001);
  }
  assert.ok(Math.abs(getWaveHeight(2, 5, 0) - getWaveHeight(2, 5, WAVE_PERIOD_SEC)) < 1e-10);
});
