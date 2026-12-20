import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReportData, buildReportJson, exportReportExcel, exportReportPdf, getPeriodBounds, isDemoOrder } from './reporting.js';

const today = new Date(2026, 11, 17, 12);

const orders = [
  { id: 'DEMO-1', isDemo: true, date: '2026-12-17', status: 'Entregado', total: 44000, items: [{ dishId: 'a', name: 'Pollo', qty: 2, price: 22000 }] },
  { id: 'LIVE-1', isDemo: false, date: '2026-12-17', status: 'Entregado', total: 30000, items: [{ dishId: 'b', name: 'Carne', qty: 1, price: 30000 }] },
  { id: 'LIVE-2', isDemo: false, date: '2026-12-16', status: 'Pendiente de confirmación', total: 90000, items: [{ dishId: 'c', name: 'Pendiente', qty: 3, price: 30000 }] },
  { id: 'LIVE-3', isDemo: false, date: '2026-12-15', status: 'Cancelado', total: 50000, items: [{ dishId: 'd', name: 'Cancelado', qty: 2, price: 25000 }] }
];

test('los periodos día, semana y mes terminan en la fecha local actual', () => {
  assert.deepEqual(getPeriodBounds('dia', '', '', today), { start: '2026-12-17', end: '2026-12-17' });
  assert.deepEqual(getPeriodBounds('semana', '', '', today), { start: '2026-12-14', end: '2026-12-17' });
  assert.deepEqual(getPeriodBounds('mes', '', '', today), { start: '2026-12-01', end: '2026-12-17' });
});

test('solo pedidos entregados cuentan como ingresos y productos vendidos', () => {
  const report = buildReportData(orders, { start: '2026-12-14', end: '2026-12-17' });
  assert.equal(report.periodOrders.length, 3);
  assert.equal(report.deliveredCount, 1);
  assert.equal(report.revenue, 30000);
  assert.equal(report.averageTicket, 30000);
  assert.equal(report.portionsSold, 1);
  assert.deepEqual(report.products.map(({ name }) => name), ['Carne']);
});

test('los pedidos de demostración permanecen separados de los registrados', () => {
  const demo = buildReportData(orders, { start: '2026-12-17', end: '2026-12-17', source: 'demo' });
  const live = buildReportData(orders, { start: '2026-12-17', end: '2026-12-17', source: 'registrados' });
  assert.equal(demo.revenue, 44000);
  assert.equal(demo.periodOrders.length, 1);
  assert.equal(live.revenue, 30000);
  assert.equal(live.periodOrders.length, 1);
  assert.equal(isDemoOrder(orders[0]), true);
  assert.equal(isDemoOrder(orders[1]), false);
});

test('las identidades de ejemplo se reconocen sin clasificar coincidencias parciales', () => {
  const example = { id: 'ORD-1041', customerName: 'Cliente de ejemplo Uno', phone: '12025550100' };
  assert.equal(isDemoOrder(example), true);
  assert.equal(isDemoOrder({ ...example, phone: '12025550101' }), false);
  assert.equal(isDemoOrder({ ...example, id: 'ORD-9999' }), false);
});

test('un periodo sin ventas devuelve indicadores en cero sin costos ni utilidad inventados', () => {
  const report = buildReportData(orders, { start: '2026-12-10', end: '2026-12-12' });
  assert.equal(report.validRange, true);
  assert.equal(report.revenue, 0);
  assert.equal(report.deliveredCount, 0);
  assert.equal(report.averageTicket, 0);
  assert.equal(report.products.length, 0);
  assert.equal(report.dailySales.length, 3);
  assert.equal(report.costs, null);
  assert.equal(report.expenses, null);
  assert.equal(report.profit, null);
});

test('los rangos personalizados inválidos no incluyen registros', () => {
  const report = buildReportData(orders, { start: '2026-12-18', end: '2026-12-17' });
  assert.equal(report.validRange, false);
  assert.equal(report.periodOrders.length, 0);
});

test('la exportación Excel produce hojas, fórmulas y totales filtrados', async () => {
  const report = buildReportData(orders, { start: '2026-12-14', end: '2026-12-17' });
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  let capturedBlob;
  let capturedFileName;
  globalThis.document = {
    createElement: () => ({ click() {}, remove() {}, set href(value) { this._href = value; }, get href() { return this._href; } }),
    body: { appendChild() {} }
  };
  globalThis.window = { setTimeout() {} };
  URL.createObjectURL = (blob) => { capturedBlob = blob; return 'blob:report-test'; };
  URL.revokeObjectURL = () => {};
  const originalAppend = globalThis.document.body.appendChild;
  globalThis.document.body.appendChild = (anchor) => {
    capturedFileName = anchor.download;
    return originalAppend(anchor);
  };

  try {
    await exportReportExcel(report, { businessName: 'ATA Cocina Oculta' });
    assert.match(capturedFileName, /\.xlsx$/);
    const ExcelJS = (await import('exceljs-community')).default;
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await capturedBlob.arrayBuffer());
    assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), [
      'Resumen general', 'Pedidos', 'Productos vendidos', 'Ventas por fecha'
    ]);
    assert.equal(workbook.getWorksheet('Resumen general').getCell('B5').value.result, 1);
    assert.match(workbook.getWorksheet('Resumen general').getCell('B5').value.formula, /Pedidos!C2:C/);
    assert.equal(workbook.getWorksheet('Resumen general').getCell('B6').value.result, 30000);
    assert.equal(workbook.getWorksheet('Pedidos').getRow(2).getCell(6).value, 30000);
    assert.equal(workbook.getWorksheet('Pedidos').getRow(2).getCell(3).value, 'Entregado');
  } finally {
    globalThis.document = originalDocument;
    globalThis.window = originalWindow;
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
  }
});

test('la exportación PDF genera un documento válido para el mismo periodo', async () => {
  const report = buildReportData(orders, { start: '2026-12-14', end: '2026-12-17' });
  const doc = exportReportPdf(report, { businessName: 'ATA Cocina Oculta' });
  assert.equal(doc.getNumberOfPages() > 0, true);
  assert.equal(new TextDecoder().decode(new Uint8Array(doc.output('arraybuffer')).slice(0, 4)), '%PDF');
});

test('JSON conserva el periodo y los totales del reporte sin inventar costos', () => {
  const report = buildReportData(orders, { start: '2026-12-14', end: '2026-12-17' });
  const json = JSON.parse(JSON.stringify(buildReportJson(report, { businessName: 'ATA Cocina Oculta' }, '2026-12-18T00:00:00Z')));
  assert.deepEqual(json.period, { start: report.start, end: report.end });
  assert.equal(json.revenueCOP, report.revenue);
  assert.equal(json.deliveredCount, report.deliveredCount);
  assert.deepEqual(json.products, report.products);
  assert.equal(json.costsCOP, report.costs);
  assert.equal(json.profitCOP, report.profit);
});
