export type RecentPlay =
  | { kind: 'world'; worldId: string }
  | { kind: 'room'; roomCode: string; worldName: string };

const key = (userId: string) => `drift_recent_play:${userId}`;

export function readRecentPlay(userId: string): RecentPlay | null {
  try {
    const value = JSON.parse(localStorage.getItem(key(userId)) ?? 'null');
    if (value?.kind === 'world' && typeof value.worldId === 'string') return value;
    if (value?.kind === 'room' && /^[A-Z0-9]{6}$/.test(value.roomCode) && typeof value.worldName === 'string') return value;
  } catch {
    // Browser storage may be unavailable.
  }
  return null;
}

export function rememberRecentPlay(userId: string, play: RecentPlay): void {
  try {
    localStorage.setItem(key(userId), JSON.stringify(play));
  } catch {
    // Playing does not depend on browser storage.
  }
}
