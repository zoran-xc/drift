import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  APP_VERSION,
  ASSET_VERSION,
  PROTOCOL_VERSION,
  WORLD_SCHEMA_VERSION,
  type ApiErrorResponse,
  type AuthCredentials,
  type AuthMeResponse,
  type AuthResponse,
  type ServerVersionInfo,
  type UserProfile,
} from '@drift/shared';
import { createUser, findUserById, findUserByUsername } from './db.js';
import { serverConfig } from '../config.js';
import { signAuthToken, signLocalDevToken, verifyAuthToken } from './jwt.js';
import { isLocalDevRequest, LOCAL_DEV_USER } from './local-dev.js';
import { hashPassword, verifyPassword } from './password.js';

const USERNAME_PATTERN = /^[\u4e00-\u9fa5a-zA-Z0-9_-]{2,24}$/;
const MIN_PASSWORD_LENGTH = 6;
const MAX_PASSWORD_LENGTH = 128;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseCredentials(body: unknown): Partial<AuthCredentials> {
  if (!isRecord(body)) {
    return {};
  }
  return {
    username: typeof body.username === 'string' ? body.username : undefined,
    password: typeof body.password === 'string' ? body.password : undefined,
  };
}

function toUserProfile(record: { id: string; username: string; createdAt: number }): UserProfile {
  return {
    id: record.id,
    username: record.username,
    createdAt: record.createdAt,
  };
}

function isPgUniqueViolation(error: unknown): boolean {
  return isRecord(error) && error.code === '23505';
}

function extractBearerToken(authorization: string | undefined): string | null {
  if (!authorization) {
    return null;
  }
  const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
  const token = match?.[1]?.trim();
  return token && token.length > 0 ? token : null;
}

export function registerAuthRoutes(fastify: FastifyInstance): void {
  const localOnly = serverConfig.localDevLogin && !serverConfig.databaseUrl;
  if (serverConfig.localDevLogin) {
    fastify.post('/api/auth/local-dev', async (request, reply) => {
      if (!isLocalDevRequest(request)) return reply.callNotFound();
      reply.header('Cache-Control', 'no-store');
      const response: AuthResponse = { token: signLocalDevToken(), user: LOCAL_DEV_USER };
      return reply.send(response);
    });
  }
  fastify.get('/api/health', async () => {
    return {
      ok: true,
      service: 'drift-server',
      schemaVersion: WORLD_SCHEMA_VERSION,
      appVersion: APP_VERSION,
      protocolVersion: PROTOCOL_VERSION,
    };
  });

  fastify.get('/api/version', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store, no-cache, must-revalidate');
    const info: ServerVersionInfo = {
      appVersion: APP_VERSION,
      protocolVersion: PROTOCOL_VERSION,
      worldSchemaVersion: WORLD_SCHEMA_VERSION,
      assetVersion: ASSET_VERSION,
      serverTime: Date.now(),
    };
    return info;
  });

  fastify.post('/api/auth/register', async (request, reply) => {
    if (localOnly) return reply.code(503).send({ error: '注册账号需要配置本地账号数据库' });
    const creds = parseCredentials(request.body);
    const username = creds.username?.trim() ?? '';
    const password = creds.password ?? '';

    if (!USERNAME_PATTERN.test(username)) {
      const errBody: ApiErrorResponse = {
        error: '用户名需为 2-24 位中文、字母、数字、下划线或短横线',
        code: 'INVALID_USERNAME',
      };
      return reply.code(400).send(errBody);
    }

    if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
      const errBody: ApiErrorResponse = {
        error: `密码长度需为 ${MIN_PASSWORD_LENGTH}-${MAX_PASSWORD_LENGTH} 位`,
        code: 'INVALID_PASSWORD',
      };
      return reply.code(400).send(errBody);
    }

    const existing = await findUserByUsername(username);
    if (existing) {
      const errBody: ApiErrorResponse = {
        error: '用户名已被注册',
        code: 'USERNAME_TAKEN',
      };
      return reply.code(409).send(errBody);
    }

    const userId = randomUUID();
    const passwordHash = await hashPassword(password);
    const createdAt = Date.now();

    try {
      const created = await createUser(userId, username, passwordHash, createdAt);
      const user = toUserProfile(created);
      const token = signAuthToken({ userId: user.id, username: user.username });
      const response: AuthResponse = { token, user };
      return reply.code(201).send(response);
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        const errBody: ApiErrorResponse = {
          error: '用户名已被注册',
          code: 'USERNAME_TAKEN',
        };
        return reply.code(409).send(errBody);
      }
      throw error;
    }
  });

  fastify.post('/api/auth/login', async (request, reply) => {
    if (localOnly) return reply.code(503).send({ error: '登录其他账号需要配置本地账号数据库' });
    const creds = parseCredentials(request.body);
    const username = creds.username?.trim() ?? '';
    const password = creds.password ?? '';

    if (!username || !password) {
      const errBody: ApiErrorResponse = {
        error: '请输入用户名和密码',
        code: 'MISSING_CREDENTIALS',
      };
      return reply.code(400).send(errBody);
    }

    const userRecord = await findUserByUsername(username);
    if (!userRecord) {
      const errBody: ApiErrorResponse = {
        error: '用户名或密码错误',
        code: 'INVALID_CREDENTIALS',
      };
      return reply.code(401).send(errBody);
    }

    const passwordMatched = await verifyPassword(password, userRecord.passwordHash);
    if (!passwordMatched) {
      const errBody: ApiErrorResponse = {
        error: '用户名或密码错误',
        code: 'INVALID_CREDENTIALS',
      };
      return reply.code(401).send(errBody);
    }

    const user = toUserProfile(userRecord);
    const token = signAuthToken({ userId: user.id, username: user.username });
    const response: AuthResponse = { token, user };
    return reply.code(200).send(response);
  });

  fastify.get('/api/auth/me', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const token = extractBearerToken(request.headers.authorization);
    if (!token) {
      const errBody: ApiErrorResponse = {
        error: '缺少认证令牌',
        code: 'UNAUTHORIZED',
      };
      return reply.code(401).send(errBody);
    }

    const payload = verifyAuthToken(token);
    if (!payload) {
      const errBody: ApiErrorResponse = {
        error: '认证令牌无效或已过期',
        code: 'UNAUTHORIZED',
      };
      return reply.code(401).send(errBody);
    }

    if (payload.userId === LOCAL_DEV_USER.id) {
      const response: AuthMeResponse = { user: LOCAL_DEV_USER };
      // Never extend a development token for a proxied or non-loopback request.
      if (isLocalDevRequest(request)) response.token = signLocalDevToken();
      return reply.send(response);
    }
    if (localOnly) return reply.code(401).send({ error: '本地账号数据库未配置' });

    const userRecord = await findUserById(payload.userId);
    if (!userRecord) {
      const errBody: ApiErrorResponse = {
        error: '用户不存在或已失效',
        code: 'UNAUTHORIZED',
      };
      return reply.code(401).send(errBody);
    }

    const user = toUserProfile(userRecord);
    const response: AuthMeResponse = {
      user,
      token: signAuthToken({ userId: user.id, username: user.username }),
    };
    return reply.code(200).send(response);
  });
}
