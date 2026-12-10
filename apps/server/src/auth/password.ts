import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const SALT_BYTES = 16;
const KEY_LENGTH = 64;

function scryptAsync(password: string, salt: string, keyLength: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLength, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(derivedKey);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES).toString('hex');
  const derivedKey = await scryptAsync(password, salt, KEY_LENGTH);
  return `${salt}:${derivedKey.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split(':');
  if (parts.length !== 2) {
    return false;
  }
  const [salt, storedHashHex] = parts;
  if (!salt || !storedHashHex) {
    return false;
  }

  let storedHash: Buffer;
  try {
    storedHash = Buffer.from(storedHashHex, 'hex');
  } catch {
    return false;
  }

  if (storedHash.length === 0) {
    return false;
  }

  const derivedKey = await scryptAsync(password, salt, storedHash.length);
  if (derivedKey.length !== storedHash.length) {
    return false;
  }
  return timingSafeEqual(derivedKey, storedHash);
}
