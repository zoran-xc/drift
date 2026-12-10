/** Recovery joins the same in-memory room; it never creates a replacement. */
export const ROOM_RESUME_GRACE_SEC = 60;
export const ROOM_HOST_RECONNECTING = 'room_host_reconnecting';
export const ROOM_RESUME_TICKET = 'room_resume_ticket';

export interface HostReconnectStatus {
  /** Deadline on the server wall clock, or null when play can continue. */
  until: number | null;
}

export interface RoomResumeSeat {
  sessionId: string;
  reconnectionToken: string;
  room: { roomId: string; processId: string; name: string; publicAddress?: string };
}
