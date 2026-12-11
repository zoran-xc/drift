import { localizeServerText } from '../i18n/server-text.js';
import { t } from '../i18n/language.js';
import type {
  ApiErrorResponse,
  AccountCharacterResponse,
  AvatarDNA,
  AuthMeResponse,
  AuthResponse,
  RoomResolveResponse,
} from '@drift/shared';

export class HttpError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

const AUTH_TOKEN_KEY = 'drift_auth_token';

const rawApiUrl =
  import.meta.env.VITE_API_URL !== undefined
    ? import.meta.env.VITE_API_URL
    : import.meta.env.DEV
      ? 'http://localhost:2567'
      : '';
export const API_BASE_URL = rawApiUrl.replace(/\/+$/, '');

export function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string): void {
  window.localStorage.setItem(AUTH_TOKEN_KEY, token);
}

export function clearStoredToken(): void {
  window.localStorage.removeItem(AUTH_TOKEN_KEY);
}

function extractErrorMessage(payload: unknown, status: number): string {
  if (payload && typeof payload === 'object') {
    const record = payload as Partial<ApiErrorResponse> & { message?: unknown };
    if (typeof record.error === 'string' && record.error.trim().length > 0) {
      return localizeServerText(record.error);
    }
    if (typeof record.message === 'string' && record.message.trim().length > 0) {
      return localizeServerText(record.message);
    }
  }
  return t("请求失败 ({0})", status);
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, init);
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : t("网络异常");
    throw new Error(t("无法连接服务器：{0}", detail));
  }

  const rawText = await response.text();
  let parsed: unknown = null;
  if (rawText.trim().length > 0) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    throw new HttpError(extractErrorMessage(parsed, response.status), response.status);
  }

  if (parsed === null) {
    throw new Error(t("服务器返回了无效的响应数据"));
  }

  return parsed as T;
}

export async function register(email: string, password: string): Promise<AuthResponse> {
  return requestJson<AuthResponse>('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), password }),
  });
}

export async function login(email: string, password: string): Promise<AuthResponse> {
  return requestJson<AuthResponse>('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), password }),
  });
}

export function canUseLocalDevLogin(): boolean {
  if (!import.meta.env.DEV) return false;
  const loopbackHosts = ['localhost', '127.0.0.1', '[::1]'];
  if (!loopbackHosts.includes(window.location.hostname)) return false;
  try {
    const apiUrl = new URL(API_BASE_URL, window.location.href);
    return loopbackHosts.includes(apiUrl.hostname)
      && (apiUrl.protocol === 'http:' || apiUrl.protocol === 'https:');
  } catch {
    return false;
  }
}

export async function loginLocalDev(): Promise<AuthResponse> {
  return requestJson<AuthResponse>('/api/auth/local-dev', { method: 'POST' });
}

export async function fetchMe(token: string): Promise<AuthMeResponse> {
  return requestJson<AuthMeResponse>('/api/auth/me', {
    cache: 'no-store',
    signal: AbortSignal.timeout(5500),
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
}

export async function resolveRoomCode(roomCode: string): Promise<RoomResolveResponse> {
  const normalized = roomCode.trim().toUpperCase();
  if (!normalized) {
    throw new Error(t("请输入房间码"));
  }
  return requestJson<RoomResolveResponse>(
    `/api/rooms/${encodeURIComponent(normalized)}`,
    { method: 'GET' },
  );
}

export function fetchAccountCharacter(token: string): Promise<AccountCharacterResponse> {
  return requestJson('/api/auth/character', {
    method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(5500),
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function putAccountCharacter(token: string, character: AvatarDNA): Promise<AccountCharacterResponse> {
  return requestJson('/api/auth/character', {
    method: 'PUT', signal: AbortSignal.timeout(6500),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(character),
  });
}
