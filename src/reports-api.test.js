import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchDashboardReport, fetchSalesReport, ReportsApiError } from './reports-api.js';

const payload = {
  start: '2026-12-17', end: '2026-12-17', valid_range: true,
  source_label: 'Pedidos operativos de PostgreSQL', delivered_count: 1, revenue: 36000,
  average_ticket: 36000, portions_sold: 3, products: [{ id: 4, name: 'Risotto snapshot', portions: 3, revenue: 36000 }],
  best_product: { id: 4, name: 'Risotto snapshot', portions: 3, revenue: 36000 },
  daily_sales: [{ date: '2026-12-17', label: '12/17', orders: 1, revenue: 36000 }],
  chart_sales: [{ date: '2026-12-17', label: '12/17', orders: 1, revenue: 36000 }],
  period_orders: [{ id: 'ORD-1', date: '2026-12-17', status: 'Entregado', total: 36000, items: [] }],
  delivered_orders: [{ id: 'ORD-1', date: '2026-12-17', status: 'Entregado', total: 36000, items: [] }],
  inventory: { prepared: 10, available: 6, reserved: 1, sold: 2, waste: 1 },
};

test('fetchSalesReport usa las fechas seleccionadas y mapea indicadores PostgreSQL', async () => {
    const fetchImpl = async () => ({ ok: true, json: async () => payload });
    const report = await fetchSalesReport('2026-12-17', '2026-12-17', fetchImpl);
    assert.equal(report.source, 'postgresql');
    assert.equal(report.deliveredCount, 1);
    assert.equal(report.revenue, 36000);
    assert.equal(report.portionsSold, 3);
    assert.equal(report.averageTicket, 36000);
    assert.equal(report.inventory.waste, 1);
});

test('fetchSalesReport comunica errores de permisos y conexión', async () => {
    await assert.rejects(
      fetchSalesReport('2026-12-17', '2026-12-17', async () => ({ ok: false, status: 403, json: async () => ({ detail: 'No autorizado.' }) })),
      (error) => error instanceof ReportsApiError && error.status === 403 && error.message === 'No autorizado.'
    );
    await assert.rejects(fetchSalesReport('2026-12-17', '2026-12-17', async () => { throw new Error('offline'); }), ReportsApiError);
});

test('el resumen solicita indicadores operativos de la jornada sin recurrir a datos locales', async () => {
    let url;
    const dashboard = { received_count: 2, status_counts: {}, recent_orders: [], manual_reservations: { count: 0, portions: 0 }, chart_sales: [] };
    const report = await fetchDashboardReport('2026-12-17', async (path, options) => {
      url = path;
      assert.equal(options.credentials, 'include');
      return { ok: true, json: async () => ({ ...payload, dashboard }) };
    });
    assert.match(url, /start=2026-12-17&end=2026-12-17&dashboard=1/);
    assert.deepEqual(report.dashboard, dashboard);
});

test('el resumen comunica sesión expirada y rechaza respuestas incompletas', async () => {
    await assert.rejects(fetchDashboardReport('2026-12-17', async () => ({
      ok: false, status: 403, json: async () => ({ detail: 'Sesión expirada.' }),
    })), error => error instanceof ReportsApiError && error.status === 403);
    await assert.rejects(fetchDashboardReport('2026-12-17', async () => ({
      ok: true, json: async () => payload,
    })), /resumen operativo/);
});
