import test from 'node:test';
import assert from 'node:assert/strict';
import {
  activateScheduledMenus, cancelMenuSchedule, createOrder, deleteMenuVersion,
  getActiveMenu, getBogotaISODate, getMenuDeleteBlockReason, getPublicMenuDishes,
  migrateWorkflow, publishMenu, rejectMenuAuthorization, requestMenuAuthorization,
  retirePublishedMenu, saveMenuDraft
} from './workflow.js';

const TODAY = getBogotaISODate();
const addDays = (date, days) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const TOMORROW = addDays(TODAY, 1);
const DISH = { id: 'dish-a', name: 'Sopa', description: 'Casera', price: 8000, active: true, prepared: 8, available: 8 };
const form = (date, title = 'Menú jornada') => ({ date, title, items: [{ ...DISH, dishId: DISH.id, menuAvailable: true }] });
function stateWithMenu(date = TODAY) {
  return migrateWorkflow({ catalog: [DISH], menus: [{ id: 'menu-v1', title: 'Publicado', date, version: 1, status: 'Publicado', authorized: true, publishedAt: `${date}T12:00:00.000Z`, dishIds: [DISH.id] }], orders: [] });
}

test('la fecha Bogota se calcula independientemente del cruce UTC', () => {
  assert.equal(getBogotaISODate(new Date('2026-01-02T02:30:00.000Z')), '2026-01-01');
});

test('unicidad central por fecha impide crear dos menús y editar conserva identidad y fecha', () => {
  const state = stateWithMenu();
  assert.throws(() => saveMenuDraft(state, form(TODAY)), /Ya existe un menú para esta fecha/);
  const version = saveMenuDraft(state, form(TODAY, 'Versión nueva'), 'menu-v1').menus[0];
  assert.equal(version.menuDateId, state.menus[0].menuDateId);
  assert.equal(version.seriesId, state.menus[0].seriesId);
  assert.equal(version.version, 2);
  assert.throws(() => saveMenuDraft(state, form(TOMORROW), 'menu-v1'), /fecha identifica el menú/);
});

test('editar solicitud reemplaza la versión y solicitud antiguas; la solicitud reemplazada no se aprueba', () => {
  const draft = saveMenuDraft(migrateWorkflow({ catalog: [DISH], menus: [], orders: [] }), form(TOMORROW));
  const old = draft.menus[0];
  const requested = requestMenuAuthorization(draft, old.id);
  const replacement = saveMenuDraft(requested, form(TOMORROW, 'Corrección'), old.id);
  assert.equal(replacement.menus.find(menu => menu.id === old.id).status, 'Reemplazado');
  assert.equal(replacement.menus.find(menu => menu.id === old.id).authorizationRequests[0].status, 'Reemplazada');
  assert.throws(() => publishMenu(replacement, old.id), /solicitud de autorización pendiente/);
  assert.equal(replacement.menus.find(menu => menu.status === 'Borrador').history.length, 1);
});

test('aprobación futura programa y activación en la fecha publica una sola versión', () => {
  const base = migrateWorkflow({ catalog: [DISH], menus: [], orders: [] });
  const draft = saveMenuDraft(base, form(TOMORROW));
  const id = draft.menus[0].id;
  const scheduled = publishMenu(requestMenuAuthorization(draft, id), id);
  assert.equal(scheduled.menus.find(menu => menu.id === id).status, 'Aprobado y programado');
  assert.equal(getActiveMenu(scheduled, new Date(`${TODAY}T17:00:00Z`)), null);
  const activated = activateScheduledMenus(scheduled, new Date(`${TOMORROW}T17:00:00Z`));
  assert.equal(getActiveMenu(activated, new Date(`${TOMORROW}T17:00:00Z`)).id, id);
  assert.equal(activateScheduledMenus(activated, new Date(`${TOMORROW}T17:00:00Z`)), activated);
  assert.equal(activated.inventoryDays[TOMORROW].menuId, id);
});

