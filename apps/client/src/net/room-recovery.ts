import { APP_VERSION, PROTOCOL_VERSION, ROOM_RESUME_GRACE_SEC, type RoomResumeSeat } from '@drift/shared';
import { API_BASE_URL } from './api.js';

const STORAGE_KEY = 'drift_room_resume_v1';

export interface RoomResumeIdentity {
  userId: string;
  roomId: string;
  roomCode: string;
  worldId: string;
  isHost: boolean;
}

export type RoomResumeDescriptor = RoomResumeIdentity & {
  token: string;
  lostAt?: number;
  planned?: 'saved' | 'unconfirmed';
};

export type RoomRecovery =
  | { phase: 'host-wait'; until: number }
  | { phase: 'reconnecting' | 'unavailable' | 'auth' | 'update' | 'restart'; identity: RoomResumeIdentity; checkpoint?: 'saved' | 'unconfirmed' };

export function readResumeIdentity(userId: string): RoomResumeDescriptor | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<RoomResumeDescriptor> | null;
    if (!value || value.userId !== userId
      || typeof value.roomId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(value.roomId)
      || typeof value.roomCode !== 'string' || typeof value.worldId !== 'string'
      || typeof value.isHost !== 'boolean' || typeof value.token !== 'string'
      || !/^[A-Za-z0-9_-]{32}$/.test(value.token)) return null;
    return value as RoomResumeDescriptor;
  } catch {
    return null;
  }
}

export function storeResumeIdentity(identity: RoomResumeDescriptor | null): void {
  try {
    if (identity) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(identity));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // In-memory reconnect still works if tab storage is blocked.
  }
}

export class RoomResumeHttpError extends Error {
  constructor(readonly status: number) {
    super(`Room resume returned ${status}`);
  }
}

export async function reserveResumeSeat(
  descriptor: RoomResumeDescriptor,
  authToken: string,
  signal: AbortSignal,
): Promise<RoomResumeSeat> {
  const result = await fetch(`${API_BASE_URL}/api/rooms/${encodeURIComponent(descriptor.roomId)}/resume`, {
    method: 'POST', signal, cache: 'no-store',
    headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: descriptor.token, protocolVersion: PROTOCOL_VERSION, clientVersion: APP_VERSION }),
  });
  if (!result.ok) throw new RoomResumeHttpError(result.status);
  return await result.json() as RoomResumeSeat;
}

export async function retryRoomResume<T>({
  lostAt, signal, connect, random = Math.random,
}: {
  lostAt: number;
  signal: AbortSignal;
  connect: (signal: AbortSignal) => Promise<T>;
  random?: () => number;
}): Promise<T> {
  const deadline = lostAt + ROOM_RESUME_GRACE_SEC * 1000;
  for (let attempt = 0; !signal.aborted && Date.now() < deadline; attempt++) {
    try {
      const requestTimeout = AbortSignal.timeout(Math.max(1, Math.min(9000, deadline - Date.now())));
      return await connect(AbortSignal.any([signal, requestTimeout]));
    } catch (error) {
      if (signal.aborted) throw error;
      if (error instanceof RoomResumeHttpError && [400, 401, 403, 404, 410, 426].includes(error.status)) throw error;
      const delay = Math.min(deadline - Date.now(), Math.min(12000, 700 * 2 ** attempt) * (0.8 + 0.4 * random()));
      if (delay > 0) await new Promise<void>((resolve) => {
        const done = () => {
          signal.removeEventListener('abort', done);
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(done, delay);
        signal.addEventListener('abort', done, { once: true });
      });
    }
  }
  throw new RoomResumeHttpError(410);
}
