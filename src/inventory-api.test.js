import test from 'node:test';
import assert from 'node:assert/strict';
import { InventoryApiError, actOnManualReservation, adjustInventory, createManualReservation, createManualSale, fetchInventoryDay, fetchPublicInventoryAvailability, mapInventoryDay } from './inventory-api.js';

const response = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data });

test('maps PostgreSQL balances without consulting local workflow or demo inventory', () => {
  const day = mapInventoryDay({
    date: '2026-12-21', menu: { id: 3, version: 2, title: 'Menú' },
    balances: [{ dish_id: 8, name: 'Risotto', prepared: 10, available: 4, reserved: 3, sold: 2, waste: 1, order_reserved: 2, manual_reserved: 1, image: '/media/risotto.jpg' }],
    totals: { prepared: 10, available: 4, reserved: 3, sold: 2, waste: 1 }, reservations: [], movements: [],
  });
  assert.equal(day.balances[0].dish.id, 'db-dish-8');
  assert.equal(day.balances[0].dish.backendId, 8);
  assert.equal(day.balances[0].available, 4);
  assert.equal(day.balances[0].image, '/media/risotto.jpg');
  assert.equal(day.balances[0].dish.image, '/media/risotto.jpg');
});

test('fetch reads selected date with cookies and returns backend-only balances', async () => {
  const day = await fetchInventoryDay('2026-12-21', async (url, options) => {
    assert.equal(url, '/api/inventory/daily/?date=2026-12-21');
    assert.equal(options.credentials, 'include');
    return response({ date: '2026-12-21', menu: {}, balances: [], totals: {}, reservations: [], movements: [] });
  });
  assert.equal(day.date, '2026-12-21');
});

test('successful empty inventory is distinct from request failure', async () => {
  const day = await fetchInventoryDay('2026-12-21', async () => response({
    date: '2026-12-21', menu: { id: 3, version: 1, title: 'Menú' },
    balances: [], totals: {}, reservations: [], movements: [],
  }));
  assert.deepEqual(day.balances, []);
  assert.equal(day.menu.title, 'Menú');
  await assert.rejects(
    fetchInventoryDay('2026-12-21', async () => response({ date: '2026-12-20', menu: {}, balances: [] })),
    (error) => error instanceof InventoryApiError && /otra fecha/.test(error.message),
  );
});

test('public availability contains only dish IDs and available quantities', async () => {
  const values = await fetchPublicInventoryAvailability('2026-12-21', async () => response({
    date: '2026-12-21', balances: [{ dish_id: 8, available: 4 }],
  }));
  assert.deepEqual(values, { 8: 4 });
});

test('inventory writes include session cookies and CSRF token', async () => {
  const calls = [];
  const fetchStub = async (url, options = {}) => {
    calls.push({ url, options });
    if (url === '/api/auth/csrf/') return response({ csrfToken: 'csrf-inventory' });
    return response({ detail: 'ok' }, 201);
  };
  await adjustInventory('2026-12-21', 8, 'prepared', 10, 'Preparación diaria', 'key-1', fetchStub);
  await createManualReservation('2026-12-21', 8, { clientKey: 'client-1', customerReference: 'Cliente de ejemplo', quantity: 2, notes: '' }, fetchStub);
  await actOnManualReservation(9, 'cancel', 'Cambio de plan', 'key-2', fetchStub);
  for (const call of calls.filter((item) => item.url !== '/api/auth/csrf/')) {
    assert.equal(call.options.credentials, 'include');
    assert.equal(call.options.headers['X-CSRFToken'], 'csrf-inventory');
  }
  assert.deepEqual(JSON.parse(calls[1].options.body), {
    date: '2026-12-21', dish_id: 8, field: 'prepared', quantity: 10,
    reason: 'Preparación diaria', operation_key: 'key-1',
  });
  assert.equal(calls[5].url, '/api/inventory/reservations/9/cancel/');
});

test('manual sale posts an idempotent delivered manual order with CSRF', async () => {
  const calls = [];
  const fetchStub = async (url, options = {}) => {
    calls.push({ url, options });
    if (url === '/api/auth/csrf/') return response({ csrfToken: 'csrf-sale' });
    return response({
      id: 'ORD-MANUAL-1', client_key: 'client-sale', menu_id: 5, menu_version: 1,
      menu_date: '2026-12-21', origin: 'manual', customer_reference: 'Caja 2',
      status: 'Entregado', total: '52000.00', items: [], menu_items: [], history: [],
    }, 200);
  };
  const order = await createManualSale('2026-12-21', 8, {
    quantity: 2, customerReference: 'Caja 2', reason: 'Venta de mostrador', clientKey: 'client-sale',
  }, fetchStub);
  const call = calls.find(item => item.url === '/api/inventory/manual-sales/');
  assert.equal(order.origin, 'manual');
  assert.equal(order.status, 'Entregado');
  assert.equal(call.options.credentials, 'include');
  assert.equal(call.options.headers['X-CSRFToken'], 'csrf-sale');
  assert.deepEqual(JSON.parse(call.options.body), {
    date: '2026-12-21', dish_id: 8, quantity: 2,
    customer_reference: 'Caja 2', reason: 'Venta de mostrador', client_key: 'client-sale',
  });
});

test('network, permissions and server validation errors reach the interface', async () => {
  await assert.rejects(fetchInventoryDay('2026-12-21', async () => { throw new Error('offline'); }), (error) => error instanceof InventoryApiError && error.status === 0);
  await assert.rejects(fetchInventoryDay('2026-12-21', async () => response({ detail: 'Unauthorized' }, 401)), (error) => error.status === 401 && /sesión administrativa expiró/i.test(error.message));
  await assert.rejects(fetchInventoryDay('2026-12-21', async () => response({ detail: 'Forbidden' }, 403)), (error) => error.status === 403 && /permiso/i.test(error.message));
  await assert.rejects(fetchInventoryDay('2026-12-21', async () => response({ detail: 'Database error' }, 500)), (error) => error.status === 500 && /Database error/.test(error.message));
  await assert.rejects(actOnManualReservation(1, 'delete', 'motivo', 'key', async () => response({})), (error) => error instanceof InventoryApiError);
});

test('una consulta fallida puede repetirse y resolver después', async () => {
  let calls = 0;
  const day = await (async () => {
    try { await fetchInventoryDay('2026-12-21', async () => { calls += 1; return response({ detail: 'Error temporal' }, 500); }); } catch {}
    return fetchInventoryDay('2026-12-21', async () => {
      calls += 1;
      return response({ date: '2026-12-21', menu: {}, balances: [], totals: {}, reservations: [], movements: [] });
    });
  })();
  assert.equal(calls, 2);
  assert.deepEqual(day.balances, []);
});
