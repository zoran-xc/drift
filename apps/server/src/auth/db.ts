import { Pool } from 'pg';
import { serverConfig } from '../config.js';

export interface UserRecord {
  id: string;
  username: string;
  passwordHash: string;
  createdAt: number;
}

type RawUserRow = {
  id: string;
  username: string;
  password_hash: string;
  created_at: string | number;
};

let pool: Pool | null = null;

function getPool(): Pool {
  if (!pool) {
    if (!serverConfig.databaseUrl) {
      throw new Error('DATABASE_URL 环境变量未配置，无法连接 PostgreSQL');
    }
    pool = new Pool({
      connectionString: serverConfig.databaseUrl,
    });
  }
  return pool;
}

function mapUserRow(row: RawUserRow): UserRecord {
  return {
    id: row.id,
    username: row.username,
    passwordHash: row.password_hash,
    createdAt: Number(row.created_at),
  };
}

export async function initAuthDb(): Promise<void> {
  const db = getPool();
  await db.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      email TEXT,
      password_hash TEXT NOT NULL,
      created_at BIGINT NOT NULL
    )
  `);
  await db.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT');
  await db.query('CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users (email)');
}

export async function findUserByEmail(email: string): Promise<UserRecord | null> {
  const db = getPool();
  const result = await db.query<RawUserRow>(
    'SELECT id, username, password_hash, created_at FROM users WHERE email = $1 LIMIT 1',
    [email],
  );
  const row = result.rows[0];
  return row ? mapUserRow(row) : null;
}

export async function findUserById(id: string): Promise<UserRecord | null> {
  const db = getPool();
  const result = await db.query<RawUserRow>(
    'SELECT id, username, password_hash, created_at FROM users WHERE id = $1 LIMIT 1',
    [id],
  );
  const row = result.rows[0];
  return row ? mapUserRow(row) : null;
}

export async function createUser(
  id: string,
  username: string,
  email: string,
  passwordHash: string,
  createdAt: number,
): Promise<UserRecord> {
  const db = getPool();
  await db.query(
    'INSERT INTO users (id, username, email, password_hash, created_at) VALUES ($1, $2, $3, $4, $5)',
    [id, username, email, passwordHash, createdAt],
  );
  return {
    id,
    username,
    passwordHash,
    createdAt,
  };
}

export async function closeAuthDb(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
