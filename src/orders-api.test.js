import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OrderApiError,
  buildWhatsAppOrderUrl,
  cancelDeliveredAdminOrder,
  createPublicOrder,
  fetchAdminOrders,
  mapApiOrder,
  transitionAdminOrder,
  updateAdminOrder,
} from './orders-api.js';

const response = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data });

const serverOrder = (overrides = {}) => ({
  id: 'ORD-ABC123', client_key: 'key-1', menu_id: 3, menu_version: 2, menu_date: '2026-12-22',
  customer_name: 'Cliente de ejemplo', phone: '12025550100', delivery_address: 'Calle 8 # 2-10', notes: '',
  status: 'Pendiente de confirmación', total: '50000.00', created_at: '2026-12-22T15:00:00Z',
  items: [{ id: 4, dish_id: 8, name: 'Risotto snapshot', description: 'Con queso', image: '/media/risotto.jpg', qty: 2, quantity: 2, price: '25000.00', unit_price: '25000.00', subtotal: '50000.00', notes: '' }],
  menu_items: [{ dish_id: 8, name: 'Risotto snapshot', description: 'Con queso', price: '25000.00', image: '/media/risotto.jpg', is_active: true, menu_available: true }],
  history: [{ event_type: 'Pedido creado', status_from: '', status_to: 'Pendiente de confirmación', user: null, details: {}, at: '2026-12-22T15:00:00Z' }],
  ...overrides,
});

test('maps server order and immutable price snapshots for the existing UI', () => {
  const order = mapApiOrder(serverOrder());
  assert.equal(order.id, 'ORD-ABC123');
  assert.equal(order.menuId, 'db-menu-3');
  assert.equal(order.items[0].dishId, 'db-dish-8');
  assert.equal(order.items[0].price, 25000);
  assert.equal(order.total, 50000);
  assert.equal(order.availableMenuItems[0].id, 'db-dish-8');
  assert.equal(order.history[0].type, 'Pedido creado');
});

test('WhatsApp link uses the saved server order and keeps the pending state independent', () => {
  const saved = mapApiOrder(serverOrder());
  const url = buildWhatsAppOrderUrl(saved, 'ATA Cocina Oculta', '+1 (202) 555-0199', (date) => date, (amount) => `$${amount}`);
  assert.match(url, /^https:\/\/wa\.me\/12025550199\?/);
  const message = decodeURIComponent(url.split('?text=')[1]);
  assert.match(message, /Pedido: \*ORD-ABC123\*/);
  assert.match(message, /Risotto snapshot/);
  assert.match(message, /Total: \$50000/);
  assert.equal(saved.status, 'Pendiente de confirmación');
});

test('public creation sends only menu, item IDs, and quantities; server response supplies price and total', async () => {
  const calls = [];
  const fetchStub = async (url, options = {}) => {
    calls.push({ url, options });
    if (url === '/api/auth/csrf/') return response({ csrfToken: 'csrf-test' });
    return response(serverOrder(), 201);
  };
  const order = await createPublicOrder({
    clientKey: 'key-1', menuId: 'db-menu-3', menuVersion: 2,
    customerName: 'Cliente de ejemplo', phone: '12025550100', address: 'Calle 8 # 2-10', notes: '',
    items: [{ dishId: 'db-dish-8', qty: 2, price: 1 }],
  }, fetchStub);
  const payload = JSON.parse(calls[1].options.body);
  assert.equal(calls[1].url, '/api/orders/');
  assert.equal(calls[1].options.headers['X-CSRFToken'], 'csrf-test');
  assert.equal(calls[1].options.credentials, 'include');
  assert.deepEqual(payload.items, [{ dish_id: 8, quantity: 2, notes: '' }]);
  assert.equal('total' in payload, false);
  assert.equal(order.total, 50000);
});

test('public receipt builds WhatsApp from submitted details without requiring private server fields', async () => {
  const fetchStub = async (url) => url === '/api/auth/csrf/'
    ? response({ csrfToken: 'csrf-test' })
    : response({ id: 'ORD-RECEIPT', menu_date: '2026-12-22', total: '50000.00',
      items: [{ dish_id: 8, name: 'Risotto', quantity: 2, unit_price: '25000.00', subtotal: '50000.00' }] }, 201);
  const order = await createPublicOrder({
    clientKey: 'key-1', menuId: 'db-menu-3', menuVersion: 2, customerName: 'Cliente ficticio',
    phone: '12025550100', address: 'Dirección de prueba', notes: '',
    items: [{ dishId: 'db-dish-8', qty: 2, notes: 'Sin sal' }],
  }, fetchStub);
  assert.equal(order.history.length, 0);
  assert.equal(order.items[0].price, 25000);
  assert.equal(order.items[0].notes, 'Sin sal');
  const url = buildWhatsAppOrderUrl(order, 'ATA', '12025550199', (date) => date, String);
  assert.match(decodeURIComponent(url), /Cliente ficticio/);
});

test('admin list filter is encoded and session cookies are included', async () => {
  const rows = await fetchAdminOrders('En preparación', async (url, options) => {
    assert.equal(url, '/api/orders/?status=En%20preparaci%C3%B3n');
    assert.equal(options.credentials, 'include');
    return response([serverOrder({ status: 'En preparación' })]);
  });
  assert.equal(rows[0].status, 'En preparación');
});

test('admin transitions and delivered corrections use CSRF-protected endpoints', async () => {
  const calls = [];
  const fetchStub = async (url, options = {}) => {
    calls.push({ url, options });
    if (url === '/api/auth/csrf/') return response({ csrfToken: 'csrf-admin' });
    return response(serverOrder({ status: 'Entregado' }));
  };
  await transitionAdminOrder('ORD-ABC123', 'Entregado', '', fetchStub);
  await cancelDeliveredAdminOrder('ORD-ABC123', 'El cliente no recibió el pedido', fetchStub);
  assert.equal(calls[1].url, '/api/orders/ORD-ABC123/transition/');
  assert.equal(calls[3].url, '/api/orders/ORD-ABC123/cancel-delivery/');
  assert.equal(calls[3].options.headers['X-CSRFToken'], 'csrf-admin');
});

test('editing never sends a client-calculated total or price', async () => {
  let payload;
  const properFetch = async (url, options = {}) => {
    if (url === '/api/auth/csrf/') return response({ csrfToken: 'csrf-edit' });
    payload = JSON.parse(options.body);
    return response(serverOrder());
  };
  await updateAdminOrder('ORD-ABC123', {
    customerName: 'Cliente de ejemplo', phone: '12025550100', address: 'Calle 8 # 2-10', notes: '',
    items: [{ dishId: 'db-dish-8', qty: 3, price: 999999 }],
  }, properFetch);
  assert.equal(payload.items[0].quantity, 3);
  assert.equal('price' in payload.items[0], false);
  assert.equal('total' in payload, false);
});

test('network and session failures are visible to the caller', async () => {
  await assert.rejects(fetchAdminOrders('Todos', async () => { throw new Error('offline'); }), (error) => error instanceof OrderApiError && error.status === 0);
  await assert.rejects(fetchAdminOrders('Todos', async () => response({ detail: 'Sesión expirada' }, 401)), (error) => error.status === 401 && error.message === 'Sesión expirada');
});
