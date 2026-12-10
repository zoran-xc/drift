import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canPauseRoom, getRoomTimeMs, RUNNING_ROOM_CLOCK, setRoomClockPaused } from '../dist/index.js';

test('pausing a room holds its time and resuming never catches up', () => {
  const paused = setRoomClockPaused(RUNNING_ROOM_CLOCK, true, 1200);
  assert.equal(getRoomTimeMs(paused, 2200), 1200);
  assert.equal(setRoomClockPaused(paused, true, 2200), paused);

  const resumed = setRoomClockPaused(paused, false, 3400);
  assert.equal(getRoomTimeMs(resumed, 3400), 1200);
  assert.equal(getRoomTimeMs(resumed, 3700), 1500);
  const pausedAgain = setRoomClockPaused(resumed, true, 3900);
  assert.equal(getRoomTimeMs(pausedAgain, 5100), 1700);
});

test('only the sole host is eligible to pause the world', () => {
  assert.equal(canPauseRoom('host', 'host', 1), true);
  assert.equal(canPauseRoom('host', 'host', 2), false);
  assert.equal(canPauseRoom('guest', 'host', 1), false);
  assert.equal(canPauseRoom('host', 'host', 0), false);
});
