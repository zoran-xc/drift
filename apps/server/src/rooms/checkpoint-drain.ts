interface CheckpointRoom {
  checkpointForShutdown(timeoutMs: number): Promise<boolean | null>;
}

const rooms = new Set<CheckpointRoom>();
let drain: Promise<{ saved: number; unconfirmed: number }> | null = null;
let draining = false;

export function isRoomDrainActive(): boolean {
  return draining;
}

export function registerRoomCheckpoint(room: CheckpointRoom): void {
  rooms.add(room);
}

export function unregisterRoomCheckpoint(room: CheckpointRoom): void {
  rooms.delete(room);
}

/** One bounded drain per process; repeated shutdown requests share the result. */
export function drainRoomCheckpoints(timeoutMs = 3500): Promise<{ saved: number; unconfirmed: number }> {
  if (drain) return drain;
  draining = true;
  drain = Promise.all([...rooms].map(async (room) => {
    try {
      return await room.checkpointForShutdown(timeoutMs);
    } catch {
      return false;
    }
  })).then(results => ({
    saved: results.filter(result => result === true).length,
    unconfirmed: results.filter(result => result === false).length,
  }));
  return drain;
}
