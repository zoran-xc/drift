import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  APP_VERSION,
  sanitizeAccountCharacter,
  type AccountCharacterResponse,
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
import { createUser, findAccountCharacter, findUserById, findUserByEmail, writeAccountCharacter } from './db.js';
import { serverConfig } from '../config.js';
import { signAuthToken, signLocalDevToken, verifyAuthToken } from './jwt.js';
import { isLocalDevRequest, LOCAL_DEV_USER } from './local-dev.js';
import { hashPassword, verifyPassword } from './password.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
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
    email: typeof body.email === 'string' ? body.email.trim().toLowerCase() : undefined,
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

export function registerAuthRoutes(fastify: FastifyInstance, characterDb = {
  find: findAccountCharacter, write: writeAccountCharacter,
}): void {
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
    const email = creds.email ?? '';
    const password = creds.password ?? '';

    if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
      const errBody: ApiErrorResponse = {
        error: '请输入有效的邮箱地址',
        code: 'INVALID_EMAIL',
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

    const userId = randomUUID();
    const username = `海员-${userId.replaceAll('-', '').slice(0, 12)}`;
    const passwordHash = await hashPassword(password);
    const createdAt = Date.now();

    try {
      const created = await createUser(userId, username, email, passwordHash, createdAt);
      const user = toUserProfile(created);
      const token = signAuthToken({ userId: user.id, username: user.username });
      const response: AuthResponse = { token, user };
      return reply.code(201).send(response);
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        const errBody: ApiErrorResponse = {
          error: '邮箱已被注册',
          code: 'EMAIL_TAKEN',
        };
        return reply.code(409).send(errBody);
      }
      throw error;
    }
  });

  fastify.post('/api/auth/login', async (request, reply) => {
    if (localOnly) return reply.code(503).send({ error: '登录其他账号需要配置本地账号数据库' });
    const creds = parseCredentials(request.body);
    const email = creds.email ?? '';
    const password = creds.password ?? '';

    if (!email || !password) {
      const errBody: ApiErrorResponse = {
        error: '请输入邮箱和密码',
        code: 'MISSING_CREDENTIALS',
      };
      return reply.code(400).send(errBody);
    }

    const userRecord = await findUserByEmail(email);
    if (!userRecord) {
      const errBody: ApiErrorResponse = {
        error: '邮箱或密码错误',
        code: 'INVALID_CREDENTIALS',
      };
      return reply.code(401).send(errBody);
    }

    const passwordMatched = await verifyPassword(password, userRecord.passwordHash);
    if (!passwordMatched) {
      const errBody: ApiErrorResponse = {
        error: '邮箱或密码错误',
        code: 'INVALID_CREDENTIALS',
      };
      return reply.code(401).send(errBody);
    }

    const user = toUserProfile(userRecord);
    const token = signAuthToken({ userId: user.id, username: user.username });
    const response: AuthResponse = { token, user };
    return reply.code(200).send(response);
  });

  fastify.get('/api/auth/character', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const subject = verifyAuthToken(extractBearerToken(request.headers.authorization) ?? '');
    if (!subject || subject.userId === LOCAL_DEV_USER.id || localOnly) {
      return reply.code(401).send({ error: '认证令牌无效或已过期', code: 'UNAUTHORIZED' });
    }
    const character = await characterDb.find(subject.userId);
    if (character === undefined) return reply.code(404).send({ error: '用户不存在或已失效' });
    const response: AccountCharacterResponse = { character };
    return reply.send(response);
  });

  fastify.put('/api/auth/character', { bodyLimit: 4096 }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const subject = verifyAuthToken(extractBearerToken(request.headers.authorization) ?? '');
    if (!subject || subject.userId === LOCAL_DEV_USER.id || localOnly) {
      return reply.code(401).send({ error: '认证令牌无效或已过期', code: 'UNAUTHORIZED' });
    }
    const character = sanitizeAccountCharacter(request.body);
    if (!character) return reply.code(400).send({ error: '角色外观无效', code: 'INVALID_CHARACTER' });
    if (!(await characterDb.write(subject.userId, character))) {
      return reply.code(404).send({ error: '用户不存在或已失效' });
    }
    const response: AccountCharacterResponse = { character };
    return reply.send(response);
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
