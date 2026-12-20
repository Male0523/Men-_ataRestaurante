import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MenuApiError,
  fetchActiveMenu,
  fetchMenusAdmin,
  mapApiMenu,
  saveMenuDraft,
  toDateTimeLocal,
} from './menus-api.js';

const response = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data });

test('maps backend versions and snapshots without consulting mutable catalog values', () => {
  const menu = mapApiMenu({
    id: 7, date: '2026-12-22', menu_date_id: 'ata-menu:2026-12-22', version: 3,
    title: 'Publicación histórica', status: 'Publicado', authorized: true,
    items: [{ dish_id: 4, name: 'Nombre publicado', description: 'Snapshot', price: '26000.00', image: '/media/old.jpg', image_position: 'top', is_active: true, menu_available: true }],
    authorization_requests: [{ id: 9, status: 'Aprobada' }], history: [{ type: 'Autorizado', at: '2026-12-20T15:00:00Z', details: {} }],
  });
  assert.equal(menu.id, 'db-menu-7');
  assert.equal(menu.version, 3);
  assert.equal(menu.items[0].dishId, 'db-dish-4');
  assert.equal(menu.items[0].name, 'Nombre publicado');
  assert.equal(menu.items[0].price, 26000);
  assert.equal(menu.history[0].type, 'Autorizado');
});

test('converts schedule display to America/Bogota time', () => {
  assert.equal(toDateTimeLocal('2026-12-22T15:30:00.000Z'), '2026-12-22T10:30');
});

test('reads active menu from the public endpoint and accepts an empty published state', async () => {
  const menu = await fetchActiveMenu(async (url, options) => {
    assert.equal(url, '/api/menus/active/');
    assert.equal(options.credentials, 'include');
    return response({ menu: { id: 2, date: '2026-12-22', version: 1, status: 'Publicado', authorized: true, items: [] } });
  });
  assert.equal(menu.id, 'db-menu-2');
  assert.equal(await fetchActiveMenu(async () => response({ menu: null })), null);
});

test('returns an actionable network/API error instead of silently falling back to local menus', async () => {
  await assert.rejects(
    fetchMenusAdmin(async () => { throw new Error('offline'); }),
    (error) => error instanceof MenuApiError && error.status === 0 && error.message.includes('No hay conexión'),
  );
  await assert.rejects(
    fetchMenusAdmin(async () => response({ detail: 'Sesión expirada' }, 401)),
    (error) => error.status === 401 && error.message === 'Sesión expirada',
  );
});

test('saves drafts with a CSRF token and Bogota scheduled datetime', async () => {
  const calls = [];
  const fetchStub = async (url, options = {}) => {
    calls.push({ url, options });
    if (url === '/api/auth/csrf/') return response({ csrfToken: 'test-csrf' });
    return response({ id: 11, date: '2026-12-22', menu_date_id: 'ata-menu:2026-12-22', version: 1, title: 'Programado', status: 'Borrador', items: [] }, 201);
  };
  const saved = await saveMenuDraft({ title: 'Programado', date: '2026-12-22', scheduledAt: '2026-12-22T10:30', items: [{ backendDishId: 4, name: 'Risotto', price: 26000 }] }, null, fetchStub);
  assert.equal(saved.id, 'db-menu-11');
  assert.equal(calls[1].url, '/api/menus/');
  assert.equal(calls[1].options.headers['X-CSRFToken'], 'test-csrf');
  assert.equal(calls[1].options.credentials, 'include');
  assert.equal(JSON.parse(calls[1].options.body).scheduled_at, '2026-12-22T15:30:00.000Z');
});
