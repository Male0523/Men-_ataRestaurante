import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchCatalogData, mergeCatalogIntoWorkflow, normalizeCatalogDish, saveCatalogDish } from './catalog-api.js';

const response = (data, ok = true, status = ok ? 200 : 400) => ({ ok, status, json: async () => data });

test('consulta categorías y platos públicos con cookies incluidas', async () => {
  const calls = [];
  const data = await fetchCatalogData(async (url, options) => {
    calls.push({ url, options });
    return response(url.includes('categories') ? [{ id: 1, name: 'Almuerzos', is_active: true }] : [{ id: 4, name: 'Lomito', is_active: true }]);
  });
  assert.deepEqual(calls.map((call) => call.url).sort(), ['/api/categories/', '/api/dishes/']);
  assert.ok(calls.every((call) => call.options.credentials === 'include'));
  assert.equal(data.categories[0].name, 'Almuerzos');
  assert.equal(data.dishes[0].name, 'Lomito');
});

test('normaliza los campos API y mantiene identificadores PostgreSQL separados de IDs legados', () => {
  const dish = normalizeCatalogDish({ id: 4, name: 'Lomito', description: 'Casa', price: '22000.00', category: 1, category_name: 'Almuerzos', image: '/media/lomito.jpg', image_position: 'top', is_active: true, is_special: false });
  assert.equal(dish.id, 'db-dish-4');
  assert.equal(dish.backendId, 4);
  assert.equal(dish.price, 22000);
  assert.equal(dish.uploadedImage, '/media/lomito.jpg');
  assert.equal(dish.objectPosition, 'top');
  assert.equal(dish.active, true);
});

test('fusiona datos del backend en memoria sin quitar registros locales ni duplicar espejos', () => {
  const workflow = { catalog: [{ id: 'legacy-1', name: 'Legado' }, { id: 'db-dish-4', backendId: 4, name: 'Anterior', prepared: 6 }] };
  const merged = mergeCatalogIntoWorkflow(workflow, [{ id: 4, name: 'Lomito', price: '20000', category: 1, is_active: true }]);
  assert.deepEqual(merged.catalog.map((dish) => dish.id), ['db-dish-4', 'legacy-1']);
  assert.equal(merged.catalog[0].prepared, 6);
  assert.equal(merged.catalog[0].name, 'Lomito');
});

test('crear plato usa CSRF, sesión y multipart al adjuntar fotografía', async () => {
  const calls = [];
  const image = new Blob(['image-bytes'], { type: 'image/png' });
  image.name = 'plato.png';
  await saveCatalogDish({ name: 'Pollo', description: 'Descripción', price: 12000, categoryId: 1, active: true, isSpecial: false, imageFile: image }, null, async (url, options) => {
    calls.push({ url, options });
    return url.endsWith('/csrf/') ? response({ csrfToken: 'csrf-token' }) : response({ id: 9, name: 'Pollo' });
  });
  assert.equal(calls[1].url, '/api/dishes/');
  assert.equal(calls[1].options.method, 'POST');
  assert.equal(calls[1].options.credentials, 'include');
  assert.equal(calls[1].options.headers['X-CSRFToken'], 'csrf-token');
  assert.ok(calls[1].options.body instanceof FormData);
  assert.equal(calls[1].options.body.get('category'), '1');
  assert.equal(calls[1].options.body.get('image_position'), 'center');
  assert.equal(calls[1].options.body.get('image').type, 'image/png');
});

test('edición envía PATCH y conserva la imagen cuando no se cambia', async () => {
  const calls = [];
  await saveCatalogDish({ name: 'Pollo', description: '', price: 13000, categoryId: 1, active: false, isSpecial: true }, 9, async (url, options) => {
    calls.push({ url, options });
    return url.endsWith('/csrf/') ? response({ csrfToken: 'csrf-token' }) : response({ id: 9, is_active: false });
  });
  assert.equal(calls[1].url, '/api/dishes/9/');
  assert.equal(calls[1].options.method, 'PATCH');
  assert.equal(JSON.parse(calls[1].options.body).is_active, 'false');
  assert.equal('image' in JSON.parse(calls[1].options.body), false);
});

test('fallo de conexión al consultar se reporta sin datos falsos', async () => {
  await assert.rejects(fetchCatalogData(async () => { throw new Error('offline'); }), /No hay conexión/);
});
