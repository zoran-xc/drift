import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { request } from 'node:http';
import { test } from 'node:test';
import Fastify from 'fastify';
import jwt from 'jsonwebtoken';

process.env.NODE_ENV = 'development';
process.env.DRIFT_LOCAL_DEV_LOGIN = '1';
process.env.JWT_SECRET = 'regular-token-secret-for-local-dev-auth-test';

const { registerAuthRoutes } = await import('../dist/auth/routes.js');
const { signAuthToken, verifyAuthToken } = await import('../dist/auth/jwt.js');

test('local account requires a direct loopback request and its token is rejected in production', async (t) => {
  const app = Fastify();
  registerAuthRoutes(app);
  await app.listen({ port: 0, host: '127.0.0.1' });
  t.after(() => app.close());
  const { port } = app.server.address();

  function login(headers) {
    return new Promise((resolve, reject) => {
      const req = request({ hostname: '127.0.0.1', port, path: '/api/auth/local-dev', method: 'POST', headers }, (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => { body += chunk; });
        response.on('end', () => resolve({ status: response.statusCode, body: JSON.parse(body), headers: response.headers }));
        response.on('error', reject);
      });
      req.on('error', reject);
      req.end();
    });
  }

  const origin = 'http://127.0.0.1:4195';
  assert.equal((await login({})).status, 404);
  assert.equal((await login({ origin: 'https://remote.example' })).status, 404);
  assert.equal((await login({ origin, host: 'remote.example' })).status, 404);
  assert.equal((await login({ origin, 'x-forwarded-for': '203.0.113.1' })).status, 404);

  const { status, body: { token, user }, headers } = await login({ origin });
  assert.equal(status, 200);
  assert.equal(headers['cache-control'], 'no-store');
  assert.deepEqual(verifyAuthToken(token), { userId: user.id, username: user.username });
  assert.equal((await login({ origin })).body.user.id, user.id);

  const forgedWithNormalKey = jwt.sign({ userId: user.id, username: user.username }, process.env.JWT_SECRET);
  assert.equal(verifyAuthToken(forgedWithNormalKey), null);

  const production = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import Fastify from 'fastify';
    import { registerAuthRoutes } from ${JSON.stringify(new URL('../dist/auth/routes.js', import.meta.url).href)};
    import { verifyAuthToken } from ${JSON.stringify(new URL('../dist/auth/jwt.js', import.meta.url).href)};
    assert.equal(verifyAuthToken(process.argv[1]), null);
    assert.equal(verifyAuthToken(process.argv[2]), null);
    const app = Fastify();
    registerAuthRoutes(app);
    assert.equal((await app.inject({ method: 'POST', url: '/api/auth/local-dev' })).statusCode, 404);
    await app.close();
  `, token, forgedWithNormalKey], {
    env: { ...process.env, NODE_ENV: 'production' },
    cwd: new URL('../', import.meta.url),
    encoding: 'utf8',
  });
  assert.equal(production.status, 0, production.stderr);
});

test('production startup rejects empty or sample JWT secrets', () => {
  for (const secret of ['', 'replace-with-a-long-random-secret', 'drift-dev-jwt-secret-change-in-production']) {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e',
      `await import(${JSON.stringify(new URL('../dist/config.js', import.meta.url).href)});`], {
      env: { ...process.env, NODE_ENV: 'production', JWT_SECRET: secret },
      cwd: new URL('../', import.meta.url),
      encoding: 'utf8',
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Set a unique JWT_SECRET/);
  }
});

test('active local sessions renew for seven days; expired or proxied sessions never renew', async (t) => {
  const app = Fastify();
  registerAuthRoutes(app);
  t.after(() => app.close());
  const origin = 'http://127.0.0.1:5173';
  const host = '127.0.0.1:2567';
  const day = 24 * 60 * 60_000;
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const initial = await app.inject({ method: 'POST', url: '/api/auth/local-dev',
    headers: { origin, host }, remoteAddress: '127.0.0.1' });
  assert.equal(initial.statusCode, 200);
  const { token, user } = initial.json();
  const check = (value, extra = {}) => app.inject({ method: 'GET', url: '/api/auth/me',
    headers: { origin, host, authorization: `Bearer ${value}`, ...extra }, remoteAddress: '127.0.0.1' });
  now += 6 * day;
  const response = await check(token);
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  const renewed = response.json().token;
  assert.equal(response.json().user.id, user.id);
  assert.equal(jwt.decode(renewed).exp - Math.floor(now / 1000), 7 * 86400);
  assert.equal((await check(renewed, { 'x-forwarded-for': '203.0.113.1' })).json().token, undefined);
  now += 2 * day;
  assert.equal((await check(token)).statusCode, 401);
  assert.equal((await check(renewed)).statusCode, 200);
  now += 6 * day;
  assert.equal((await check(renewed)).statusCode, 401);
});

test('email-account tokens work and legacy account tokens cannot authenticate', () => {
  const account = { userId: 'fixture-email-account', username: '海员-fixture' };
  assert.deepEqual(verifyAuthToken(signAuthToken(account)), account);
  assert.equal(verifyAuthToken(jwt.sign(account, process.env.JWT_SECRET)), null);
});
