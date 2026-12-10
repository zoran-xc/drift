import type { FastifyRequest } from 'fastify';
import type { UserProfile } from '@drift/shared';

export const LOCAL_DEV_USER: UserProfile = {
  id: 'drift-local-developer',
  username: '本地海员',
  createdAt: 0,
};

export const LOOPBACK_ORIGIN = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;
const LOOPBACK_PEER = /^(?:::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/;

export function isLocalDevRequest(request: FastifyRequest): boolean {
  const { host, origin, forwarded } = request.headers;
  return typeof origin === 'string' && LOOPBACK_ORIGIN.test(origin)
    && typeof host === 'string' && LOOPBACK_ORIGIN.test(`http://${host}`)
    && LOOPBACK_PEER.test(request.raw.socket.remoteAddress ?? '')
    && forwarded === undefined
    && !Object.keys(request.headers).some((header) => header.startsWith('x-forwarded-'));
}
