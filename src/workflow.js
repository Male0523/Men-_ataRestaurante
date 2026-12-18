const ACTIVE_STATUSES = new Set(['Pendiente de confirmación', 'Confirmado', 'En preparación']);
const EDITABLE_STATUSES = ACTIVE_STATUSES;
const TERMINAL_STATUSES = new Set(['Entregado', 'Cancelado']);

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

export function migrateWorkflow({ catalog = [], menus = [], orders = [], inventoryMovements = [] }) {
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

  const normalizedMenus = menus.map((menu) => ({
    ...menu,
    seriesId: menu.seriesId || menu.parentId || menu.id,
    version: Number(menu.version) || 1,
    items: snapshotMenuItems(menu, catalog),
    dishIds: (menu.dishIds || menu.items?.map((item) => item.dishId || item.id) || []).slice(),
    history: Array.isArray(menu.history) ? menu.history : []
  }));

  return {
    schemaVersion: 2,
    catalog: clone(catalog),
    menus: normalizedMenus,
    orders: normalizedOrders,
    inventoryOpening,
    inventoryMovements: [...openingMovements, ...inventoryMovements],
    migrationWarnings: []
  };
}

export function calculateInventory(workflow, dishId) {
  const opening = workflow.inventoryOpening?.[dishId];
  const dish = workflow.catalog.find((item) => item.id === dishId);
  if (!dish) return null;
  const base = opening || {
    prepared: asQuantity(dish.prepared ?? 0), sold: asQuantity(dish.sold ?? 0), waste: asQuantity(dish.waste ?? 0), legacyReserved: 0, discrepancy: 0
  };
  const preparedDelta = workflow.inventoryMovements.reduce((sum, movement) => sum + (movement.dishId === dishId ? Number(movement.deltaPrepared) || 0 : 0), 0);
  const soldDelta = workflow.inventoryMovements.reduce((sum, movement) => {
    if (movement.dishId !== dishId) return sum;
    if (movement.type === 'Entrega') return sum + asQuantity(movement.quantity);
    if (movement.type === 'Ajuste manual' && movement.effect === 'vendidas') return sum + Number(movement.deltaSold || 0);
    return sum;
  }, 0);
  const wasteDelta = workflow.inventoryMovements.reduce((sum, movement) => {
    if (movement.dishId !== dishId) return sum;
    if (movement.type === 'Merma') return sum + asQuantity(movement.quantity);
    if (movement.type === 'Ajuste manual' && movement.effect === 'merma') return sum + Number(movement.deltaWaste || 0);
    return sum;
  }, 0);
  const activeReserved = workflow.orders.filter((order) => ACTIVE_STATUSES.has(order.status)).reduce((sum, order) =>
    sum + order.items.filter((item) => item.dishId === dishId).reduce((itemSum, item) => itemSum + asQuantity(item.qty), 0), 0);
  const preparedCount = base.prepared + preparedDelta;
  const sold = base.sold + soldDelta;
  const waste = base.waste + wasteDelta;
  const reserved = base.legacyReserved + activeReserved;
  const rawAvailable = preparedCount - sold - waste - reserved;
  return {
    prepared: Math.max(0, preparedCount),
    available: Math.max(0, rawAvailable),
    reserved,
    sold: Math.max(0, sold),
    waste: Math.max(0, waste),
    discrepancy: Math.max(0, base.discrepancy || -rawAvailable)
  };
}

