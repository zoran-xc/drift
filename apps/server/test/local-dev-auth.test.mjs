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
const { verifyAuthToken } = await import('../dist/auth/jwt.js');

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
