import { fetchCsrfToken } from './auth.js';

export class CatalogApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'CatalogApiError';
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

function messageFromData(data) {
  if (typeof data.detail === 'string') return data.detail;
  return Object.entries(data)
    .map(([field, messages]) => `${field}: ${Array.isArray(messages) ? messages.join(' ') : String(messages)}`)
    .join(' ') || 'No fue posible completar la operación del catálogo.';
}

async function requestJson(url, options = {}, fetchImpl = fetch) {
  let response;
  try {
    response = await fetchImpl(url, { credentials: 'include', ...options });
  } catch {
    throw new CatalogApiError('No hay conexión con el catálogo. Verifica que Django esté disponible.');
  }
  const data = await responseData(response);
  if (!response.ok) throw new CatalogApiError(messageFromData(data), response.status);
  return data;
}

export async function fetchCatalogData(fetchImpl = fetch) {
  const [categories, dishes] = await Promise.all([
    requestJson('/api/categories/', { method: 'GET' }, fetchImpl),
    requestJson('/api/dishes/', { method: 'GET' }, fetchImpl),
  ]);
  return { categories, dishes };
}

export function normalizeCatalogDish(item, existing = {}) {
  const localImage = item.image || item.image_url || null;
  const apiId = Number(item.id);
  return {
    ...existing,
    id: `db-dish-${item.id}`,
    backendId: apiId,
    name: item.name,
    description: item.description || '',
    price: Number(item.price),
    categoryId: Number(item.category),
    categoryName: item.category_name || existing.categoryName || '',
    active: Boolean(item.is_active),
    isSpecial: Boolean(item.is_special),
    image: localImage,
    uploadedImage: localImage,
    demoImage: existing.demoImage || '',
    objectPosition: item.image_position || existing.objectPosition || 'center',
    prepared: existing.prepared || 0,
    available: existing.available || 0,
    reserved: existing.reserved || 0,
    sold: existing.sold || 0,
    waste: existing.waste || 0,
    minStock: existing.minStock || 5,
  };
}

export function mergeCatalogIntoWorkflow(workflow, apiDishes) {
  const legacyCatalog = workflow.catalog.filter((dish) => !dish.backendId);
  const serverCatalog = apiDishes.map((dish) => {
    const existing = workflow.catalog.find((entry) => Number(entry.backendId) === Number(dish.id));
    return normalizeCatalogDish(dish, existing);
  });
  return { ...workflow, catalog: [...serverCatalog, ...legacyCatalog] };
}

export async function saveCatalogDish(dish, editingId = null, fetchImpl = fetch) {
  const csrfToken = await fetchCsrfToken(fetchImpl);
  const method = editingId ? 'PATCH' : 'POST';
  const url = editingId ? `/api/dishes/${editingId}/` : '/api/dishes/';
  const fields = {
    name: String(dish.name || '').trim(),
    description: String(dish.description || ''),
    price: String(dish.price),
    category: String(dish.categoryId || ''),
    is_active: String(Boolean(dish.active)),
    is_special: String(Boolean(dish.isSpecial)),
    image_position: dish.objectPosition || 'center',
  };

  let body;
  const headers = { 'X-CSRFToken': csrfToken };
  if (dish.imageFile) {
    body = new FormData();
    Object.entries(fields).forEach(([key, value]) => body.append(key, value));
    body.append('image', dish.imageFile, dish.imageFile.name || 'dish-image');
  } else {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify({ ...fields, ...(dish.clearImage ? { image: null } : {}) });
  }

  return requestJson(url, { method, headers, body }, fetchImpl);
}