export function selectCatalog(workflow) {
  return workflow.catalog.map((dish) => ({ ...dish, ...calculateInventory(workflow, dish.id) }));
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
  const quantities = sumItemsByDish(order.items);
  for (const [dishId, qty] of quantities) {
    const dish = workflow.catalog.find((item) => item.id === dishId);
    if (!dish || dish.active === false) throw new Error('Uno de los platos ya no está disponible. Actualiza el menú y vuelve a intentar.');
    const balance = calculateInventory(workflow, dishId);
    if (qty > balance.available) throw new Error(`No hay suficientes porciones de ${dish.name}. Disponibles: ${balance.available}.`);
  }
  const movements = [...quantities].map(([dishId, qty]) => movement('Reserva', dishId, qty, order.id, 'Reserva al registrar pedido', { dedupeKey: `reserva:${order.id}:${dishId}` }));
  return withMovements(workflow, movements, { orders: [order, ...workflow.orders] });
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
      if (!workflow.inventoryMovements.some((item) => item.dedupeKey === dedupeKey)) movements.push(movement('Entrega', dishId, qty, order.id, 'Entrega del pedido', { dedupeKey }));
    }
  } else if (newStatus === 'Cancelado') {
    const quantities = sumItemsByDish(order.items);
    for (const [dishId, qty] of quantities) {
      movements.push(movement('Liberación', dishId, qty, order.id, 'Liberación al cancelar pedido', { dedupeKey: `liberacion:${order.id}:${dishId}` }));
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

export function editOrder(workflow, orderId, changes, { correction = false, reason = '' } = {}) {
  const original = workflow.orders.find((item) => item.id === orderId);
  if (!original) throw new Error('No se encontró el pedido.');
  const delivered = original.status === 'Entregado';
  if (delivered && (!correction || !reason.trim())) throw new Error('Las correcciones de pedidos entregados requieren una acción explícita y una observación.');
  if (!delivered && !EDITABLE_STATUSES.has(original.status)) throw new Error('Este pedido ya está cerrado y no se puede editar.');

  const items = (changes.items || []).map((item) => normalizeItem(item));
  const oldQty = sumItemsByDish(original.items);
  const newQty = sumItemsByDish(items);
  const dishIds = new Set([...oldQty.keys(), ...newQty.keys()]);
  const movements = [];
  for (const dishId of dishIds) {
    const delta = (newQty.get(dishId) || 0) - (oldQty.get(dishId) || 0);
    if (!delta) continue;
    const dish = workflow.catalog.find((item) => item.id === dishId);
    if (!dish) throw new Error('Uno de los platos del pedido ya no existe en el catálogo.');
    const balance = calculateInventory(workflow, dishId);
    if (delta > 0 && balance.available < delta) throw new Error(`No hay suficientes porciones de ${dish.name}. Disponibles: ${balance.available}.`);
    if (delivered) {
      movements.push(movement('Ajuste manual', dishId, delta, orderId, reason.trim(), { effect: 'vendidas', deltaSold: delta, direction: delta > 0 ? 'entrada' : 'salida' }));
    } else {
      movements.push(movement(delta > 0 ? 'Reserva' : 'Liberación', dishId, delta, orderId, reason.trim() || 'Ajuste de cantidades del pedido', { dedupeKey: `edicion:${orderId}:${makeId('DELTA')}` }));
    }
  }

  const total = items.reduce((sum, item) => sum + item.subtotal, 0);
  const after = { items: clone(items), total, notes: String(changes.notes ?? original.notes ?? ''), customerName: String(changes.customerName ?? original.customerName ?? ''), phone: String(changes.phone ?? original.phone ?? ''), address: String(changes.address ?? original.address ?? '') };
  const before = { items: clone(original.items), total: original.total, notes: original.notes || '', customerName: original.customerName || '', phone: original.phone || '', address: original.address || '' };
  const orders = workflow.orders.map((item) => item.id === orderId ? {
    ...item,
    ...after,
    history: [...(item.history || []), { type: delivered ? 'Corrección de entrega' : 'Edición', at: new Date().toISOString(), reason: String(reason || ''), before, after: clone(after) }]
  } : item);
  return withMovements(workflow, movements, { orders });
}

export function adjustInventory(workflow, dishId, delta, reason) {
  const quantity = Number(delta);
  if (!Number.isSafeInteger(quantity) || quantity === 0) throw new Error('Indica una cantidad entera distinta de cero.');
  if (!reason?.trim()) throw new Error('La observación del ajuste es obligatoria.');
  const balance = calculateInventory(workflow, dishId);
  if (!balance) throw new Error('No se encontró el plato.');
  if (quantity < 0 && balance.available < Math.abs(quantity)) throw new Error('El ajuste supera las porciones disponibles.');
  const item = movement('Ajuste manual', dishId, quantity, null, reason.trim(), { effect: 'preparadas', deltaPrepared: quantity, direction: quantity > 0 ? 'entrada' : 'salida' });
  return withMovements(workflow, [item]);
}

export function recordWaste(workflow, dishId, quantity, reason) {
  const qty = asQuantity(quantity, 'cantidad de merma');
  if (qty < 1) throw new Error('La merma debe ser mayor que cero.');
  if (!reason?.trim()) throw new Error('La observación de la merma es obligatoria.');
  const balance = calculateInventory(workflow, dishId);
  if (!balance || balance.available < qty) throw new Error('La merma supera las porciones disponibles.');
  return withMovements(workflow, [movement('Merma', dishId, qty, null, reason.trim())]);
}

export function saveDish(workflow, dishInput, editingId = null, reason = '') {
  const price = Number(dishInput.price);
  if (!dishInput.name?.trim() || !Number.isFinite(price) || price < 0) throw new Error('Nombre y precio válido son obligatorios.');
  if (editingId) {
    const existing = workflow.catalog.find((dish) => dish.id === editingId);
    if (!existing) throw new Error('No se encontró el plato.');
    const requestedAvailable = Number(dishInput.available);
    const balance = calculateInventory(workflow, editingId);
    const delta = Number.isFinite(requestedAvailable) ? Math.trunc(requestedAvailable) - balance.available : 0;
    if (delta && !reason.trim()) throw new Error('Escribe una observación para registrar el ajuste de existencias.');
    let next = { ...workflow, catalog: workflow.catalog.map((dish) => dish.id === editingId ? { ...dish, ...dishInput, price } : dish) };
    if (delta) next = adjustInventory(next, editingId, delta, reason);
    return next;
  }
  const available = asQuantity(dishInput.available ?? 0, 'existencias iniciales');
  const id = dishInput.id || makeId('dish');
  if (workflow.catalog.some((dish) => dish.id === id)) throw new Error('Ya existe un plato con ese identificador.');
  const dish = { ...dishInput, id, price, prepared: available, available, reserved: 0, sold: 0, waste: 0, minStock: Number(dishInput.minStock) || 5 };
  const opening = { prepared: available, sold: 0, waste: 0, legacyReserved: 0, discrepancy: 0 };
  return {
    ...workflow,
    catalog: [dish, ...workflow.catalog],
    inventoryOpening: { ...workflow.inventoryOpening, [id]: opening },
    inventoryMovements: [...workflow.inventoryMovements, { id: `opening-${id}`, at: new Date().toISOString(), dishId: id, type: 'Saldo inicial', quantity: available, referenceId: null, reason: 'Existencias iniciales del nuevo plato', opening: clone(opening) }]
  };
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
  return { ...workflow, menus };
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
