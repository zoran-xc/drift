import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from 'fastify';
import { ACCOUNT_CHARACTER_HEIGHT_METERS, sanitizeAccountCharacter } from '@drift/shared';

process.env.NODE_ENV = 'development';
process.env.DRIFT_LOCAL_DEV_LOGIN = '0';
process.env.JWT_SECRET = 'isolated-character-test-secret';
const { registerAuthRoutes } = await import('../dist/auth/routes.js');
const { signAuthToken } = await import('../dist/auth/jwt.js');

test('fixed gender heights and small appearance limits do not allow gear or stat fields', () => {
  const character = sanitizeAccountCharacter({
    gender: 'female', health: 999, equipment: { top: 'anything' },
    proportions: { heightScale: 2, headScale: 5, shoulderWidth: 0, legRatio: 100 },
    hair: { style: 'high_ponytail', hat: 'captain_cap' },
    outfit: { top: 'not-a-model', bottom: 'cargo_pants', shoes: 'deck_sneakers' },
  });
  assert.ok(character);
  assert.equal(ACCOUNT_CHARACTER_HEIGHT_METERS[character.gender], 1.70);
  assert.equal(ACCOUNT_CHARACTER_HEIGHT_METERS.male, 1.80);
  assert.deepEqual(character.proportions,
    { preset: 'balanced', heightScale: 1, headScale: 1.04, shoulderWidth: .94, legRatio: 1.03 });
  assert.equal(character.hair.style, 'high_ponytail');
  assert.equal(character.hair.hat, 'captain_cap');
  assert.equal(character.outfit.top, 'sailor_shirt');
  assert.equal(character.outfit.shoes, 'deck_sneakers');
  assert.equal('health' in character, false);
  assert.equal('equipment' in character, false);
  assert.equal(sanitizeAccountCharacter({ gender: 'other' }), null);
});

test('account appearance is scoped to the signed subject, not URL or payload user IDs', async (t) => {
  const app = Fastify();
  t.after(() => app.close());
  const storage = new Map([['alice', null], ['bob', null]]);
  registerAuthRoutes(app, {
    async find(id) { return storage.get(id); },
    async write(id, appearance) {
      if (!storage.has(id)) return false;
      storage.set(id, appearance);
      return true;
    },
  });
  const url = '/api/auth/character';
  const headers = (id) => ({ authorization: 'Bearer ' + signAuthToken({ userId: id, username: id }) });
  assert.equal((await app.inject({ method: 'GET', url })).statusCode, 401);
  assert.equal((await app.inject({ method: 'PUT', url, headers: headers('alice'), payload: { gender: 'nope' } })).statusCode, 400);
  const saved = await app.inject({ method: 'PUT', url, headers: headers('alice'), payload: { gender: 'female', userId: 'bob' } });
  assert.equal(saved.statusCode, 200);
  assert.equal(saved.headers['cache-control'], 'no-store');
  assert.equal(saved.json().character.gender, 'female');
  assert.equal(storage.get('bob'), null);
  const alice = await app.inject({ method: 'GET', url: url + '?userId=bob', headers: headers('alice') });
  const bob = await app.inject({ method: 'GET', url: url + '?userId=alice', headers: headers('bob') });
  assert.equal(alice.json().character.gender, 'female');
  assert.equal(bob.json().character, null);
  assert.equal((await app.inject({ method: 'GET', url, headers: headers('removed') })).statusCode, 404);
});
