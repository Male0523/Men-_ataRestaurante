import { fetchCsrfToken } from './auth.js';

export class MenuApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'MenuApiError';
    this.status = status;
  }
}

async function responseData(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

function apiErrorMessage(data) {
  if (typeof data.detail === 'string') return data.detail;
  return Object.entries(data)
    .map(([field, messages]) => `${field}: ${Array.isArray(messages) ? messages.join(' ') : String(messages)}`)
    .join(' ') || 'No fue posible completar la operación del menú.';
}

async function request(url, options = {}, fetchImpl = fetch) {
  let response;
  try {
    response = await fetchImpl(url, { credentials: 'include', ...options });
  } catch {
    throw new MenuApiError('No hay conexión con los menús de Django. Verifica que el servidor esté disponible.');
  }
  const data = await responseData(response);
  if (!response.ok) throw new MenuApiError(apiErrorMessage(data), response.status);
  return data;
}

export function mapApiMenu(menu) {
  if (!menu) return null;
  const items = (menu.items || []).map((item) => ({
    dishId: `db-dish-${item.dish_id}`,
    backendDishId: Number(item.dish_id),
    name: item.name,
    description: item.description || '',
    price: Number(item.price),
    isSpecial: Boolean(item.is_special),
    active: Boolean(item.is_active),
    menuAvailable: Boolean(item.menu_available),
    image: item.image || '',
    objectPosition: item.image_position || 'center',
  }));
  return {
    id: `db-menu-${menu.id}`,
    backendId: Number(menu.id),
    menuDateId: menu.menu_date_id,
    dateKey: menu.menu_date_id,
    seriesId: menu.menu_date_id,
    date: menu.date,
    version: Number(menu.version),
    title: menu.title,
    notes: menu.notes || '',
    status: menu.status,
    authorized: Boolean(menu.authorized),
    authorizedAt: menu.authorized_at,
    requestedAt: menu.requested_at,
    publishedAt: menu.published_at,
    scheduledAt: menu.scheduled_at,
    replacedBy: menu.replaced_by ? `db-menu-${menu.replaced_by}` : null,
    items,
    dishIds: items.map((item) => item.dishId),
    publishedSnapshot: items,
    authorizationRequests: (menu.authorization_requests || []).map((request) => ({
      id: `db-request-${request.id}`,
      status: request.status,
      requestedAt: request.requested_at,
      decidedAt: request.decided_at,
      reason: request.reason,
    })),
    history: (menu.history || []).map((entry) => ({
      type: entry.type,
      at: entry.at,
      reason: entry.details?.reason || '',
      details: entry.details || {},
    })),
  };
}

export function toDateTimeLocal(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
}

function menuPayload(form) {
  let scheduledAt = null;
  if (form.scheduledAt) {
    // datetime-local is interpreted explicitly as Colombia time, regardless of device timezone.
    const timestamp = new Date(`${form.scheduledAt}:00-05:00`);
    if (Number.isNaN(timestamp.getTime())) throw new MenuApiError('Selecciona una fecha y hora de publicación válidas.');
    scheduledAt = timestamp.toISOString();
  }
  return {
    title: String(form.title || '').trim(),
    date: form.date,
    notes: String(form.notes || ''),
    scheduled_at: scheduledAt,
    items: (form.items || []).map((item, index) => {
      const rawDishId = item.backendDishId ?? String(item.dishId || '').replace(/^db-dish-/, '');
      const dishId = Number(rawDishId);
      if (!Number.isInteger(dishId) || dishId < 1) throw new MenuApiError(`El plato “${item.name || ''}” no está vinculado a PostgreSQL.`);
      return {
        dish_id: dishId,
        position: index,
        name: item.name,
        description: item.description || '',
        price: Number(item.price),
        image: item.image || '',
        image_position: item.objectPosition || 'center',
        is_special: Boolean(item.isSpecial),
        is_active: item.active !== false,
        menu_available: item.menuAvailable !== false,
      };
    }),
  };
}

export async function fetchMenusAdmin(fetchImpl = fetch) {
  const data = await request('/api/menus/', { method: 'GET' }, fetchImpl);
  return data.map(mapApiMenu);
}

export async function fetchActiveMenu(fetchImpl = fetch) {
  const data = await request('/api/menus/active/', { method: 'GET' }, fetchImpl);
  return mapApiMenu(data.menu);
}

export async function fetchMenuVersions(date, fetchImpl = fetch) {
  const data = await request(`/api/menus/versions/${encodeURIComponent(date)}/`, { method: 'GET' }, fetchImpl);
  return data.map(mapApiMenu);
}

export async function saveMenuDraft(form, editingId = null, fetchImpl = fetch) {
  const csrfToken = await fetchCsrfToken(fetchImpl);
  const backendId = editingId ? String(editingId).replace(/^db-menu-/, '') : null;
  const response = await request(
    backendId ? `/api/menus/${backendId}/` : '/api/menus/',
    {
      method: backendId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
      body: JSON.stringify(menuPayload(form)),
    },
    fetchImpl,
  );
  return mapApiMenu(response);
}

async function postAction(menuId, action, body = {}, fetchImpl = fetch) {
  const csrfToken = await fetchCsrfToken(fetchImpl);
  const backendId = String(menuId).replace(/^db-menu-/, '');
  const response = await request(`/api/menus/${backendId}/${action}/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
    body: JSON.stringify(body),
  }, fetchImpl);
  return mapApiMenu(response);
}

export const requestMenuApproval = (menuId, fetchImpl = fetch) => postAction(menuId, 'request-authorization', {}, fetchImpl);
export const approveMenu = (menuId, fetchImpl = fetch) => postAction(menuId, 'approve', {}, fetchImpl);
export const rejectMenu = (menuId, reason, fetchImpl = fetch) => postAction(menuId, 'reject', { reason }, fetchImpl);
export const cancelMenuSchedule = (menuId, fetchImpl = fetch) => postAction(menuId, 'cancel-schedule', {}, fetchImpl);
export const retireMenu = (menuId, fetchImpl = fetch) => postAction(menuId, 'retire', {}, fetchImpl);

export async function deleteMenu(menuId, fetchImpl = fetch) {
  const csrfToken = await fetchCsrfToken(fetchImpl);
  const backendId = String(menuId).replace(/^db-menu-/, '');
  await request(`/api/menus/${backendId}/`, {
    method: 'DELETE',
    headers: { 'X-CSRFToken': csrfToken },
  }, fetchImpl);
}
