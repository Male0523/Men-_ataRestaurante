import { fetchCsrfToken } from './auth.js';
import { mapApiOrder } from './orders-api.js';

export class InventoryApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'InventoryApiError';
    this.status = status;
  }
}

async function responseData(response) {
  try { return await response.json(); } catch { return {}; }
}

function messageFrom(data) {
  if (typeof data.detail === 'string') return data.detail;
  return Object.entries(data).map(([field, messages]) => `${field}: ${Array.isArray(messages) ? messages.join(' ') : String(messages)}`).join(' ')
    || 'No fue posible completar la operación de inventario.';
}

async function request(url, options = {}, fetchImpl = fetch) {
  let response;
  let data;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    response = await fetchImpl(url, { credentials: 'include', ...options, signal: controller.signal });
    data = await responseData(response);
  } catch (error) {
    if (controller.signal.aborted) {
      throw new InventoryApiError('La consulta de inventario tardó demasiado. Comprueba la conexión e inténtalo de nuevo.');
    }
    throw new InventoryApiError('No hay conexión con el inventario de Django. Verifica el servidor e intenta nuevamente.');
  } finally {
    clearTimeout(timeout);
  }
  if (!response.ok && response.status === 401) {
    throw new InventoryApiError('Tu sesión administrativa expiró. Inicia sesión nuevamente y vuelve a consultar el inventario.', 401);
  }
  if (!response.ok && response.status === 403) {
    throw new InventoryApiError('Tu cuenta no tiene permiso para consultar el inventario.', 403);
  }
  if (!response.ok) throw new InventoryApiError(messageFrom(data), response.status);
  return data;
}

export function mapInventoryDay(data) {
  return {
    date: data.date,
    menu: data.menu,
    balances: (data.balances || []).map((balance) => ({
      ...balance,
      dish: {
        id: `db-dish-${balance.dish_id}`,
        backendId: Number(balance.dish_id),
        name: balance.name,
        image: balance.image || '',
        objectPosition: balance.image_position || 'center',
        minStock: 0,
      },
    })),
    totals: data.totals || {},
    reservations: data.reservations || [],
    movements: data.movements || [],
  };
}

export async function fetchInventoryDay(date, fetchImpl = fetch) {
  const data = await request(`/api/inventory/daily/?date=${encodeURIComponent(date)}`, { method: 'GET' }, fetchImpl);
  if (!data || data.date !== date || !data.menu || !Array.isArray(data.balances)) {
    throw new InventoryApiError('El servidor devolvió una respuesta de inventario incompleta o para otra fecha. Inténtalo de nuevo.');
  }
  return mapInventoryDay(data);
}

export async function fetchPublicInventoryAvailability(date, fetchImpl = fetch) {
  const data = await request(`/api/inventory/availability/?date=${encodeURIComponent(date)}`, { method: 'GET' }, fetchImpl);
  if (!data || !Array.isArray(data.balances)) {
    throw new InventoryApiError('El servidor devolvió una respuesta de disponibilidad incompleta. Inténtalo de nuevo.');
  }
  return Object.fromEntries((data.balances || []).map((row) => [Number(row.dish_id), Math.max(0, Number(row.available) || 0)]));
}

async function write(url, payload, fetchImpl) {
  const csrfToken = await fetchCsrfToken(fetchImpl);
  return request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
    body: JSON.stringify(payload),
  }, fetchImpl);
}

export async function adjustInventory(date, dishId, field, quantity, reason, operationKey, fetchImpl = fetch) {
  return write('/api/inventory/adjust/', {
    date, dish_id: Number(dishId), field, quantity: Number(quantity), reason, operation_key: operationKey,
  }, fetchImpl);
}

export async function createManualReservation(date, dishId, input, fetchImpl = fetch) {
  return write('/api/inventory/reservations/', {
    date, dish_id: Number(dishId), client_key: input.clientKey,
    customer_reference: input.customerReference, quantity: Number(input.quantity), notes: input.notes || '',
  }, fetchImpl);
}

export async function createManualSale(date, dishId, input, fetchImpl = fetch) {
  const csrfToken = await fetchCsrfToken(fetchImpl);
  const data = await request('/api/inventory/manual-sales/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
    body: JSON.stringify({
      date, dish_id: Number(dishId), quantity: Number(input.quantity),
      customer_reference: input.customerReference || '', reason: input.reason,
      client_key: input.clientKey,
    }),
  }, fetchImpl);
  return mapApiOrder(data);
}

export async function actOnManualReservation(reservationId, action, reason, operationKey, fetchImpl = fetch) {
  if (!['cancel', 'complete'].includes(action)) throw new InventoryApiError('La acción de reserva no es válida.');
  return write(`/api/inventory/reservations/${Number(reservationId)}/${action}/`, {
    reason, operation_key: operationKey,
  }, fetchImpl);
}
