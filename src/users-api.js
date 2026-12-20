import { fetchCsrfToken } from './auth.js';

export class UsersApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.status = status;
  }
}

async function request(path, method = 'GET', body, fetchImpl = fetch) {
  const headers = { Accept: 'application/json' };
  if (method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    headers['X-CSRFToken'] = await fetchCsrfToken(fetchImpl);
  }
  let response;
  try {
    response = await fetchImpl('/api/auth/users/' + path, {
      method, credentials: 'include', headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new UsersApiError('No hay conexión con el servidor de usuarios.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data.detail || Object.entries(data).map(([key, value]) => key + ': ' + [].concat(value).join(' ')).join(' ');
    throw new UsersApiError(message || 'No se pudo completar la operación.', response.status);
  }
  return data;
}

export const listUsers = (search = '', status = '', fetchImpl = fetch) => {
  const params = new URLSearchParams();
  if (search) params.set('search', search);
  if (status) params.set('status', status);
  return request(params.size ? '?' + params.toString() : '', 'GET', undefined, fetchImpl);
};
export const getUser = (id, fetchImpl = fetch) => request(id + '/', 'GET', undefined, fetchImpl);
export const createUser = (data, fetchImpl = fetch) => request('', 'POST', data, fetchImpl);
export const editUser = (id, data, fetchImpl = fetch) => request(id + '/', 'PATCH', data, fetchImpl);
export const userAction = (id, action, data = {}, fetchImpl = fetch) => request(id + '/' + action + '/', 'POST', data, fetchImpl);
export const userAudit = (before = null, fetchImpl = fetch) =>
  request('audit/' + (before ? '?before=' + encodeURIComponent(before) : ''), 'GET', undefined, fetchImpl);
