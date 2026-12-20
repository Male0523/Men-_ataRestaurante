import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchAdminSession, loginAdmin, logoutAdmin } from './auth.js';

const jsonResponse = (data, ok = true) => ({ ok, json: async () => data });

test('login solicita CSRF y envía cookies, usuario y encabezado CSRF', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return url.endsWith('/csrf/')
      ? jsonResponse({ csrfToken: 'csrf-value' })
      : jsonResponse({ authenticated: true, is_staff: true, username: 'admin' });
  };

  await loginAdmin(' admin@ata.test ', 'secret', fetchMock);
  assert.deepEqual(calls.map(({ url }) => url), ['/api/auth/csrf/', '/api/auth/login/']);
  assert.equal(calls[0].options.credentials, 'include');
  assert.equal(calls[1].options.credentials, 'include');
  assert.equal(calls[1].options.headers['X-CSRFToken'], 'csrf-value');
  assert.deepEqual(JSON.parse(calls[1].options.body), { username: 'admin@ata.test', password: 'secret' });
});

test('login rechaza credenciales incorrectas y cuentas sin permiso administrativo', async () => {
  const invalidCredentials = async (url) => url.endsWith('/csrf/')
    ? jsonResponse({ csrfToken: 'csrf-value' })
    : jsonResponse({ detail: 'Credenciales incorrectas.' }, false);
  await assert.rejects(loginAdmin('admin', 'bad', invalidCredentials), /Credenciales incorrectas/);

  const nonAdmin = async (url) => url.endsWith('/csrf/')
    ? jsonResponse({ csrfToken: 'csrf-value' })
    : jsonResponse({ authenticated: true, is_staff: false });
  await assert.rejects(loginAdmin('user', 'valid', nonAdmin), /permisos de administrador/);
});

test('estado de sesión solo autoriza una sesión staff autenticada', async () => {
  assert.equal(await fetchAdminSession(async () => jsonResponse({ authenticated: true, is_staff: true })), true);
  assert.equal(await fetchAdminSession(async () => jsonResponse({ authenticated: true, is_staff: false })), false);
  assert.equal(await fetchAdminSession(async () => jsonResponse({ authenticated: false })), false);
});

test('logout obtiene CSRF y revoca la sesión con cookies incluidas', async () => {
  const calls = [];
  await logoutAdmin(async (url, options) => {
    calls.push({ url, options });
    return url.endsWith('/csrf/')
      ? jsonResponse({ csrfToken: 'csrf-value' })
      : jsonResponse({ authenticated: false });
  });
  assert.deepEqual(calls.map(({ url }) => url), ['/api/auth/csrf/', '/api/auth/logout/']);
  assert.equal(calls[1].options.method, 'POST');
  assert.equal(calls[1].options.credentials, 'include');
  assert.equal(calls[1].options.headers['X-CSRFToken'], 'csrf-value');
});
