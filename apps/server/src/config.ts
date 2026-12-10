import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const candidateEnvPaths = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../.env'),
  path.resolve(currentDir, '../../../.env'),
];

for (const envPath of candidateEnvPaths) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
    break;
  }
}

const DEFAULT_PORT = 2567;
const DEFAULT_DEV_JWT_SECRET = 'drift-dev-jwt-secret-change-in-production';
const DEFAULT_CORS_ORIGIN = 'http://localhost:5173';

function parsePort(rawPort: string | undefined): number {
  if (!rawPort) {
    return DEFAULT_PORT;
  }
  const parsed = Number(rawPort);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65535) {
    return DEFAULT_PORT;
  }
  return parsed;
}

function parseCorsOrigin(rawOrigin: string | undefined): string | string[] {
  const trimmed = rawOrigin?.trim();
  if (!trimmed) {
    return DEFAULT_CORS_ORIGIN;
  }
  if (trimmed === '*') {
    return '*';
  }
  const origins = trimmed
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (origins.length === 0) {
    return DEFAULT_CORS_ORIGIN;
  }
  if (origins.length === 1 && origins[0] !== undefined) {
    return origins[0];
  }
  return origins;
}

const nodeEnv = process.env.NODE_ENV?.trim() || 'development';
const envJwtSecret = process.env.JWT_SECRET?.trim();

if (nodeEnv === 'production' && (!envJwtSecret
  || envJwtSecret === DEFAULT_DEV_JWT_SECRET || envJwtSecret === 'replace-with-a-long-random-secret')) {
  throw new Error('[drift-server] Set a unique JWT_SECRET before starting in production.');
}

const envDatabaseUrl = process.env.DATABASE_URL?.trim();
if (!envDatabaseUrl && nodeEnv !== 'development') {
  console.warn('[drift-server] WARNING: DATABASE_URL is not set.');
}

export interface ServerConfig {
  nodeEnv: string;
  localDevLogin: boolean;
  port: number;
  jwtSecret: string;
  databaseUrl: string;
  corsOrigin: string | string[];
}

export const serverConfig: ServerConfig = {
  nodeEnv,
  localDevLogin: nodeEnv === 'development' && process.env.DRIFT_LOCAL_DEV_LOGIN === '1',
  port: parsePort(process.env.PORT),
  jwtSecret: envJwtSecret || DEFAULT_DEV_JWT_SECRET,
  databaseUrl: envDatabaseUrl ?? '',
  corsOrigin: parseCorsOrigin(process.env.CORS_ORIGIN),
};
