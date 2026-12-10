/** Authoritative pause offsets; all values are milliseconds on the wall-clock time base. */
export interface RoomClockState {
  readonly pausedAtMs: number | null;
  readonly pausedTotalMs: number;
  readonly dayOffsetSec?: number;
  readonly seasonEpochSec?: number;
}

export const RUNNING_ROOM_CLOCK: RoomClockState = { pausedAtMs: null, pausedTotalMs: 0 };

export function getRoomTimeMs(clock: RoomClockState, wallTimeMs: number): number {
  return (clock.pausedAtMs ?? wallTimeMs) - clock.pausedTotalMs;
}

export function setRoomClockPaused(clock: RoomClockState, paused: boolean, wallTimeMs: number): RoomClockState {
  if (paused) return clock.pausedAtMs === null ? { ...clock, pausedAtMs: wallTimeMs } : clock;
  if (clock.pausedAtMs === null) return clock;
  return { ...clock, pausedAtMs: null, pausedTotalMs: clock.pausedTotalMs + Math.max(0, wallTimeMs - clock.pausedAtMs) };
}

export function canPauseRoom(requesterId: string, hostId: string, connectedPlayers: number): boolean {
  return requesterId === hostId && connectedPlayers === 1;
}
