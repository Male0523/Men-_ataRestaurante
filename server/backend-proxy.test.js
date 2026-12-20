import test from 'node:test';
import assert from 'node:assert/strict';
import { backendOrigin, proxyBackend } from './backend-proxy.js';

test('proxy preserves method, path, query, body, CSRF and separate cookies', async () => {
  const request = new Request('https://frontend.example/api/auth/login/?next=a%2Fb', {
    method: 'POST', headers: { cookie: 'csrftoken=test', origin: 'https://frontend.example',
      'x-csrftoken': 'test', 'content-type': 'application/json', authorization: 'not-forwarded' },
    body: '{"test":true}',
  });
  const response = await proxyBackend(request, 'https://backend.example', async (url, options) => {
    assert.equal(url, 'https://backend.example/api/auth/login/?next=a%2Fb');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.get('cookie'), 'csrftoken=test');
    assert.equal(options.headers.get('origin'), 'https://frontend.example');
    assert.equal(options.headers.get('x-csrftoken'), 'test');
    assert.equal(options.headers.get('authorization'), null);
    assert.equal(await new Response(options.body).text(), '{"test":true}');
    const headers = new Headers({ 'content-type': 'application/json' });
    headers.append('set-cookie', 'sessionid=a; HttpOnly; Secure; SameSite=Lax');
    headers.append('set-cookie', 'csrftoken=b; Secure; SameSite=Lax');
    return new Response('{"ok":true}', { headers });
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.getSetCookie().length, 2);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
});

test('proxy rejects invalid origins and handles upstream failures without details', async () => {
  for (const value of [undefined, 'http://backend.example', 'https://user:pass@backend.example', 'https://backend.example/path']) {
    assert.throws(() => backendOrigin(value));
  }
  const request = new Request('https://frontend.example/api/menus/active/');
  assert.equal((await proxyBackend(request, undefined)).status, 503);
  assert.equal((await proxyBackend(request, 'https://backend.example', async () => { throw Error('private'); })).status, 502);
});

test('legacy media maps to the backend and API redirects stay same-origin', async () => {
  const request = new Request('https://frontend.example/api/__legacy_media/dishes/a.jpg');
  const response = await proxyBackend(request, 'https://backend.example', async (url) => {
    assert.equal(url, 'https://backend.example/media/dishes/a.jpg');
    return new Response(null, { status: 302, headers: { location: 'https://bucket.example/dishes/a.jpg' } });
  });
  assert.equal(response.headers.get('location'), 'https://bucket.example/dishes/a.jpg');
  const api = new Request('https://frontend.example/api/test');
  assert.equal((await proxyBackend(api, 'https://backend.example', async () => new Response(null, {
    status: 302, headers: { location: 'https://other.example/' },
  }))).status, 502);
});
