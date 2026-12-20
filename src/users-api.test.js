import test from 'node:test';
import assert from 'node:assert/strict';
import { changePassword, fetchAdminSession, fetchSessionInfo } from './auth.js';
import { createUser, listUsers, userAction, userAudit, UsersApiError } from './users-api.js';

const response = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });

test('una sesión con contraseña temporal no autoriza el panel', async () => {
  const fetchImpl = async () => response({ authenticated: true, is_staff: true, is_superuser: false, must_change_password: true });
  assert.equal((await fetchSessionInfo(fetchImpl)).must_change_password, true);
  assert.equal(await fetchAdminSession(fetchImpl), false);
});

test('el cambio de contraseña usa CSRF y conserva las cookies', async () => {
  const calls = [];
  await changePassword({ current_password: 'temporal', password: 'nueva', password_confirmation: 'nueva' }, async (url, options) => {
    calls.push({ url, options });
    return url.endsWith('/csrf/') ? response({ csrfToken: 'token' }) : response({ detail: 'Actualizada' });
  });
  assert.equal(calls[1].url, '/api/auth/password/change/');
  assert.equal(calls[1].options.credentials, 'include');
  assert.equal(calls[1].options.headers['X-CSRFToken'], 'token');
});

test('gestión de usuarios consulta filtros y protege escrituras con CSRF', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    return url.endsWith('/csrf/') ? response({ csrfToken: 'token' }) : response({ users: [], counts: {} });
  };
  await listUsers('ejemplo', 'active', fetchImpl);
  await createUser({ username: 'ejemplo' }, fetchImpl);
  await userAction(3, 'deactivate', {}, fetchImpl);
  await userAudit(null, fetchImpl);
  assert.equal(calls[0].url, '/api/auth/users/?search=ejemplo&status=active');
  assert.equal(calls[2].options.headers['X-CSRFToken'], 'token');
  assert.equal(calls[4].url, '/api/auth/users/3/deactivate/');
  assert.equal(calls[5].url, '/api/auth/users/audit/');
  await assert.rejects(userAudit(null, async () => response({ detail: 'Denegado' }, 403)), error => error instanceof UsersApiError && error.status === 403);
});
