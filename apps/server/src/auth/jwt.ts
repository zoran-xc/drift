import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { serverConfig } from '../config.js';
import { LOCAL_DEV_USER } from './local-dev.js';

export interface AuthTokenPayload {
  userId: string;
  username: string;
}

const TOKEN_EXPIRES_IN = '7d';
const localDevSecret = serverConfig.localDevLogin ? randomBytes(32) : null;

export function signAuthToken(payload: AuthTokenPayload): string {
  return jwt.sign(
    {
      userId: payload.userId,
      username: payload.username,
    },
    serverConfig.jwtSecret,
    { expiresIn: TOKEN_EXPIRES_IN, audience: 'drift-email-account' },
  );
}

export function signLocalDevToken(): string {
  if (!localDevSecret) throw new Error('Local development login is disabled');
  return jwt.sign(
    { userId: LOCAL_DEV_USER.id, username: LOCAL_DEV_USER.username },
    localDevSecret,
    { expiresIn: TOKEN_EXPIRES_IN },
  );
}

export function verifyAuthToken(token: string): AuthTokenPayload | null {
  if (!token) {
    return null;
  }

  try {
    const decoded = jwt.verify(token, serverConfig.jwtSecret, { audience: 'drift-email-account' });
    if (typeof decoded !== 'object' || decoded === null) {
      return null;
    }
    const record = decoded as Record<string, unknown>;
    if (typeof record.userId !== 'string' || typeof record.username !== 'string') {
      return null;
    }
    if (record.userId === LOCAL_DEV_USER.id) return null;
    return {
      userId: record.userId,
      username: record.username,
    };
  } catch {
    if (!localDevSecret) return null;
    try {
      const decoded = jwt.verify(token, localDevSecret);
      if (typeof decoded !== 'object' || decoded.userId !== LOCAL_DEV_USER.id) return null;
      return { userId: LOCAL_DEV_USER.id, username: LOCAL_DEV_USER.username };
    } catch {
      return null;
    }
  }
}
