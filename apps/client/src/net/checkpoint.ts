import type { SnapshotAckPayload, SnapshotSyncPayload, WorldSnapshot } from '@drift/shared';

const REQUEST_TIMEOUT_MS = 4000;
const RECENT_CHECKPOINT_MS = 45_000;
let writeQueue: Promise<void> = Promise.resolve();
let nextRequest = 0;

export type CheckpointResult = {
  status: 'ready' | 'saved' | 'failed';
  lastSavedAt: number | null;
  recent: boolean;
};

export class RoomCheckpoints {
  private active = true;
  private highestReceived = 0;
  private lastSavedAt: number | null;
  private pending: { id: string; promise: Promise<CheckpointResult>; finish: (saved: boolean) => void } | null = null;

  constructor(
    private readonly generation: string,
    private readonly write: (snapshot: WorldSnapshot) => Promise<void>,
    lastSavedAt: number | null,
  ) {
    this.lastSavedAt = lastSavedAt;
  }

  stop(): void {
    this.active = false;
    this.pending?.finish(false);
  }

  result(status: CheckpointResult['status']): CheckpointResult {
    const lastSavedAt = this.lastSavedAt;
    return { status, lastSavedAt, recent: lastSavedAt !== null && Date.now() - lastSavedAt <= RECENT_CHECKPOINT_MS };
  }

  request(send: (requestId: string) => void, timeoutMs = REQUEST_TIMEOUT_MS): Promise<CheckpointResult> {
    if (!this.active) return Promise.resolve(this.result('failed'));
    if (this.pending) return this.pending.promise;
    const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${++nextRequest}`;
    let resolve!: (result: CheckpointResult) => void;
    const promise = new Promise<CheckpointResult>((done) => { resolve = done; });
    const finish = (saved: boolean) => {
      if (this.pending?.id !== id) return;
      clearTimeout(timer);
      this.pending = null;
      resolve(this.result(saved ? 'saved' : 'failed'));
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    this.pending = { id, promise, finish };
    try {
      send(id);
    } catch {
      finish(false);
    }
    return promise;
  }

  accept(
    payload: SnapshotSyncPayload,
    afterCommit: (snapshot: WorldSnapshot, savedAt: number) => void,
    acknowledge: (key: SnapshotAckPayload) => void,
    onWriteError: (error: unknown) => void,
  ): Promise<void> {
    if (!this.active || payload.roomGeneration !== this.generation ||
        !Number.isSafeInteger(payload.revision) || payload.revision <= this.highestReceived) return Promise.resolve();
    this.highestReceived = payload.revision;
    const work = writeQueue.then(async () => {
      if (!this.active) return;
      try {
        await this.write(payload.snapshot);
      } catch (error) {
        if (this.active) {
          if (this.pending?.id === payload.requestId) this.pending?.finish(false);
          onWriteError(error);
        }
        return;
      }
      if (!this.active) return;
      this.lastSavedAt = Date.now();
      if (this.pending?.id === payload.requestId) this.pending?.finish(true);
      if (payload.requestId) {
        try {
          acknowledge({ roomGeneration: payload.roomGeneration, revision: payload.revision, requestId: payload.requestId });
        } catch {
          // The local checkpoint remains valid even if the socket closed after the write.
        }
      }
      afterCommit(payload.snapshot, this.lastSavedAt);
    });
    writeQueue = work.catch(() => {});
    return work;
  }
}
