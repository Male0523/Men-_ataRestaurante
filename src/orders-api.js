import { fetchCsrfToken } from './auth.js';

export class OrderApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'OrderApiError';
    this.status = status;
  }
}

async function responseData(response) {
  try { return await response.json(); } catch { return {}; }
}

function errorMessage(data) {
  if (typeof data.detail === 'string') return data.detail;
  return Object.entries(data).map(([field, messages]) => `${field}: ${Array.isArray(messages) ? messages.join(' ') : String(messages)}`).join(' ')
    || 'No fue posible completar la operación del pedido.';
}

async function request(url, options = {}, fetchImpl = fetch) {
  let response;
  try {
    response = await fetchImpl(url, { credentials: 'include', ...options });
  } catch {
    throw new OrderApiError('No hay conexión con el servicio de pedidos. El pedido no se pudo confirmar; intenta nuevamente.');
  }
  const data = await responseData(response);
  if (!response.ok) throw new OrderApiError(errorMessage(data), response.status);
  return data;
}

export function mapApiOrder(order) {
  return {
    id: order.id,
    clientKey: order.client_key,
    backendId: order.id,
    menuId: `db-menu-${order.menu_id}`,
    menuVersion: Number(order.menu_version),
    menuDateId: `ata-menu:${order.menu_date}`,
    menuDate: order.menu_date,
    menuSnapshot: { id: `db-menu-${order.menu_id}`, version: Number(order.menu_version), date: order.menu_date, menuDateId: `ata-menu:${order.menu_date}` },
    date: order.menu_date,
    createdAt: order.created_at,
    updatedAt: order.updated_at,
    deliveredAt: order.delivered_at,
    cancelledAt: order.cancelled_at,
    customerName: order.customer_name,
    customerReference: order.customer_reference || '',
    origin: order.origin || 'public',
    phone: order.phone,
    address: order.delivery_address,
    notes: order.notes || '',
    status: order.status,
    total: Number(order.total),
    isDemo: false,
    items: (order.items || []).map((item) => ({
      id: item.id,
      dishId: `db-dish-${item.dish_id}`,
      name: item.name,
      description: item.description || '',
      image: item.image || '',
      qty: Number(item.qty),
      quantity: Number(item.quantity),
      price: Number(item.price),
      unitPrice: Number(item.unit_price),
      subtotal: Number(item.subtotal),
      notes: item.notes || '',
    })),
    availableMenuItems: (order.menu_items || []).map((item) => ({
      id: `db-dish-${item.dish_id}`,
      dishId: `db-dish-${item.dish_id}`,
      backendId: Number(item.dish_id),
      name: item.name,
      description: item.description || '',
      price: Number(item.price),
      image: item.image || '',
      objectPosition: item.image_position || 'center',
      active: Boolean(item.is_active),
      menuAvailable: Boolean(item.menu_available),
      isSpecial: Boolean(item.is_special),
    })),
    history: (order.history || []).map((event) => ({
      type: event.event_type,
      from: event.status_from,
      to: event.status_to,
      user: event.user,
      reason: event.details?.reason || '',
      details: event.details || {},
      at: event.at,
    })),
  };
}

export function buildWhatsAppOrderUrl(order, businessName, whatsappNumber, formatDate, formatCurrency) {
  const lines = [
    `Hola *${businessName}*! Quiero realizar el siguiente pedido:`,
    `Pedido: *${order.id}*`,
    `Fecha: ${formatDate(order.date)}`,
    '', '*Platos:*',
    ...order.items.map((item) => `- ${item.qty}x ${item.name} (${formatCurrency(item.subtotal)})${item.notes ? ` [Obs: ${item.notes}]` : ''}`),
    '', `*Total: ${formatCurrency(order.total)}*`, '', '*Datos de entrega:*',
    `Nombre: ${order.customerName}`, `Teléfono: ${order.phone}`,
    `Dirección: ${order.address}`, order.notes ? `Observaciones: ${order.notes}` : '',
  ].filter(Boolean);
  return `https://wa.me/${String(whatsappNumber).replace(/\D/g, '')}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export async function fetchAdminOrders(statusFilter = 'Todos', fetchImpl = fetch) {
  const query = statusFilter && statusFilter !== 'Todos' ? `?status=${encodeURIComponent(statusFilter)}` : '';
  const data = await request(`/api/orders/${query}`, { method: 'GET' }, fetchImpl);
  return data.map(mapApiOrder);
}

export async function createPublicOrder(input, fetchImpl = fetch) {
  const csrfToken = await fetchCsrfToken(fetchImpl);
  const menuId = Number(String(input.menuId).replace(/^db-menu-/, ''));
  if (!Number.isInteger(menuId) || menuId < 1) throw new OrderApiError('No se identificó el menú publicado. Actualiza la página.');
  const payload = {
    client_key: input.clientKey,
    menu_id: menuId,
    menu_version: Number(input.menuVersion),
    customer_name: input.customerName,
    phone: input.phone,
    delivery_address: input.address,
    notes: input.notes || '',
    items: input.items.map((item) => ({
      dish_id: Number(String(item.dishId).replace(/^db-dish-/, '')),
      quantity: Number(item.qty),
      notes: item.notes || '',
    })),
  };
  const order = await request('/api/orders/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
    body: JSON.stringify(payload),
  }, fetchImpl);
  // The public receipt excludes personal and administrative data. Delivery details
  // for WhatsApp come from the form that was just submitted.
  return mapApiOrder({
    ...order,
    client_key: input.clientKey, menu_id: menuId, menu_version: input.menuVersion,
    customer_name: input.customerName, phone: input.phone, delivery_address: input.address,
    notes: input.notes || '',
    items: (order.items || []).map((item) => ({
      ...item, qty: item.quantity ?? item.qty, price: item.unit_price ?? item.price,
      notes: input.items.find((row) => Number(String(row.dishId).replace(/^db-dish-/, '')) === Number(item.dish_id))?.notes || '',
    })),
  });
}

async function postAdminAction(url, payload, fetchImpl = fetch) {
  const csrfToken = await fetchCsrfToken(fetchImpl);
  const data = await request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
    body: JSON.stringify(payload),
  }, fetchImpl);
  return mapApiOrder(data);
}

export async function transitionAdminOrder(orderId, nextStatus, reason = '', fetchImpl = fetch) {
  return postAdminAction(`/api/orders/${encodeURIComponent(orderId)}/transition/`, { status: nextStatus, reason }, fetchImpl);
}

export async function cancelDeliveredAdminOrder(orderId, reason, fetchImpl = fetch) {
  return postAdminAction(`/api/orders/${encodeURIComponent(orderId)}/cancel-delivery/`, { reason }, fetchImpl);
}

export async function updateAdminOrder(orderId, changes, fetchImpl = fetch) {
  const csrfToken = await fetchCsrfToken(fetchImpl);
  const payload = {
    customer_name: changes.customerName,
    phone: changes.phone,
    delivery_address: changes.address,
    notes: changes.notes,
    reason: changes.reason || 'Corrección solicitada por administración.',
    items: changes.items.map((item) => ({
      dish_id: Number(String(item.dishId).replace(/^db-dish-/, '')),
      quantity: Number(item.qty),
      notes: item.notes || '',
    })),
  };
  const data = await request(`/api/orders/${encodeURIComponent(orderId)}/`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
    body: JSON.stringify(payload),
  }, fetchImpl);
  return mapApiOrder(data);
}
