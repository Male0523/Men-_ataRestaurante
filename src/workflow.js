const ACTIVE_STATUSES = new Set(['Pendiente de confirmación', 'Confirmado', 'En preparación']);
const EDITABLE_STATUSES = ACTIVE_STATUSES;

const asQuantity = (value, label = 'cantidad') => {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0) throw new Error(`La ${label} debe ser un entero no negativo.`);
  return number;
};

const makeId = (prefix) => `${prefix}-${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`}`;
const clone = (value) => structuredClone(value);
const sumItemsByDish = (items = []) => items.reduce((map, item) => {
  map.set(item.dishId, (map.get(item.dishId) || 0) + asQuantity(item.qty));
  return map;
}, new Map());

function normalizeItem(item) {
  const qty = asQuantity(item.qty, 'cantidad del producto');
  if (!item.dishId || qty < 1) throw new Error('Cada producto del pedido debe tener plato y una cantidad mayor que cero.');
  const price = Number(item.unitPrice ?? item.price);
  if (!Number.isFinite(price) || price < 0) throw new Error('El precio del producto no es válido.');
  return {
    ...item,
    dishId: String(item.dishId),
    name: String(item.name || 'Producto sin nombre'),
    unitPrice: price,
    price,
    qty,
    subtotal: price * qty,
    notes: String(item.notes || '')
  };
}

function normalizeOrder(order) {
  const items = (order.items || []).map(normalizeItem);
  const total = items.reduce((sum, item) => sum + item.subtotal, 0);
  return {
    ...order,
    items,
    total,
    status: order.status || 'Pendiente de confirmación',
    inventoryDate: order.inventoryDate || order.menuSnapshot?.date || order.date || '',
    history: Array.isArray(order.history) ? order.history : [],
    originalSnapshot: order.originalSnapshot || { items: clone(items), total }
  };
}

function snapshotMenuItems(menu, catalog) {
  const sourceItems = Array.isArray(menu.items) && menu.items.length
    ? menu.items
    : (menu.dishIds || []).map((dishId) => {
      const dish = catalog.find((item) => item.id === dishId);
      return dish && { dishId, name: dish.name, description: dish.description, price: dish.price, isSpecial: dish.isSpecial, active: dish.active, image: dish.uploadedImage || dish.demoImage, objectPosition: dish.objectPosition };
    }).filter(Boolean);
  return sourceItems.map((item) => ({
    dishId: item.dishId || item.id,
    name: String(item.name || 'Producto sin nombre'),
    description: String(item.description || ''),
    price: Math.max(0, Number(item.price) || 0),
    isSpecial: Boolean(item.isSpecial),
    active: item.active !== false,
    menuAvailable: item.menuAvailable !== false,
    image: item.image || item.uploadedImage || item.demoImage || '',
    objectPosition: item.objectPosition || 'center'
  }));
}

export function migrateWorkflow({ catalog = [], menus = [], orders = [], inventoryMovements = [], inventoryDays = null, inventoryOpening: legacyOpening = null }) {
  const normalizedOrders = orders.map(normalizeOrder);
  const activeByDish = new Map();
  normalizedOrders.filter((order) => ACTIVE_STATUSES.has(order.status)).forEach((order) => {
    sumItemsByDish(order.items).forEach((qty, dishId) => activeByDish.set(dishId, (activeByDish.get(dishId) || 0) + qty));
  });

  const inventoryOpening = {};
  const openingMovements = [];
  catalog.forEach((dish) => {
    const prepared = asQuantity(dish.prepared ?? dish.available ?? 0, 'existencias preparadas');
    const oldReserved = asQuantity(dish.reserved ?? 0, 'existencias reservadas');
    const sold = asQuantity(dish.sold ?? 0, 'existencias vendidas');
    const waste = asQuantity(dish.waste ?? 0, 'merma');
    const activeOrders = activeByDish.get(dish.id) || 0;
    const legacyReserved = Math.max(0, oldReserved - activeOrders);
    const committed = sold + waste + legacyReserved + activeOrders;
    inventoryOpening[dish.id] = {
      prepared,
      sold,
      waste,
      legacyReserved,
      discrepancy: Math.max(0, committed - prepared)
    };
    openingMovements.push({
      id: `opening-${dish.id}`,
      at: new Date().toISOString(),
      dishId: dish.id,
      type: 'Saldo inicial',
      quantity: prepared,
      referenceId: null,
      reason: 'Saldo migrado sin eliminar los datos previos',
      opening: clone(inventoryOpening[dish.id])
    });
  });

  // Fold the previous v2 aggregate and undated ledger into the one-time opening balance.
  // The original movement rows remain in the ledger; date-based calculations ignore undated entries.
  if (legacyOpening) {
    for (const dish of catalog) {
      const previous = legacyOpening[dish.id];
      if (!previous) continue;
      const oldMovements = inventoryMovements.filter((item) => item.dishId === dish.id && !item.inventoryDate);
      inventoryOpening[dish.id] = {
        prepared: Math.max(0, Number(previous.prepared || 0) + oldMovements.reduce((sum, item) => sum + (Number(item.deltaPrepared) || 0), 0)),
        sold: Math.max(0, Number(previous.sold || 0) + oldMovements.reduce((sum, item) => sum + (item.type === 'Entrega' ? Number(item.quantity) || 0 : item.type === 'Ajuste manual' && item.effect === 'vendidas' ? Number(item.deltaSold) || 0 : 0), 0)),
        waste: Math.max(0, Number(previous.waste || 0) + oldMovements.reduce((sum, item) => sum + (item.type === 'Merma' ? Number(item.quantity) || 0 : 0), 0)),
        legacyReserved: Math.max(0, Number(previous.legacyReserved || 0)),
        discrepancy: Number(previous.discrepancy) || 0
      };
    }
  }

  const normalizedMenus = menus.map((menu) => ({
    ...menu,
    seriesId: menu.seriesId || menu.parentId || menu.id,
    version: Number(menu.version) || 1,
    items: snapshotMenuItems(menu, catalog),
    publishedSnapshot: menu.publishedSnapshot ? snapshotMenuItems({ items: menu.publishedSnapshot }, catalog) : menu.publishedSnapshot,
    dishIds: (menu.dishIds || menu.items?.map((item) => item.dishId || item.id) || []).slice(),
    history: Array.isArray(menu.history) ? menu.history : []
  }));

  const approvedMenus = normalizedMenus.filter((menu) => menu.authorized && ['Publicado', 'Finalizado'].includes(menu.status) && menu.date);
  const seedDate = approvedMenus.find((menu) => menu.status === 'Publicado')?.date || normalizedOrders[0]?.inventoryDate || new Date().toISOString().slice(0, 10);
  const seedMenu = approvedMenus.find((menu) => menu.date === seedDate);
  const dailyInventory = inventoryDays && typeof inventoryDays === 'object' ? clone(inventoryDays) : {};
  if (!inventoryDays && seedMenu) {
    const opening = {};
    for (const dish of catalog) {
      const deliveredAcrossDates = normalizedOrders.filter((order) => order.status === 'Entregado')
        .flatMap((order) => order.items).filter((item) => item.dishId === dish.id).reduce((sum, item) => sum + item.qty, 0);
      const old = inventoryOpening[dish.id];
      opening[dish.id] = {
        prepared: old.prepared,
        manualReserved: Math.max(0, old.legacyReserved),
        manualSold: Math.max(0, old.sold - deliveredAcrossDates),
        waste: old.waste
      };
    }
    dailyInventory[seedDate] = {
      date: seedDate,
      menuId: seedMenu.id,
      menuVersion: seedMenu.version,
      menuSnapshot: clone(seedMenu.publishedSnapshot || seedMenu.items),
      opening,
      migratedAt: new Date().toISOString()
    };
  }
  for (const date of new Set(approvedMenus.map((menu) => menu.date))) {
    if (!dailyInventory[date]) {
      const approvedForDate = approvedMenus.filter((menu) => menu.date === date)
        .sort((a, b) => Number(b.status === 'Publicado') - Number(a.status === 'Publicado') || (Number(b.version) || 1) - (Number(a.version) || 1))[0];
      dailyInventory[date] = {
        date,
        menuId: approvedForDate.id,
        menuVersion: approvedForDate.version,
        menuSnapshot: clone(approvedForDate.publishedSnapshot || approvedForDate.items),
        opening: {}
      };
    }
  }

  return {
    schemaVersion: 3,
    catalog: clone(catalog),
    menus: normalizedMenus,
    orders: normalizedOrders,
    inventoryOpening,
    inventoryDays: dailyInventory,
    inventoryMovements: [...openingMovements, ...inventoryMovements],
    migrationWarnings: []
  };
}

export function getApprovedMenuForDate(workflow, date) {
  return workflow.menus.filter((menu) => menu.date === date && menu.authorized && ['Publicado', 'Finalizado'].includes(menu.status) && (menu.publishedAt || menu.status === 'Publicado'))
    .sort((a, b) => Number(b.status === 'Publicado') - Number(a.status === 'Publicado') || (Number(b.version) || 1) - (Number(a.version) || 1))[0] || null;
}

function makeInventoryDay(menu, date) {
  if (!menu) return null;
  return {
    date,
    menuId: menu.id,
    menuVersion: Number(menu.version) || 1,
    menuSnapshot: clone(menu.publishedSnapshot || menu.items || []),
    opening: {}
  };
}

export function getInventoryDay(workflow, date) {
  if (!date) return null;
  return workflow.inventoryDays?.[date] || makeInventoryDay(getApprovedMenuForDate(workflow, date), date);
}

export function getInventoryMenuDishes(workflow, date) {
  const day = getInventoryDay(workflow, date);
  if (!day) return [];
  return day.menuSnapshot.filter((item) => item.active !== false && item.menuAvailable !== false)
    .map((item) => {
      const dish = workflow.catalog.find((entry) => entry.id === item.dishId);
      return dish ? { ...dish, ...item, id: item.dishId } : null;
    }).filter(Boolean);
}

export function getDefaultInventoryDate(workflow) {
  return getActiveMenu(workflow)?.date || Object.keys(workflow.inventoryDays || {}).sort().at(-1) || new Date().toISOString().slice(0, 10);
}

function ensureInventoryDay(workflow, date) {
  const existing = workflow.inventoryDays?.[date];
  if (existing) return workflow;
  const day = makeInventoryDay(getApprovedMenuForDate(workflow, date), date);
  if (!day) throw new Error('No existe un menú aprobado para esta fecha.');
  return { ...workflow, inventoryDays: { ...(workflow.inventoryDays || {}), [date]: day } };
}

export function calculateInventory(workflow, dishId, date = getDefaultInventoryDate(workflow)) {
  const day = getInventoryDay(workflow, date);
  if (!day || !day.menuSnapshot.some((item) => item.dishId === dishId && item.active !== false && item.menuAvailable !== false)) return null;
  const dish = workflow.catalog.find((item) => item.id === dishId);
  if (!dish) return null;
  const opening = day.opening?.[dishId] || { prepared: 0, manualReserved: 0, manualSold: 0, waste: 0 };
  const dayMovements = workflow.inventoryMovements.filter((item) => item.dishId === dishId && item.inventoryDate === date);
  const preparedCount = opening.prepared + dayMovements.reduce((sum, item) => sum + (Number(item.deltaPrepared) || 0), 0);
  const manualReserved = Math.max(0, opening.manualReserved + dayMovements.reduce((sum, item) => sum + (Number(item.deltaManualReserved) || 0), 0));
  const manualSold = Math.max(0, opening.manualSold + dayMovements.reduce((sum, item) => sum + (Number(item.deltaManualSold) || 0), 0));
  const activeReserved = workflow.orders.filter((order) => ACTIVE_STATUSES.has(order.status) && order.inventoryDate === date)
    .reduce((sum, order) => sum + order.items.filter((item) => item.dishId === dishId).reduce((itemSum, item) => itemSum + asQuantity(item.qty), 0), 0);
  const orderSold = workflow.orders.filter((order) => order.status === 'Entregado' && order.inventoryDate === date)
    .reduce((sum, order) => sum + order.items.filter((item) => item.dishId === dishId).reduce((itemSum, item) => itemSum + asQuantity(item.qty), 0), 0);
  const waste = Math.max(0, (Number(opening.waste) || 0) + dayMovements.reduce((sum, item) => sum + (Number(item.deltaWaste) || 0), 0));
  const sold = manualSold + orderSold;
  const reserved = manualReserved + activeReserved;
  const rawAvailable = preparedCount - sold - waste - reserved;
  return {
    prepared: Math.max(0, preparedCount),
    available: Math.max(0, rawAvailable),
    reserved,
    manualReserved,
    orderReserved: activeReserved,
    sold,
    manualSold,
    orderSold,
    waste: Math.max(0, waste),
    discrepancy: Math.max(0, -rawAvailable)
  };
}

export function selectCatalog(workflow, date = getDefaultInventoryDate(workflow)) {
  return workflow.catalog.map((dish) => ({ ...dish, ...(calculateInventory(workflow, dish.id, date) || { prepared: 0, available: 0, reserved: 0, sold: 0, waste: 0 }) }));
}

function movement(type, dishId, quantity, referenceId, reason, extra = {}) {
  return {
    id: makeId('MOV'), at: new Date().toISOString(), dishId, type,
    quantity: Math.abs(quantity), referenceId: referenceId || null,
    reason: String(reason || ''), ...extra
  };
}

function withMovements(workflow, movements, update = {}) {
  return { ...workflow, ...update, inventoryMovements: [...workflow.inventoryMovements, ...movements] };
}

export function createOrder(workflow, input) {
  if (workflow.orders.some((order) => order.id === input.id)) throw new Error('Ya existe un pedido con ese identificador.');
  const order = normalizeOrder({ ...input, status: 'Pendiente de confirmación', createdAt: input.createdAt || new Date().toISOString() });
  if (!order.inventoryDate) throw new Error('El pedido necesita una fecha de inventario.');
  const menu = getApprovedMenuForDate(workflow, order.inventoryDate);
  if (!menu) throw new Error('No existe un menú aprobado para la fecha del pedido.');
  const allowed = new Set((menu.publishedSnapshot || menu.items || []).filter((item) => item.active && item.menuAvailable).map((item) => item.dishId));
  const quantities = sumItemsByDish(order.items);
  let next = ensureInventoryDay(workflow, order.inventoryDate);
  for (const [dishId, qty] of quantities) {
    const dish = workflow.catalog.find((item) => item.id === dishId);
    if (!allowed.has(dishId) || !dish || dish.active === false) throw new Error('Uno de los platos no pertenece al menú aprobado para esa fecha. Actualiza el menú y vuelve a intentar.');
    const balance = calculateInventory(next, dishId, order.inventoryDate);
    if (qty > balance.available) throw new Error(`No hay suficientes porciones de ${dish.name}. Disponibles: ${balance.available}.`);
  }
  const movements = [...quantities].map(([dishId, qty]) => movement('Reserva', dishId, qty, order.id, 'Reserva al registrar pedido', { inventoryDate: order.inventoryDate, source: 'pedido', dedupeKey: `reserva:${order.id}:${dishId}` }));
  return withMovements(next, movements, { orders: [order, ...next.orders] });
}

export function changeOrderStatus(workflow, orderId, newStatus) {
  const order = workflow.orders.find((item) => item.id === orderId);
  if (!order) throw new Error('No se encontró el pedido.');
  if (order.status === newStatus) return workflow;
  if (!ACTIVE_STATUSES.has(order.status)) throw new Error('Los pedidos entregados o cancelados no admiten cambios de estado.');
  if (newStatus === 'Entregado' && !['Confirmado', 'En preparación'].includes(order.status)) throw new Error('Confirma el pedido antes de marcarlo como entregado.');
  if (!['Confirmado', 'En preparación', 'Entregado', 'Cancelado'].includes(newStatus)) throw new Error('Estado de pedido no válido.');

  const movements = [];
  if (newStatus === 'Entregado') {
    const quantities = sumItemsByDish(order.items);
    for (const [dishId, qty] of quantities) {
      const dedupeKey = `entrega:${order.id}:${dishId}`;
      if (!workflow.inventoryMovements.some((item) => item.dedupeKey === dedupeKey)) movements.push(movement('Entrega', dishId, qty, order.id, 'Entrega del pedido', { inventoryDate: order.inventoryDate, source: 'pedido', dedupeKey }));
    }
  } else if (newStatus === 'Cancelado') {
    const quantities = sumItemsByDish(order.items);
    for (const [dishId, qty] of quantities) {
      movements.push(movement('Liberación', dishId, qty, order.id, 'Liberación al cancelar pedido', { inventoryDate: order.inventoryDate, source: 'pedido', dedupeKey: `liberacion:${order.id}:${dishId}` }));
    }
  }
  const orders = workflow.orders.map((item) => item.id === orderId ? {
    ...item,
    status: newStatus,
    deliveredAt: newStatus === 'Entregado' ? new Date().toISOString() : item.deliveredAt,
    statusHistory: [...(item.statusHistory || []), { from: item.status, to: newStatus, at: new Date().toISOString() }]
  } : item);
  return withMovements(workflow, movements, { orders });
}

export function cancelDeliveredOrder(workflow, orderId, reason) {
  const order = workflow.orders.find((item) => item.id === orderId);
  if (!order) throw new Error('No se encontró el pedido.');
  if (order.deliveryCancelledAt || order.status === 'Cancelado') return workflow;
  if (order.status !== 'Entregado') throw new Error('Solo se puede cancelar excepcionalmente una entrega ya registrada.');
  if (!String(reason || '').trim()) throw new Error('La observación es obligatoria para cancelar una entrega.');
  const at = new Date().toISOString();
  const movements = [...sumItemsByDish(order.items)].map(([dishId, qty]) => movement('Reversión de entrega', dishId, qty, orderId, reason.trim(), {
    inventoryDate: order.inventoryDate,
    source: 'cancelación excepcional',
    deltaSold: -qty,
    dedupeKey: `cancelar-entrega:${orderId}:${dishId}`
  }));
  const orders = workflow.orders.map((item) => item.id === orderId ? {
    ...item,
    status: 'Cancelado',
    deliveryCancelledAt: at,
    deliveryCancellationReason: reason.trim(),
    statusHistory: [...(item.statusHistory || []), { from: 'Entregado', to: 'Cancelado', at, reason: reason.trim(), exceptionalDeliveryCancellation: true }]
  } : item);
  return withMovements(workflow, movements, { orders });
}

export function editOrder(workflow, orderId, changes, { reason = '' } = {}) {
  const original = workflow.orders.find((item) => item.id === orderId);
  if (!original) throw new Error('No se encontró el pedido.');
  const delivered = original.status === 'Entregado';
  if (delivered) throw new Error('Un pedido entregado no admite corrección de trazabilidad. Usa Cancelar entrega con una observación obligatoria si no fue entregado.');
  if (!EDITABLE_STATUSES.has(original.status)) throw new Error('Este pedido ya está cerrado y no se puede editar.');

  const items = (changes.items || []).map((item) => normalizeItem(item));
  if (!items.length) throw new Error('El pedido debe conservar al menos un producto; cancélalo si ya no se va a atender.');
  const oldQty = sumItemsByDish(original.items);
  const newQty = sumItemsByDish(items);
  const dishIds = new Set([...oldQty.keys(), ...newQty.keys()]);
  const movements = [];
  for (const dishId of dishIds) {
    const delta = (newQty.get(dishId) || 0) - (oldQty.get(dishId) || 0);
    if (!delta) continue;
    const dish = workflow.catalog.find((item) => item.id === dishId);
    if (!dish) throw new Error('Uno de los platos del pedido ya no existe en el catálogo.');
    const balance = calculateInventory(workflow, dishId, original.inventoryDate);
    if (!balance) throw new Error('El producto no está incluido en el menú aprobado para la fecha del pedido.');
    if (delta > 0 && balance.available < delta) throw new Error(`No hay suficientes porciones de ${dish.name}. Disponibles: ${balance.available}.`);
    movements.push(movement(delta > 0 ? 'Reserva' : 'Liberación', dishId, delta, orderId, reason.trim() || 'Ajuste de cantidades del pedido', { inventoryDate: original.inventoryDate, source: 'pedido', dedupeKey: `edicion:${orderId}:${makeId('DELTA')}` }));
  }

  const total = items.reduce((sum, item) => sum + item.subtotal, 0);
  const after = { items: clone(items), total, notes: String(changes.notes ?? original.notes ?? ''), customerName: String(changes.customerName ?? original.customerName ?? ''), phone: String(changes.phone ?? original.phone ?? ''), address: String(changes.address ?? original.address ?? '') };
  const before = { items: clone(original.items), total: original.total, notes: original.notes || '', customerName: original.customerName || '', phone: original.phone || '', address: original.address || '' };
  const orders = workflow.orders.map((item) => item.id === orderId ? {
    ...item,
    ...after,
    history: [...(item.history || []), { type: 'Corrección de trazabilidad', at: new Date().toISOString(), reason: String(reason || ''), before, after: clone(after) }]
  } : item);
  return withMovements(workflow, movements, { orders });
}

export function adjustInventory(workflow, dishId, delta, reason) {
  const quantity = Number(delta);
  if (!Number.isSafeInteger(quantity) || quantity === 0) throw new Error('Indica una cantidad entera distinta de cero.');
  if (!reason?.trim()) throw new Error('La observación del ajuste es obligatoria.');
  const date = getDefaultInventoryDate(workflow);
  const balance = calculateInventory(workflow, dishId, date);
  if (!balance) throw new Error('No se encontró el plato en el menú aprobado de esta fecha.');
  return adjustDailyInventory(workflow, date, dishId, 'prepared', balance.prepared + quantity, reason);
}

export function recordWaste(workflow, dishId, quantity, reason) {
  const qty = asQuantity(quantity, 'cantidad de merma');
  if (qty < 1) throw new Error('La merma debe ser mayor que cero.');
  if (!reason?.trim()) throw new Error('La observación de la merma es obligatoria.');
  const date = getDefaultInventoryDate(workflow);
  const balance = calculateInventory(workflow, dishId, date);
  if (!balance || balance.available < qty) throw new Error('La merma supera las porciones disponibles.');
  const next = ensureInventoryDay(workflow, date);
  return withMovements(next, [movement('Merma', dishId, qty, null, reason.trim(), { inventoryDate: date, deltaWaste: qty, source: 'manual' })]);
}

export function adjustDailyInventory(workflow, date, dishId, field, value, reason = '') {
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error('La cantidad debe ser un entero no negativo.');
  const next = ensureInventoryDay(workflow, date);
  const balance = calculateInventory(next, dishId, date);
  if (!balance) throw new Error('El plato no está incluido en el menú aprobado de esta fecha.');
  const opening = next.inventoryDays[date].opening?.[dishId] || { prepared: 0, manualReserved: 0, manualSold: 0, waste: 0 };
  let item;
  if (field === 'prepared') {
    const delta = amount - balance.prepared;
    if (!delta) return next;
    item = movement('Ajuste de preparados', dishId, delta, null, reason || 'Ajuste de cantidad preparada', { inventoryDate: date, deltaPrepared: delta, source: 'manual' });
  } else if (field === 'reserved') {
    const delta = amount - balance.manualReserved;
    if (!delta) return next;
    item = movement('Reserva manual', dishId, delta, null, reason || 'Reserva manual para cliente fijo', { inventoryDate: date, deltaManualReserved: delta, source: 'manual' });
  } else if (field === 'sold') {
    const delta = amount - balance.manualSold;
    if (!delta) return next;
    if (delta > balance.available) throw new Error('La venta manual supera las porciones disponibles.');
    item = movement('Venta manual', dishId, delta, null, reason || 'Venta directa registrada manualmente', { inventoryDate: date, deltaManualSold: delta, source: 'manual' });
  } else {
    throw new Error('El campo de inventario no es válido.');
  }
  // Preserve an opening row for this dish and date; subsequent changes remain auditable movements.
  const day = next.inventoryDays[date];
  const updatedDay = { ...day, opening: { ...day.opening, [dishId]: clone(opening) } };
  return withMovements({ ...next, inventoryDays: { ...next.inventoryDays, [date]: updatedDay } }, [item]);
}

export function saveDish(workflow, dishInput, editingId = null, reason = '') {
  const price = Number(dishInput.price);
  if (!dishInput.name?.trim() || !Number.isFinite(price) || price < 0) throw new Error('Nombre y precio válido son obligatorios.');
  if (editingId) {
    const existing = workflow.catalog.find((dish) => dish.id === editingId);
    if (!existing) throw new Error('No se encontró el plato.');
    return { ...workflow, catalog: workflow.catalog.map((dish) => dish.id === editingId ? { ...dish, ...dishInput, price } : dish) };
  }
  const id = dishInput.id || makeId('dish');
  if (workflow.catalog.some((dish) => dish.id === id)) throw new Error('Ya existe un plato con ese identificador.');
  const dish = { ...dishInput, id, price, prepared: 0, available: 0, reserved: 0, sold: 0, waste: 0, minStock: Number(dishInput.minStock) || 5 };
  return { ...workflow, catalog: [dish, ...workflow.catalog] };
}

function normalizeMenuForm(form, catalog) {
  const items = (form.items || form.dishIds?.map((dishId) => catalog.find((dish) => dish.id === dishId)).filter(Boolean) || []).map((item) => ({
    dishId: item.dishId || item.id,
    name: String(item.name || 'Producto sin nombre'),
    description: String(item.description || ''),
    price: Math.max(0, Number(item.price) || 0),
    isSpecial: Boolean(item.isSpecial),
    active: item.active !== false,
    menuAvailable: item.menuAvailable !== false,
    image: item.image || item.uploadedImage || item.demoImage || '',
    objectPosition: item.objectPosition || 'center'
  }));
  if (!String(form.title || '').trim() || !items.some((item) => item.menuAvailable)) throw new Error('El menú necesita un título y al menos un plato disponible.');
  return { title: String(form.title).trim(), date: String(form.date || ''), notes: String(form.notes || '').trim(), items, dishIds: items.map((item) => item.dishId) };
}

export function saveMenuDraft(workflow, form, menuId = null) {
  const normalized = normalizeMenuForm(form, workflow.catalog);
  const source = menuId && workflow.menus.find((item) => item.id === menuId);
  if (source && source.status !== 'Borrador' && source.status !== 'Pendiente de autorización') {
    const siblings = workflow.menus.filter((item) => item.seriesId === source.seriesId);
    const version = Math.max(...siblings.map((item) => Number(item.version) || 1)) + 1;
    const draft = { ...clone(source), ...normalized, id: makeId('menu'), seriesId: source.seriesId, version, status: 'Borrador', authorized: false, authorizedAt: null, requestedAt: null, publishedAt: null, history: [] };
    return { ...workflow, menus: [draft, ...workflow.menus] };
  }
  if (source) {
    return { ...workflow, menus: workflow.menus.map((item) => item.id === menuId ? {
      ...item,
      ...normalized,
      ...(item.status === 'Pendiente de autorización' ? { status: 'Borrador', authorized: false, requestedAt: null } : {}),
      updatedAt: new Date().toISOString()
    } : item) };
  }
  const id = makeId('menu');
  const menu = { ...normalized, id, seriesId: id, version: 1, status: 'Borrador', authorized: false, authorizedAt: null, history: [] };
  return { ...workflow, menus: [menu, ...workflow.menus] };
}

export function requestMenuAuthorization(workflow, menuId) {
  const menu = workflow.menus.find((item) => item.id === menuId);
  if (!menu || menu.status !== 'Borrador' || !menu.items.some((item) => item.menuAvailable)) throw new Error('Solo un borrador con platos disponibles puede solicitar autorización.');
  return { ...workflow, menus: workflow.menus.map((item) => item.id === menuId ? { ...item, status: 'Pendiente de autorización', requestedAt: new Date().toISOString() } : item) };
}

export function publishMenu(workflow, menuId) {
  const menu = workflow.menus.find((item) => item.id === menuId);
  if (!menu || menu.status !== 'Pendiente de autorización') throw new Error('El menú debe tener una solicitud de autorización pendiente.');
  const menus = workflow.menus.map((item) => {
    if (item.id === menuId) return { ...item, status: 'Publicado', authorized: true, authorizedAt: new Date().toISOString(), publishedAt: new Date().toISOString(), publishedSnapshot: clone(item.items) };
    if (item.status === 'Publicado') return { ...item, status: 'Finalizado' };
    return item;
  });
  const published = menus.find((item) => item.id === menuId);
  const inventoryDays = { ...(workflow.inventoryDays || {}) };
  if (published.date && !inventoryDays[published.date]) inventoryDays[published.date] = makeInventoryDay(published, published.date);
  return { ...workflow, menus, inventoryDays };
}

export function getActiveMenu(workflow) {
  return workflow.menus.find((menu) => menu.status === 'Publicado' && menu.authorized) || null;
}

export function getPublicMenuDishes(workflow) {
  const menu = getActiveMenu(workflow);
  if (!menu) return [];
  return (menu.publishedSnapshot || menu.items || []).filter((item) => item.active && item.menuAvailable).map((item) => {
    const dish = workflow.catalog.find((catalogDish) => catalogDish.id === item.dishId);
    if (!dish || dish.active === false) return null;
    return { ...dish, ...item, id: item.dishId, available: calculateInventory(workflow, item.dishId)?.available ?? 0 };
  }).filter(Boolean);
}
