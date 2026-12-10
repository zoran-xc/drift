import { registerRoomResumeRoute } from './room-resume-route.js';
import { randomInt } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  APP_VERSION,
  PROTOCOL_VERSION,
  type ApiErrorResponse,
  type RoomResolveResponse,
} from '@drift/shared';

export interface RoomDirectoryEntry {
  roomId: string;
  roomCode: string;
  worldName: string;
  hostUsername: string;
  playerCount: number;
}

const ROOM_CODE_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 6;
const MAX_ALLOCATE_ATTEMPTS = 128;

const roomsByCode = new Map<string, RoomDirectoryEntry>();

function normalizeRoomCode(code: string): string {
  return code.trim().toUpperCase();
}

export function allocateRoomCode(): string {
  for (let attempt = 0; attempt < MAX_ALLOCATE_ATTEMPTS; attempt += 1) {
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
      const index = randomInt(0, ROOM_CODE_CHARSET.length);
      code += ROOM_CODE_CHARSET[index] ?? 'A';
    }
    if (!roomsByCode.has(code)) {
      return code;
    }
  }
  throw new Error('无法分配可用房间码，请稍后重试');
}

export function registerRoom(entry: RoomDirectoryEntry): void {
  const normalizedCode = normalizeRoomCode(entry.roomCode);
  roomsByCode.set(normalizedCode, {
    ...entry,
    roomCode: normalizedCode,
  });
}

export function updateRoomPlayerCount(code: string, playerCount: number): void {
  const normalizedCode = normalizeRoomCode(code);
  const existing = roomsByCode.get(normalizedCode);
  if (existing) {
    existing.playerCount = playerCount;
  }
}

export function unregisterRoom(code: string): void {
  const normalizedCode = normalizeRoomCode(code);
  roomsByCode.delete(normalizedCode);
}

export function resolveRoomByCode(code: string): RoomDirectoryEntry | null {
  const normalizedCode = normalizeRoomCode(code);
  if (!normalizedCode) {
    return null;
  }
  return roomsByCode.get(normalizedCode) ?? null;
}

export function registerRoomDirectoryRoutes(fastify: FastifyInstance): void {
  registerRoomResumeRoute(fastify);
  fastify.get<{ Params: { code: string } }>('/api/rooms/:code', async (request, reply) => {
    const entry = resolveRoomByCode(request.params.code);
    if (!entry) {
      const errBody: ApiErrorResponse = {
        error: '房间码不存在或房间已关闭',
        code: 'ROOM_NOT_FOUND',
      };
      return reply.code(404).send(errBody);
    }

    const response: RoomResolveResponse = {
      roomId: entry.roomId,
      roomCode: entry.roomCode,
      worldName: entry.worldName,
      hostUsername: entry.hostUsername,
      playerCount: entry.playerCount,
      serverVersion: APP_VERSION,
      protocolVersion: PROTOCOL_VERSION,
    };
    return reply.code(200).send(response);
  });
}
