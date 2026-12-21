import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { handleNetlifyProxy } from './netlify-proxy.js';
import { config } from '../netlify/functions/backend-proxy.js';

const env = { BACKEND_ORIGIN: 'https://backend.example', STAGING_GATE_TOKEN: 'test-only-'.repeat(5) };
const frontend = 'https://frontend.example';

test('Netlify routes API, authentication and media to the function', async () => {
  assert.deepEqual(config.path, ['/api', '/api/*', '/api-auth', '/api-auth/*', '/media/*']);
  const toml = await readFile(new URL('../netlify.toml', import.meta.url), 'utf8');
  assert.match(toml, /command = "npm run build"/);
  assert.match(toml, /publish = "dist"/);
  assert.match(toml, /directory = "netlify\/functions"/);
  const redirects = [...toml.matchAll(/from = "([^"]+)"\s+to = "([^"]+)"\s+status = (\d+)/g)]
    .map(([, from, to, status]) => ({ from, to, status: Number(status) }));
  assert.deepEqual(redirects, [
    { from: '/api/*', to: '/index.html', status: 404 },
    { from: '/api-auth/*', to: '/index.html', status: 404 },
    { from: '/media/*', to: '/index.html', status: 404 },
    { from: '/*', to: '/index.html', status: 200 },
  ]);
});

test('SPA fallback stays behind API and media rules', async () => {
  const toml = await readFile(new URL('../netlify.toml', import.meta.url), 'utf8');
  const rules = [...toml.matchAll(/from = "([^"]+)"\s+to = "([^"]+)"\s+status = (\d+)/g)];
  const resolve = (path) => rules.find(([, pattern]) =>
    pattern.endsWith('*') && path.startsWith(pattern.slice(0, -1)));
  for (const path of ['/', '/admin/', '/menu/active']) {
    assert.deepEqual(resolve(path)?.slice(1), ['/*', '/index.html', '200']);
  }
  for (const path of ['/api/missing/', '/api-auth/login/', '/media/missing.jpg']) {
    assert.equal(resolve(path)?.[3], '404');
  }
});

test('login forwards CSRF and session cookies without trusting a client gate', async () => {
  const request = new Request(frontend + '/api-auth/login/?next=%2F', {
    method: 'POST',
    headers: { origin: frontend, referer: frontend + '/admin/', cookie: 'csrftoken=test',
      'x-csrftoken': 'test', 'content-type': 'application/json',
      'x-ata-staging-gate': 'untrusted', authorization: 'untrusted' },
    body: '{"username":"test-user"}',
  });
  const response = await handleNetlifyProxy(request, env, async (url, options) => {
    assert.equal(url, 'https://backend.example/api/auth/login/?next=%2F');
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'manual');
    for (const name of ['origin', 'referer', 'cookie', 'x-csrftoken', 'content-type']) {
      assert.equal(options.headers.get(name), request.headers.get(name));
    }
    assert.equal(options.headers.get('x-ata-staging-gate'), env.STAGING_GATE_TOKEN);
    assert.equal(options.headers.get('authorization'), null);
    assert.equal(await new Response(options.body).text(), '{"username":"test-user"}');
    const headers = new Headers({ 'content-type': 'application/json' });
    headers.append('set-cookie', 'sessionid=test; HttpOnly; Secure; SameSite=Lax');
    headers.append('set-cookie', 'csrftoken=test; Secure; SameSite=Lax');
    return Response.json({ authenticated: true }, { headers });
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.getSetCookie().length, 2);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('x-ata-staging-gate'), null);
  assert.deepEqual(await response.json(), { authenticated: true });
});

test('GET, private staging media and legacy media use the same protected proxy', async () => {
  for (const [path, expected] of [
    ['/api/menus/active/?date=2026-01-01', '/api/menus/active/?date=2026-01-01'],
    ['/api/__staging_media/dishes/a.jpg', '/api/__staging_media/dishes/a.jpg'],
    ['/api/__legacy_media/dishes/a.jpg', '/media/dishes/a.jpg'],
    ['/media/dishes/a.jpg', '/media/dishes/a.jpg'],
  ]) {
    const response = await handleNetlifyProxy(new Request(frontend + path), env, async (url, options) => {
      assert.equal(url, env.BACKEND_ORIGIN + expected);
      assert.equal(options.method, 'GET');
      assert.equal(options.headers.get('x-ata-staging-gate'), env.STAGING_GATE_TOKEN);
      return new Response('ok');
    });
    assert.equal(await response.text(), 'ok');
  }
  for (const [path, method] of [['/media/private/a.jpg', 'GET'], ['/media/dishes/a.jpg', 'POST'], ['/other', 'GET']]) {
    const response = await handleNetlifyProxy(new Request(frontend + path, { method }), env,
      async () => { throw Error('must not fetch'); });
    assert.equal(response.status, 404);
  }
});

test('missing or unsafe configuration fails closed; upstream errors are controlled', async () => {
  const request = new Request(frontend + '/api/auth/session/');
  for (const config of [{}, { ...env, BACKEND_ORIGIN: 'http://backend.example' },
    { ...env, BACKEND_ORIGIN: frontend }, { ...env, STAGING_GATE_TOKEN: 'short' }]) {
    const response = await handleNetlifyProxy(request, config, async () => { throw Error('must not fetch'); });
    assert.equal(response.status, 503);
  }
  const response = await handleNetlifyProxy(request, env, async () => { throw Error('private detail'); });
  assert.equal(response.status, 502);
  assert.doesNotMatch(await response.text(), /private detail|test-only/);
});

test('Django permission and CSRF errors pass through without caching', async () => {
  const request = new Request(frontend + '/api/auth/logout/', { method: 'POST' });
  const response = await handleNetlifyProxy(request, env, async () =>
    Response.json({ detail: 'CSRF verification failed.' }, { status: 403 }));
  assert.equal(response.status, 403);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await response.json(), { detail: 'CSRF verification failed.' });
});

test('the staging gate does not turn an anonymous private image request into a session', async () => {
  const url = frontend + '/api/__staging_media/dishes/private.png';
  for (const cookie of [undefined, 'sessionid=test-session']) {
    const request = new Request(url, { headers: cookie ? { cookie } : {} });
    const response = await handleNetlifyProxy(request, env, async (_url, options) => {
      assert.equal(options.headers.get('x-ata-staging-gate'), env.STAGING_GATE_TOKEN);
      assert.equal(options.headers.get('cookie'), cookie ?? null);
      return new Response(null, { status: cookie ? 200 : 404 });
    });
    assert.equal(response.status, cookie ? 200 : 404);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
  }
});
