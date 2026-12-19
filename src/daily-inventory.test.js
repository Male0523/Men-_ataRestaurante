import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adjustDailyInventory, calculateInventory, cancelDeliveredOrder, changeOrderStatus,
  createOrder, editOrder, getApprovedMenuForDate, getInventoryMenuDishes, migrateWorkflow,
  getBogotaISODate, publishMenu, recordWaste, requestMenuAuthorization, saveMenuDraft
} from './workflow.js';
import { buildReportData } from './reporting.js';

const TODAY = getBogotaISODate();
const TOMORROW = new Date(Date.parse(`${TODAY}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const AFTER_TOMORROW = new Date(Date.parse(`${TOMORROW}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const IN_THREE_DAYS = new Date(Date.parse(`${AFTER_TOMORROW}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

function fixture() {
  const catalog = [
    { id: 'dish-a', name: 'Plato A', description: 'A', price: 10000, active: true, prepared: 10, available: 10, reserved: 0, sold: 0, waste: 0, minStock: 2, demoImage: 'a.jpg' },
    { id: 'dish-b', name: 'Plato B', description: 'B', price: 8000, active: true, prepared: 5, available: 5, reserved: 0, sold: 0, waste: 0, minStock: 1, demoImage: 'b.jpg' },
    { id: 'dish-c', name: 'Plato C no autorizado', description: 'C', price: 7000, active: true, prepared: 4, available: 4, reserved: 0, sold: 0, waste: 0, minStock: 1, demoImage: 'c.jpg' }
  ];
  const menus = [
    { id: 'menu-today', title: 'Menú autorizado', date: TODAY, version: 1, status: 'Publicado', authorized: true, publishedAt: '2026-12-18T08:00:00.000Z', dishIds: ['dish-a', 'dish-b'] },
    { id: 'menu-next', title: 'Menú siguiente', date: TOMORROW, version: 1, status: 'Publicado', authorized: true, publishedAt: '2026-12-18T09:00:00.000Z', dishIds: ['dish-b'] },
    { id: 'menu-draft', title: 'Borrador', date: AFTER_TOMORROW, version: 1, status: 'Borrador', authorized: false, dishIds: ['dish-c'] },
    { id: 'menu-pending', title: 'Pendiente', date: IN_THREE_DAYS, version: 1, status: 'Pendiente de autorización', authorized: false, dishIds: ['dish-c'] }
  ];
  return migrateWorkflow({ catalog, menus, orders: [] });
}

function order(date = TODAY, qty = 2, id = `ORDER-${date}`) {
  return { id, date, inventoryDate: date, menuId: date === TODAY ? 'menu-today' : 'menu-next', customerName: 'Cliente', items: [{ dishId: date === TODAY ? 'dish-a' : 'dish-b', name: 'Plato', price: 10000, qty }] };
}

test('cada fecha conserva su propio inventario', () => {
  const state = fixture();
  const tomorrow = adjustDailyInventory(state, TOMORROW, 'dish-b', 'prepared', 9);
  assert.equal(calculateInventory(tomorrow, 'dish-b', TOMORROW).prepared, 9);
  assert.equal(calculateInventory(tomorrow, 'dish-a', TODAY).prepared, 10);
  assert.equal(calculateInventory(tomorrow, 'dish-b', TODAY).prepared, 5);
});

test('el registro de merma usa la fecha seleccionada y no la fecha predeterminada', () => {
  const state = adjustDailyInventory(fixture(), TOMORROW, 'dish-b', 'prepared', 5);
  const next = recordWaste(state, 'dish-b', 1, 'Preparación derramada', TOMORROW, 'future-waste-1');
  assert.equal(calculateInventory(next, 'dish-b', TOMORROW).waste, 1);
  assert.equal(calculateInventory(next, 'dish-b', TOMORROW).available, 4);
  assert.equal(calculateInventory(next, 'dish-b', TODAY).waste, 0);
  assert.equal(next.inventoryMovements.at(-1).inventoryDate, TOMORROW);
});

test('solo carga platos del menú autorizado para esa fecha', () => {
  const state = fixture();
  assert.deepEqual(getInventoryMenuDishes(state, TODAY).map((dish) => dish.id), ['dish-a', 'dish-b']);
  assert.deepEqual(getInventoryMenuDishes(state, TOMORROW).map((dish) => dish.id), ['dish-b']);
  assert.equal(getApprovedMenuForDate(state, AFTER_TOMORROW), null);
  assert.throws(() => adjustDailyInventory(state, AFTER_TOMORROW, 'dish-c', 'prepared', 5), /No existe un menú aprobado/);
});

test('preparados acepta enteros no negativos y rechaza decimales y negativos', () => {
  const state = fixture();
  const updated = adjustDailyInventory(state, TODAY, 'dish-a', 'prepared', 12);
  assert.equal(calculateInventory(updated, 'dish-a', TODAY).prepared, 12);
  assert.throws(() => adjustDailyInventory(updated, TODAY, 'dish-a', 'prepared', -1), /entero no negativo/);
  assert.throws(() => adjustDailyInventory(updated, TODAY, 'dish-a', 'prepared', 1.5), /entero no negativo/);
});

test('disponibles se calcula con preparados menos reservas, ventas y merma', () => {
  let state = adjustDailyInventory(fixture(), TODAY, 'dish-a', 'prepared', 10);
  state = adjustDailyInventory(state, TODAY, 'dish-a', 'reserved', 2);
  state = adjustDailyInventory(state, TODAY, 'dish-a', 'sold', 3);
  assert.equal(calculateInventory(state, 'dish-a', TODAY).available, 5);
});

test('reservas manuales pueden superar preparados sin perder la cantidad pendiente', () => {
  let state = adjustDailyInventory(fixture(), TODAY, 'dish-a', 'prepared', 0);
  state = adjustDailyInventory(state, TODAY, 'dish-a', 'reserved', 3);
  assert.deepEqual({ reserved: calculateInventory(state, 'dish-a', TODAY).reserved, available: calculateInventory(state, 'dish-a', TODAY).available }, { reserved: 3, available: 0 });
  assert.equal(state.inventoryMovements.at(-1).type, 'Reserva manual');
});

test('un pedido crea una sola reserva automática ligada a su fecha', () => {
  const state = createOrder(fixture(), order(TODAY, 2, 'ORDER-A'));
  const balance = calculateInventory(state, 'dish-a', TODAY);
  assert.deepEqual({ reserved: balance.reserved, available: balance.available }, { reserved: 2, available: 8 });
  assert.equal(state.inventoryMovements.filter((item) => item.referenceId === 'ORDER-A' && item.type === 'Reserva').length, 1);
});

test('las reservas automáticas y manuales se suman sin duplicarse', () => {
  let state = adjustDailyInventory(fixture(), TODAY, 'dish-a', 'prepared', 10);
  state = adjustDailyInventory(state, TODAY, 'dish-a', 'reserved', 2);
  state = createOrder(state, order(TODAY, 3, 'ORDER-MIX'));
  const balance = calculateInventory(state, 'dish-a', TODAY);
  assert.deepEqual({ reserved: balance.reserved, manual: balance.manualReserved, orders: balance.orderReserved, available: balance.available }, { reserved: 5, manual: 2, orders: 3, available: 5 });
});

test('ventas manuales quedan separadas de pedidos e ingresos de reportes', () => {
  const state = adjustDailyInventory(fixture(), TODAY, 'dish-a', 'sold', 2);
  const balance = calculateInventory(state, 'dish-a', TODAY);
  assert.deepEqual({ sold: balance.sold, manual: balance.manualSold, orders: balance.orderSold }, { sold: 2, manual: 2, orders: 0 });
  assert.equal(state.inventoryMovements.at(-1).type, 'Venta manual');
  assert.equal(buildReportData([], { start: TODAY, end: TODAY }).revenue, 0);
});

test('entregar un pedido convierte su reserva en venta una sola vez', () => {
  let state = adjustDailyInventory(fixture(), TODAY, 'dish-a', 'prepared', 10);
  state = createOrder(state, order(TODAY, 3, 'ORDER-DELIVER'));
  state = changeOrderStatus(state, 'ORDER-DELIVER', 'Confirmado');
  state = changeOrderStatus(state, 'ORDER-DELIVER', 'Entregado');
  const balance = calculateInventory(state, 'dish-a', TODAY);
  assert.deepEqual({ reserved: balance.reserved, sold: balance.sold, available: balance.available }, { reserved: 0, sold: 3, available: 7 });
  assert.equal(state.inventoryMovements.filter((item) => item.dedupeKey === 'entrega:ORDER-DELIVER:dish-a').length, 1);
});

test('cancelar un pedido no entregado libera solo su propia reserva', () => {
  let state = adjustDailyInventory(fixture(), TODAY, 'dish-a', 'prepared', 10);
  state = createOrder(state, order(TODAY, 2, 'ORDER-CANCEL-A'));
  state = createOrder(state, order(TODAY, 3, 'ORDER-CANCEL-B'));
  state = changeOrderStatus(state, 'ORDER-CANCEL-A', 'Cancelado');
  assert.deepEqual({ reserved: calculateInventory(state, 'dish-a', TODAY).reserved, available: calculateInventory(state, 'dish-a', TODAY).available }, { reserved: 3, available: 7 });
});

test('cancelación excepcional de entrega requiere observación y revierte la venta una vez', () => {
  let state = adjustDailyInventory(fixture(), TODAY, 'dish-a', 'prepared', 10);
  state = createOrder(state, order(TODAY, 2, 'ORDER-ROLLBACK'));
  state = changeOrderStatus(state, 'ORDER-ROLLBACK', 'Confirmado');
  state = changeOrderStatus(state, 'ORDER-ROLLBACK', 'Entregado');
  assert.throws(() => editOrder(state, 'ORDER-ROLLBACK', { items: state.orders[0].items }), /no admite corrección de trazabilidad/);
  assert.throws(() => cancelDeliveredOrder(state, 'ORDER-ROLLBACK', ' '), /observación es obligatoria/);
  state = cancelDeliveredOrder(state, 'ORDER-ROLLBACK', 'No fue recibido por el cliente');
  const movementCount = state.inventoryMovements.length;
  const repeated = cancelDeliveredOrder(state, 'ORDER-ROLLBACK', 'Reintento');
  assert.equal(repeated.inventoryMovements.length, movementCount);
  assert.deepEqual({ status: repeated.orders[0].status, reason: repeated.orders[0].deliveryCancellationReason, sold: calculateInventory(repeated, 'dish-a', TODAY).sold, available: calculateInventory(repeated, 'dish-a', TODAY).available }, { status: 'Cancelado', reason: 'No fue recibido por el cliente', sold: 0, available: 10 });
  assert.equal(repeated.inventoryMovements.filter((item) => item.type === 'Reversión de entrega' && item.referenceId === 'ORDER-ROLLBACK').length, 1);
  assert.throws(() => changeOrderStatus(repeated, 'ORDER-ROLLBACK', 'Entregado'), /no admiten cambios/);
  assert.equal(repeated.orders[0].statusHistory.at(-1).reason, 'No fue recibido por el cliente');
  assert.ok(repeated.orders[0].deliveryCancelledAt);
});

test('al publicar la nueva versión del día reconcilia el menú y conserva el saldo de inventario', () => {
  let state = fixture();
  state = adjustDailyInventory(state, TODAY, 'dish-a', 'prepared', 12);
  const edit = saveMenuDraft(state, { title: 'Nueva versión', date: TODAY, items: [{ ...state.catalog[0], price: 11000 }] }, 'menu-today');
  const version = edit.menus.find((menu) => menu.status === 'Borrador');
  state = publishMenu(requestMenuAuthorization(edit, version.id), version.id);
  assert.equal(state.inventoryDays[TODAY].menuId, version.id);
  assert.equal(calculateInventory(state, 'dish-a', TODAY).prepared, 12);
  assert.equal(getInventoryMenuDishes(state, TODAY)[0].price, 11000);
});

test('reportes conservan compatibilidad: solo pedidos entregados generan ingresos', () => {
  let state = adjustDailyInventory(fixture(), TODAY, 'dish-a', 'prepared', 10);
  state = adjustDailyInventory(state, TODAY, 'dish-a', 'sold', 4);
  state = createOrder(state, order(TODAY, 2, 'ORDER-REPORT'));
  state = changeOrderStatus(state, 'ORDER-REPORT', 'Confirmado');
  state = changeOrderStatus(state, 'ORDER-REPORT', 'Entregado');
  const report = buildReportData(state.orders, { start: TODAY, end: TODAY, source: 'registrados' });
  assert.equal(report.deliveredCount, 1);
  assert.equal(report.revenue, 20000);
  assert.equal(calculateInventory(state, 'dish-a', TODAY).sold, 6);
});

test('migración de v2 conserva los saldos agregados sin borrar el libro anterior', () => {
  const legacy = {
    catalog: [{ id: 'dish-a', name: 'Plato A', price: 10000, active: true, prepared: 10, available: 5, reserved: 2, sold: 3, waste: 0 }],
    menus: [{ id: 'menu-old', title: 'Menú anterior', date: TODAY, version: 1, status: 'Publicado', authorized: true, dishIds: ['dish-a'] }],
    orders: [],
    inventoryOpening: { 'dish-a': { prepared: 8, sold: 1, waste: 0, legacyReserved: 1, discrepancy: 0 } },
    inventoryMovements: [{ id: 'old-prep', dishId: 'dish-a', type: 'Ajuste manual', deltaPrepared: 2, quantity: 2 }]
  };
  const state = migrateWorkflow(legacy);
  assert.equal(state.schemaVersion, 3);
  assert.equal(calculateInventory(state, 'dish-a', TODAY).prepared, 10);
  assert.equal(calculateInventory(state, 'dish-a', TODAY).reserved, 1);
  assert.ok(state.inventoryMovements.some((item) => item.id === 'old-prep'));
});
