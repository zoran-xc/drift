import { matchMaker } from '@colyseus/core';
import type { FastifyInstance } from 'fastify';
import { PROTOCOL_VERSION } from '@drift/shared';
import { verifyAuthToken } from '../auth/jwt.js';
import { isRecord } from './room-validation.js';
import type { WorldRoom } from './world-room.js';

function supportsRoomResume(room: unknown): room is Pick<WorldRoom, 'reserveAuthenticatedResume'> {
  return isRecord(room) && typeof room.reserveAuthenticatedResume === 'function';
}

export function registerRoomResumeRoute(fastify: FastifyInstance): void {
  fastify.post<{ Params: { roomId: string } }>('/api/rooms/:roomId/resume', { bodyLimit: 1024 }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const header = request.headers.authorization;
    const auth = typeof header === 'string' && header.startsWith('Bearer ')
      ? verifyAuthToken(header.slice(7)) : null;
    if (!auth) return reply.code(401).send({ code: 'AUTH_REQUIRED' });
    const body = request.body;
    if (
      !isRecord(body) || typeof body.token !== 'string' || !/^[A-Za-z0-9_-]{32}$/.test(body.token)
      || !/^[A-Za-z0-9_-]{1,64}$/.test(request.params.roomId)
    ) return reply.code(400).send({ code: 'INVALID_RESUME' });
    if (body.protocolVersion !== PROTOCOL_VERSION) {
      return reply.code(426).send({ code: 'UPDATE_REQUIRED' });
    }
    const room = matchMaker.getRoomById(request.params.roomId);
    if (!supportsRoomResume(room)) {
      return reply.code(404).send({ code: 'ROOM_ENDED' });
    }
    const seat = room.reserveAuthenticatedResume(auth.userId, body.token);
    if (!seat) return reply.code(410).send({ code: 'RESUME_EXPIRED' });
    if (seat === 'still-connected') return reply.code(409).send({ code: 'RESUME_NOT_READY' });
    return reply.send(seat);
  });
}
