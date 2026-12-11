import { Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import cors from '@fastify/cors';
import Fastify from 'fastify';
import { WORLD_ROOM_NAME } from '@drift/shared';
import { closeAuthDb, initAuthDb } from './auth/db.js';
import { LOOPBACK_ORIGIN } from './auth/local-dev.js';
import { registerAuthRoutes } from './auth/routes.js';
import { serverConfig } from './config.js';
import { drainRoomCheckpoints } from './rooms/checkpoint-drain.js';
import { registerRoomDirectoryRoutes } from './rooms/room-directory.js';
import { WorldRoom } from './rooms/world-room.js';

async function bootstrap(): Promise<void> {
  if (!serverConfig.localDevLogin || serverConfig.databaseUrl) await initAuthDb();

  const fastify = Fastify({
    logger: serverConfig.nodeEnv === 'development',
  });

  const configuredOrigins = [serverConfig.corsOrigin].flat();
  await fastify.register(cors, {
    origin: serverConfig.localDevLogin && !configuredOrigins.includes('*')
      ? [...configuredOrigins, LOOPBACK_ORIGIN]
      : serverConfig.corsOrigin,
    methods: ['GET', 'HEAD', 'POST', 'PUT'],
    credentials: true,
  });

  registerAuthRoutes(fastify);
  registerRoomDirectoryRoutes(fastify);

  await fastify.ready();

  const gameServer = new Server({
    gracefullyShutdown: false,
    transport: new WebSocketTransport({
      server: fastify.server,
      maxPayload: 2 * 1024 * 1024,
    }),
  });

  gameServer.define(WORLD_ROOM_NAME, WorldRoom);

  await gameServer.listen(serverConfig.port, '0.0.0.0');
  console.log(`[drift-server] listening on http://0.0.0.0:${serverConfig.port}`);

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`[drift-server] received ${signal}, shutting down...`);
    try {
      const drain = await drainRoomCheckpoints();
      console.log(`[drift-server] checkpoint drain: ${drain.saved} saved, ${drain.unconfirmed} unconfirmed`);
    } catch (error) {
      console.error('[drift-server] error during checkpoint drain:', error);
    }
    try {
      await gameServer.gracefullyShutdown(false);
    } catch (error) {
      console.error('[drift-server] error during gameServer shutdown:', error);
    }
    try {
      await closeAuthDb();
    } catch (error) {
      console.error('[drift-server] error during database shutdown:', error);
    }
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

bootstrap().catch((error) => {
  console.error('[drift-server] failed to start:', error);
  void closeAuthDb().finally(() => {
    process.exit(1);
  });
});