test('solicitud pendiente no publica y rechazo exige y conserva motivo', () => {
  const base = migrateWorkflow({ catalog: [DISH], menus: [], orders: [] });
  const draft = saveMenuDraft(base, form(TODAY));
  const id = draft.menus[0].id;
  const requested = requestMenuAuthorization(draft, id);
  assert.equal(getActiveMenu(requested), null);
  assert.throws(() => rejectMenuAuthorization(requested, id, '  '), /motivo/);
  const rejected = rejectMenuAuthorization(requested, id, 'Falta validar disponibilidad');
  assert.equal(rejected.menus[0].status, 'Rechazado');
  assert.equal(rejected.menus[0].authorizationRequests[0].reason, 'Falta validar disponibilidad');
});

test('pedido conserva snapshot de versión aunque se retire la publicación', () => {
  let state = stateWithMenu();
  state = {
    ...state,
    inventoryDays: {
      ...state.inventoryDays,
      [TODAY]: {
        ...state.inventoryDays[TODAY],
        opening: { [DISH.id]: { prepared: 8, manualReserved: 0, manualSold: 0, waste: 0 } }
      }
    }
  };
  const order = createOrder(state, { id: 'ORD-1', date: TODAY, menuId: 'menu-v1', menuVersion: 1, menuSnapshot: { id: 'menu-v1', date: TODAY, menuDateId: state.menus[0].menuDateId }, items: [{ dishId: DISH.id, name: DISH.name, price: 8000, qty: 1 }] });
  const retired = retirePublishedMenu(order, 'menu-v1');
  assert.equal(retired.orders[0].menuId, 'menu-v1');
  assert.equal(retired.orders[0].menuVersion, 1);
  assert.equal(getActiveMenu(retired), null);
});

test('no permite eliminar versión con pedidos, sí una versión aislada', () => {
  const empty = migrateWorkflow({ catalog: [DISH], menus: [], orders: [] });
  const draft = saveMenuDraft(empty, form(TODAY));
  const id = draft.menus[0].id;
  assert.equal(getMenuDeleteBlockReason(draft, id), '');
  assert.equal(deleteMenuVersion(draft, id).menus.length, 0);
  const dependent = saveMenuDraft(migrateWorkflow({ catalog: [DISH], menus: [], orders: [] }), form(TODAY));
  const dependentId = dependent.menus[0].id;
  dependent.orders = [{ id: 'ORD', menuId: dependentId, menuVersion: 1, menuDateId: dependent.menus[0].menuDateId, items: [] }];
  assert.match(getMenuDeleteBlockReason(dependent, dependentId), /pedido/);
  assert.throws(() => deleteMenuVersion(dependent, dependentId), /pedido/);
});

test('cancelar programación conserva el registro y la autorización como historial de flujo', () => {
  const base = migrateWorkflow({ catalog: [DISH], menus: [], orders: [] });
  const draft = saveMenuDraft(base, form(TOMORROW));
  const id = draft.menus[0].id;
  const scheduled = publishMenu(requestMenuAuthorization(draft, id), id);
  const cancelled = cancelMenuSchedule(scheduled, id);
  assert.equal(cancelled.menus[0].status, 'Retirado');
  assert.equal(cancelled.menus[0].history.at(-1).type, 'Programación cancelada');
});

test('migración consolida versiones publicadas duplicadas por fecha sin borrar registros', () => {
  const migrated = migrateWorkflow({ catalog: [DISH], orders: [], menus: [
    { id: 'old', date: TODAY, version: 1, status: 'Publicado', authorized: true, dishIds: [DISH.id] },
    { id: 'new', date: TODAY, version: 2, status: 'Publicado', authorized: true, dishIds: [DISH.id] }
  ] });
  assert.equal(migrated.menus.length, 2);
  assert.equal(migrated.menus.find(menu => menu.id === 'new').status, 'Publicado');
  assert.equal(migrated.menus.find(menu => menu.id === 'old').status, 'Reemplazado');
  assert.equal(getPublicMenuDishes(migrated).length, 1);
});
