import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adjustInventory, calculateInventory, changeOrderStatus, createOrder, editOrder,
  getActiveMenu, getBogotaISODate, getPublicMenuDishes, migrateWorkflow, publishMenu, recordWaste,
  requestMenuAuthorization, saveMenuDraft, selectCatalog
} from './workflow.js';
import { buildReportData } from './reporting.js';

const TODAY = getBogotaISODate();
const TOMORROW = new Date(Date.parse(`${TODAY}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

function fixture() {
  return migrateWorkflow({
    catalog: [{ id: 'dish-1', name: 'Pollo', description: 'Descripción original', price: 12000, active: true, isSpecial: false, prepared: 10, available: 10, reserved: 0, sold: 0, waste: 0, minStock: 2, demoImage: 'pollo.jpg' }],
    menus: [{ id: 'menu-1', title: 'Menú original', date: TODAY, version: 1, status: 'Publicado', authorized: true, dishIds: ['dish-1'], notes: 'Notas' }],
    orders: []
  });
}

function order(qty = 2, id = 'ORDER-1') {
  return { id, date: TODAY, customerName: 'Cliente', phone: '3000000000', address: 'Dirección', notes: '', items: [{ dishId: 'dish-1', name: 'Pollo', price: 12000, qty, notes: '' }] };
}

function placed(qty = 2, id = 'ORDER-1') {
  return createOrder(fixture(), order(qty, id));
}

test('pedido de dos porciones: disponibles -2 y reservadas +2', () => {
  const state = placed();
  assert.deepEqual(selectCatalog(state).map(({ available, reserved, sold }) => ({ available, reserved, sold })), [{ available: 8, reserved: 2, sold: 0 }]);
  assert.equal(state.inventoryMovements.at(-1).type, 'Reserva');
});

test('confirmar pedido no cambia existencias', () => {
  const state = placed();
  const next = changeOrderStatus(state, 'ORDER-1', 'Confirmado');
  assert.deepEqual(calculateInventory(next, 'dish-1'), calculateInventory(state, 'dish-1'));
});

test('pasar a preparación no cambia existencias', () => {
  const confirmed = changeOrderStatus(placed(), 'ORDER-1', 'Confirmado');
  const next = changeOrderStatus(confirmed, 'ORDER-1', 'En preparación');
  assert.deepEqual(calculateInventory(next, 'dish-1'), calculateInventory(confirmed, 'dish-1'));
});

test('entregar libera reservadas y suma cantidades vendidas', () => {
  const preparing = changeOrderStatus(changeOrderStatus(placed(), 'ORDER-1', 'Confirmado'), 'ORDER-1', 'En preparación');
  const delivered = changeOrderStatus(preparing, 'ORDER-1', 'Entregado');
  assert.deepEqual(selectCatalog(delivered).map(({ available, reserved, sold }) => ({ available, reserved, sold })), [{ available: 8, reserved: 0, sold: 2 }]);
  assert.equal(delivered.inventoryMovements.at(-1).type, 'Entrega');
});

test('repetir una entrega es idempotente y no duplica movimientos ni ventas', () => {
  const delivered = changeOrderStatus(changeOrderStatus(placed(), 'ORDER-1', 'Confirmado'), 'ORDER-1', 'Entregado');
  const repeated = changeOrderStatus(delivered, 'ORDER-1', 'Entregado');
  assert.equal(repeated.inventoryMovements.filter((movement) => movement.type === 'Entrega').length, 1);
  assert.equal(calculateInventory(repeated, 'dish-1').sold, 2);
});

test('cancelar un pedido activo libera la reserva', () => {
  const cancelled = changeOrderStatus(placed(), 'ORDER-1', 'Cancelado');
  assert.deepEqual(selectCatalog(cancelled).map(({ available, reserved }) => ({ available, reserved })), [{ available: 10, reserved: 0 }]);
  assert.equal(cancelled.inventoryMovements.at(-1).type, 'Liberación');
});

test('editar aumentando cantidades reserva solamente la diferencia', () => {
  const state = placed(2);
  const edited = editOrder(state, 'ORDER-1', { items: [{ dishId: 'dish-1', name: 'Pollo', price: 12000, qty: 4 }] });
  assert.deepEqual(selectCatalog(edited).map(({ available, reserved }) => ({ available, reserved })), [{ available: 6, reserved: 4 }]);
  assert.equal(edited.orders[0].total, 48000);
});

test('editar reduciendo cantidades libera solamente la diferencia', () => {
  const state = placed(4);
  const edited = editOrder(state, 'ORDER-1', { items: [{ dishId: 'dish-1', name: 'Pollo', price: 12000, qty: 1 }] });
  assert.deepEqual(selectCatalog(edited).map(({ available, reserved }) => ({ available, reserved })), [{ available: 9, reserved: 1 }]);
});

test('rechaza pedidos por encima de las existencias', () => {
  assert.throws(() => createOrder(fixture(), order(11)), /No hay suficientes/);
});

test('ajustes y mermas no permiten existencias negativas y dejan trazabilidad', () => {
  const state = placed(9);
  const lowPrepared = adjustInventory(state, 'dish-1', -2, 'Conteo');
  assert.equal(calculateInventory(lowPrepared, 'dish-1').prepared, 8);
  assert.equal(calculateInventory(lowPrepared, 'dish-1').available, 0);
  assert.throws(() => recordWaste(state, 'dish-1', 2, 'Dañado'), /supera/);
  const adjusted = adjustInventory(state, 'dish-1', 1, 'Producción adicional');
  const withWaste = recordWaste(adjusted, 'dish-1', 1, 'Porción dañada');
  assert.equal(calculateInventory(withWaste, 'dish-1').available, 1);
  assert.deepEqual(withWaste.inventoryMovements.slice(-2).map(({ type }) => type), ['Ajuste de preparados', 'Merma']);
});

test('los snapshots y el historial conservan los datos anteriores del pedido', () => {
  const state = placed(2);
  const edited = editOrder(state, 'ORDER-1', { items: [{ dishId: 'dish-1', name: 'Pollo actualizado', price: 15000, qty: 1 }], notes: 'Sin ensalada' });
  assert.equal(edited.orders[0].originalSnapshot.total, 24000);
  assert.equal(edited.orders[0].history[0].before.items[0].name, 'Pollo');
  assert.equal(edited.orders[0].history[0].after.items[0].name, 'Pollo actualizado');
  assert.equal(edited.orders[0].total, 15000);
});

test('menú público conserva precio y descripción publicados y refleja inventario actual', () => {
  const state = placed(3);
  const dish = getPublicMenuDishes(state)[0];
  assert.equal(dish.description, 'Descripción original');
  assert.equal(dish.price, 12000);
  assert.equal(dish.available, 7);
});

test('menú futuro autorizado queda programado y no se publica antes de su fecha', () => {
  const state = fixture();
  const draft = saveMenuDraft(state, { title: 'Nuevo', date: TOMORROW, notes: '', items: state.catalog });
  const newId = draft.menus[0].id;
  assert.equal(getActiveMenu(draft).id, 'menu-1');
  assert.throws(() => publishMenu(draft, newId), /solicitud de autorización/);
  const requested = requestMenuAuthorization(draft, newId);
  assert.equal(getActiveMenu(requested).id, 'menu-1');
  const scheduled = publishMenu(requested, newId);
  assert.equal(getActiveMenu(scheduled).id, 'menu-1');
  assert.equal(scheduled.menus.find(menu => menu.id === newId).status, 'Aprobado y programado');
});

test('editar un menú pendiente invalida la solicitud y requiere autorización nuevamente', () => {
  const state = fixture();
  const draft = saveMenuDraft(state, { title: 'Nuevo', date: TOMORROW, notes: '', items: state.catalog });
  const id = draft.menus[0].id;
  const requested = requestMenuAuthorization(draft, id);
  const edited = saveMenuDraft(requested, { title: 'Nuevo corregido', date: TOMORROW, notes: '', items: state.catalog }, id);
  assert.equal(edited.menus.find((menu) => menu.id === id).status, 'Reemplazado');
  assert.equal(edited.menus.find((menu) => menu.status === 'Borrador').version, 2);
  assert.equal(edited.menus.find((menu) => menu.id === id).authorizationRequests[0].status, 'Reemplazada');
  assert.throws(() => publishMenu(edited, id), /solicitud de autorización/);
  assert.equal(getActiveMenu(edited).id, 'menu-1');
});

test('editar un menú publicado crea otra versión y conserva la anterior', () => {
  const state = fixture();
  const draft = saveMenuDraft(state, { title: 'Menú revisado', date: TODAY, notes: 'Versión 2', items: [{ ...state.catalog[0], price: 14000 }] }, 'menu-1');
  const v2 = draft.menus[0];
  assert.equal(v2.version, 2);
  assert.equal(v2.status, 'Borrador');
  assert.equal(draft.menus.find((menu) => menu.id === 'menu-1').title, 'Menú original');
  const published = publishMenu(requestMenuAuthorization(draft, v2.id), v2.id);
  assert.equal(published.menus.find((menu) => menu.id === 'menu-1').status, 'Reemplazado');
  assert.equal(published.menus.find((menu) => menu.id === 'menu-1').items[0].price, 12000);
  assert.equal(getActiveMenu(published).version, 2);
});

test('reportes siguen contando solo pedidos entregados sin duplicar ajustes', () => {
  let state = placed(2);
  state = changeOrderStatus(state, 'ORDER-1', 'Confirmado');
  state = changeOrderStatus(state, 'ORDER-1', 'Entregado');
  state = changeOrderStatus(createOrder(state, { ...order(1, 'ORDER-2'), date: '2026-12-18' }), 'ORDER-2', 'Cancelado');
  const report = buildReportData(state.orders, { start: '2026-12-18', end: '2026-12-18' });
  assert.equal(report.deliveredCount, 1);
  assert.equal(report.revenue, 24000);
  assert.equal(report.portionsSold, 2);
});
