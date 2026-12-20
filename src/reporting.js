import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';

const money = (value) => '$' + Number(value || 0).toLocaleString('es-CO');
const localISO = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};
const parseLocalISO = (value) => {
  const [year, month, day] = String(value || '').split('-').map(Number);
  if (!year || !month || !day) return null;
  const date = new Date(year, month - 1, day);
  return Number.isNaN(date.getTime()) ? null : date;
};
const safeAmount = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
const hasAmount = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));

const DEMO_ORDER_IDENTITIES = [
  ['ORD-1041', 'Cliente de ejemplo Uno', '12025550100'],
  ['ORD-1042', 'Cliente de ejemplo Dos', '12025550101'],
  ['ORD-1043', 'Cliente de ejemplo Tres', '12025550102'],
  ['ORD-1044', 'Cliente de ejemplo Cuatro', '12025550103']
];

// Recognize previously stored demo orders without retaining their contact details.
const LEGACY_DEMO_FINGERPRINTS = new Set([
  '0f661915a895dad1', '2817340ce16541ae', '8bdbceffd3f70c91', 'ca470655331f97a1'
]);

function demoFingerprint(id, name, phone) {
  let hash = 14695981039346656037n;
  for (const character of JSON.stringify([id, name, phone])) {
    hash ^= BigInt(character.codePointAt(0));
    hash = BigInt.asUintN(64, hash * 1099511628211n);
  }
  return hash.toString(16).padStart(16, '0');
}

export function isDemoOrder(order) {
  if (order?.isDemo === true) return true;
  if (!order?.id || !order.customerName || !order.phone) return false;
  if (DEMO_ORDER_IDENTITIES.some(([id, name, phone]) =>
    order?.id === id && order?.customerName === name && order?.phone === phone
  )) return true;
  return LEGACY_DEMO_FINGERPRINTS.has(demoFingerprint(order.id, order.customerName, order.phone));
}

export function getPeriodBounds(period, customStart, customEnd, now = new Date()) {
  const reference = new Date(now);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(reference);
  const bogotaToday = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const todayDate = new Date(Number(bogotaToday.year), Number(bogotaToday.month) - 1, Number(bogotaToday.day));
  const today = localISO(todayDate);
  if (period === 'dia') return { start: today, end: today };
  if (period === 'semana') {
    const monday = new Date(todayDate);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    return { start: localISO(monday), end: today };
  }
  if (period === 'mes') return { start: localISO(new Date(todayDate.getFullYear(), todayDate.getMonth(), 1)), end: today };
  return { start: customStart, end: customEnd };
}

export function formatPeriodLabel({ start, end }) {
  if (!start || !end) return 'Selecciona un rango de fechas';
  const format = (iso) => {
    const date = parseLocalISO(iso);
    return date ? date.toLocaleDateString('es-CO', { day: '2-digit', month: 'long', year: 'numeric' }) : iso;
  };
  return start === end ? format(start) : `${format(start)} – ${format(end)}`;
}

function dateRangeDays(start, end) {
  const startDate = parseLocalISO(start);
  const endDate = parseLocalISO(end);
  if (!startDate || !endDate || start > end) return [];
  const days = [];
  const cursor = new Date(startDate);
  while (cursor <= endDate && days.length < 3700) {
    days.push(localISO(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
}

function orderDate(order) {
  const value = order?.date || order?.createdAt?.slice(0, 10) || '';
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
}

function productRows(deliveredOrders) {
  const products = new Map();
  deliveredOrders.forEach((order) => {
    (order.items || []).forEach((item) => {
      const key = item.dishId || item.name || 'producto-sin-id';
      const row = products.get(key) || { id: key, name: item.name || 'Producto sin nombre', portions: 0, revenue: 0 };
      const qty = Math.max(0, safeAmount(item.qty));
      row.portions += qty;
      row.revenue += Math.max(0, safeAmount(item.price)) * qty;
      products.set(key, row);
    });
  });
  return [...products.values()].sort((a, b) => b.portions - a.portions || b.revenue - a.revenue);
}

function chartRows(dailyRows) {
  if (dailyRows.length <= 31) {
    return dailyRows.map((row) => ({ ...row, label: row.date.slice(5).replace('-', '/') }));
  }
  const months = new Map();
  dailyRows.forEach((row) => {
    const key = row.date.slice(0, 7);
    const bucket = months.get(key) || { date: `${key}-01`, orders: 0, revenue: 0 };
    bucket.orders += row.orders;
    bucket.revenue += row.revenue;
    months.set(key, bucket);
  });
  return [...months.values()].map((row) => ({ ...row, label: row.date.slice(0, 7) }));
}

export function buildReportData(orders, { start, end, source = 'registrados' }) {
  const validRange = Boolean(parseLocalISO(start) && parseLocalISO(end) && start <= end);
  const selectedOrders = validRange
    ? orders.filter((order) => {
      const demo = isDemoOrder(order);
      return (source === 'demo' ? demo : !demo) && orderDate(order) >= start && orderDate(order) <= end;
    })
    : [];
  const deliveredOrders = selectedOrders.filter((order) => order.status === 'Entregado');
  const revenue = deliveredOrders.reduce((sum, order) => sum + Math.max(0, safeAmount(order.total)), 0);
  const portionsSold = deliveredOrders.reduce((sum, order) =>
    sum + (order.items || []).reduce((itemSum, item) => itemSum + Math.max(0, safeAmount(item.qty)), 0), 0);
  const products = productRows(deliveredOrders);
  const dates = dateRangeDays(start, end);
  const dailyMap = new Map(dates.map((date) => [date, { date, orders: 0, revenue: 0 }]));
  deliveredOrders.forEach((order) => {
    const date = orderDate(order);
    const row = dailyMap.get(date);
    if (row) {
      row.orders += 1;
      row.revenue += Math.max(0, safeAmount(order.total));
    }
  });
  const dailySales = [...dailyMap.values()];
  const costsAvailable = deliveredOrders.length > 0 && deliveredOrders.every((order) => hasAmount(order.costTotal));
  const expensesAvailable = deliveredOrders.length > 0 && deliveredOrders.every((order) => hasAmount(order.expensesTotal));
  const costs = costsAvailable ? deliveredOrders.reduce((sum, order) => sum + Math.max(0, safeAmount(order.costTotal)), 0) : null;
  const expenses = expensesAvailable ? deliveredOrders.reduce((sum, order) => sum + Math.max(0, safeAmount(order.expensesTotal)), 0) : null;
  const financeComplete = costsAvailable && expensesAvailable;
  const hasAnyCostData = deliveredOrders.some((order) => hasAmount(order.costTotal) || hasAmount(order.expensesTotal));

  return {
    source,
    sourceLabel: source === 'demo' ? 'Muestras de demostración' : 'Pedidos registrados en este navegador',
    start,
    end,
    validRange,
    periodOrders: selectedOrders,
    deliveredOrders,
    revenue,
    deliveredCount: deliveredOrders.length,
    averageTicket: deliveredOrders.length ? Math.round(revenue / deliveredOrders.length) : 0,
    portionsSold,
    products,
    bestProduct: products[0] || null,
    dailySales,
    chartSales: chartRows(dailySales),
    costs,
    expenses,
    financeComplete,
    hasAnyCostData,
    profit: financeComplete ? revenue - costs - expenses : null
  };
}

function safeFilePart(value) {
  return String(value || 'reporte').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9-]+/g, '-').replace(/^-|-$/g, '');
}

function drawSalesChart(doc, rows, startY) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const left = 14;
  const width = pageWidth - 28;
  const chartTop = startY + 8;
  const chartHeight = 42;
  const baseY = chartTop + chartHeight;
  doc.setFontSize(10);
  doc.setTextColor(61, 8, 8);
  doc.text('Ingresos por fecha', left, startY);
  doc.setDrawColor(215, 205, 190);
  doc.line(left, baseY, left + width, baseY);
  const maximum = Math.max(1, ...rows.map((row) => row.revenue));
  const slot = width / Math.max(rows.length, 1);
  const barWidth = Math.max(1, Math.min(7, slot * 0.58));
  rows.forEach((row, index) => {
    const height = row.revenue ? (row.revenue / maximum) * (chartHeight - 5) : 0;
    const x = left + slot * index + (slot - barWidth) / 2;
    if (height > 0) {
      doc.setFillColor(78, 13, 13);
      doc.rect(x, baseY - height, barWidth, height, 'F');
    }
    if (rows.length <= 15 || index % Math.ceil(rows.length / 15) === 0) {
      doc.setFontSize(6.5);
      doc.setTextColor(90, 75, 65);
      doc.text(row.label || row.date.slice(5), x - 1, baseY + 5, { angle: 0 });
    }
  });
  return baseY + 13;
}

export function buildReportJson(report, settings = {}, generatedAt = new Date().toISOString()) {
  return {
    generatedAt, businessName: settings.businessName,
    period: { start: report.start, end: report.end }, dataSource: report.sourceLabel,
    deliveredCount: report.deliveredCount, revenueCOP: report.revenue,
    averageTicketCOP: report.averageTicket, portionsSold: report.portionsSold,
    products: report.products, salesByDate: report.dailySales,
    costsCOP: report.costs, expensesCOP: report.expenses, profitCOP: report.profit,
    inventory: report.inventory,
  };
}

export function exportReportPdf(report, settings = {}) {
  if (!report.validRange) throw new Error('Selecciona un rango de fechas válido.');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const generatedAt = new Date();
  doc.setProperties({ title: `Reporte ATA - ${report.start} - ${report.end}`, subject: 'Reporte de ventas' });
  doc.setFillColor(61, 8, 8);
  doc.rect(0, 0, pageWidth, 35, 'F');
  doc.setTextColor(212, 175, 55);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(23);
  doc.text('ATA', 14, 16);
  doc.setTextColor(247, 239, 226);
  doc.setFontSize(10);
  doc.text(settings.businessName || 'ATA Cocina Oculta', 14, 24);
  doc.setTextColor(229, 199, 135);
  doc.setFontSize(8.5);
  doc.text('REPORTE DE VENTAS', pageWidth - 14, 16, { align: 'right' });
  doc.text(`Generado: ${generatedAt.toLocaleString('es-CO')}`, pageWidth - 14, 24, { align: 'right' });

  doc.setTextColor(61, 8, 8);
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text(`Periodo: ${formatPeriodLabel(report)}`, 14, 44);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 82, 68);
  doc.text(`Origen de datos: ${report.sourceLabel}`, 14, 50);

  const summaryRows = [
    ['Pedidos entregados', String(report.deliveredCount)],
    ['Ingresos realizados', money(report.revenue)],
    ['Ticket promedio', money(report.averageTicket)],
    ['Porciones vendidas', String(report.portionsSold)]
  ];
  if (report.inventory) {
    summaryRows.push(
      ['Inventario preparado (suma de jornadas)', String(report.inventory.prepared)],
      ['Inventario disponible (suma de jornadas)', String(report.inventory.available)],
      ['Inventario reservado (suma de jornadas)', String(report.inventory.reserved)],
      ['Inventario vendido (suma de jornadas)', String(report.inventory.sold)],
      ['Mermas (suma de jornadas)', String(report.inventory.waste)]
    );
  }
  if (report.financeComplete) {
    summaryRows.push(['Costos registrados', money(report.costs)], ['Gastos registrados', money(report.expenses)], ['Utilidad calculada', money(report.profit)]);
  }
  autoTable(doc, {
    startY: 56,
    head: [['Resumen', 'Resultado']],
    body: summaryRows,
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 9, cellPadding: 3, textColor: [55, 43, 35] },
    headStyles: { fillColor: [78, 13, 13], textColor: [229, 199, 135], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [253, 249, 242] },
    margin: { left: 14, right: 14 }
  });

  let y = doc.lastAutoTable.finalY + 10;
  if (report.hasAnyCostData && !report.financeComplete) {
    doc.setFontSize(8.5);
    doc.setTextColor(130, 82, 15);
    doc.text('Hay datos de costos o gastos parciales; la utilidad no se calcula hasta contar con ambos valores para todos los pedidos entregados.', 14, y, { maxWidth: pageWidth - 28 });
    y += 9;
  } else if (!report.financeComplete) {
    doc.setFontSize(8.5);
    doc.setTextColor(100, 82, 68);
    doc.text('Costos y gastos no disponibles en los registros de este prototipo; utilidad no calculada.', 14, y, { maxWidth: pageWidth - 28 });
    y += 8;
  }

  if (y > 210) { doc.addPage(); y = 18; }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(61, 8, 8);
  doc.text('Platos más vendidos', 14, y);
  autoTable(doc, {
    startY: y + 4,
    head: [['Plato', 'Porciones', 'Ingresos por producto']],
    body: report.products.slice(0, 8).map((item) => [item.name, String(item.portions), money(item.revenue)]),
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2.7, textColor: [55, 43, 35] },
    headStyles: { fillColor: [78, 13, 13], textColor: [229, 199, 135], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [253, 249, 242] },
    margin: { left: 14, right: 14 },
    didDrawPage: () => {}
  });
  y = doc.lastAutoTable.finalY + 11;
  if (y > 220) { doc.addPage(); y = 20; }
  if (report.deliveredCount > 0) drawSalesChart(doc, report.chartSales, y);
  else {
    doc.setFontSize(9);
    doc.setTextColor(100, 82, 68);
    doc.text('No hay pedidos entregados en el periodo seleccionado.', 14, y + 8);
  }
  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setFontSize(8);
    doc.setTextColor(120, 110, 100);
    doc.text(`ATA Cocina Oculta • ${report.sourceLabel} • ${page}/${pageCount}`, 14, 288);
  }
  const suffix = safeFilePart(`${report.start}-${report.end}`);
  if (typeof window !== 'undefined') doc.save(`reporte-ata-${suffix}.pdf`);
  return doc;
}

function styleHeader(row) {
  row.height = 24;
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFE5C787' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4E0D0D' } };
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
}

function prepareSheet(sheet, headers, widths) {
  sheet.addRow(headers);
  styleHeader(sheet.getRow(1));
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.autoFilter = { from: 'A1', to: `${String.fromCharCode(64 + headers.length)}1` };
  widths.forEach((width, index) => { sheet.getColumn(index + 1).width = width; });
}

function setFormula(cell, formula, result) {
  cell.value = { formula, result };
}

export async function exportReportExcel(report, settings = {}) {
  if (!report.validRange) throw new Error('Selecciona un rango de fechas válido.');
  const { default: ExcelJS } = await import('exceljs-community');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = settings.businessName || 'ATA Cocina Oculta';
  workbook.created = new Date();
  workbook.subject = `Reporte de ventas: ${formatPeriodLabel(report)}`;

  const summary = workbook.addWorksheet('Resumen general');
  summary.mergeCells('A1:B1');
  summary.getCell('A1').value = settings.businessName || 'ATA Cocina Oculta';
  summary.getCell('A1').font = { size: 16, bold: true, color: { argb: 'FF3D0808' } };
  summary.mergeCells('A2:B2');
  summary.getCell('A2').value = `Periodo: ${formatPeriodLabel(report)} | Datos: ${report.sourceLabel}`;
  summary.getCell('A2').font = { italic: true, color: { argb: 'FF665448' } };
  summary.addRow([]);
  summary.addRow(['Indicador', 'Resultado']);
  styleHeader(summary.getRow(4));
  summary.addRows([
    ['Pedidos entregados', null],
    ['Ingresos realizados (COP)', null],
    ['Ticket promedio (COP)', null],
    ['Porciones vendidas', report.portionsSold]
  ]);

  const ordersSheet = workbook.addWorksheet('Pedidos');
  prepareSheet(ordersSheet, ['Pedido', 'Fecha de entrega', 'Estado', 'Origen', 'Productos vendidos', 'Total (COP)'], [20, 18, 24, 14, 60, 20]);
  report.periodOrders.forEach((order) => {
    const row = ordersSheet.addRow([
      order.id,
      parseLocalISO(orderDate(order)),
      order.status || '',
      order.origin || 'public',
      (order.items || []).map((item) => `${item.qty} × ${item.name}`).join(' | '),
      Math.max(0, safeAmount(order.total))
    ]);
    row.getCell(2).numFmt = 'dd/mm/yyyy';
    row.getCell(6).numFmt = '"$"#,##0';
  });

  const ordersEnd = Math.max(ordersSheet.rowCount, 2);
  setFormula(summary.getCell('B5'), `COUNTIF(Pedidos!C2:C${ordersEnd},"Entregado")`, report.deliveredCount);
  setFormula(summary.getCell('B6'), `SUMIFS(Pedidos!F2:F${ordersEnd},Pedidos!C2:C${ordersEnd},"Entregado")`, report.revenue);
  setFormula(summary.getCell('B7'), '=IF(B5=0,0,B6/B5)', report.averageTicket);
  summary.getCell('B6').numFmt = '"$"#,##0';
  summary.getCell('B7').numFmt = '"$"#,##0';

  const productsSheet = workbook.addWorksheet('Productos vendidos');
  prepareSheet(productsSheet, ['Plato', 'Porciones', 'Precio medio por porción (COP)', 'Ingresos por producto (COP)'], [42, 16, 30, 30]);
  report.products.forEach((product, index) => {
    const rowNumber = index + 2;
    const averageUnitPrice = product.portions ? Math.round(product.revenue / product.portions) : 0;
    const row = productsSheet.addRow([product.name, product.portions, averageUnitPrice, null]);
    setFormula(row.getCell(4), `B${rowNumber}*C${rowNumber}`, product.revenue);
    row.getCell(3).numFmt = '"$"#,##0';
    row.getCell(4).numFmt = '"$"#,##0';
  });

  const dailySheet = workbook.addWorksheet('Ventas por fecha');
  prepareSheet(dailySheet, ['Fecha', 'Pedidos entregados', 'Ingresos realizados (COP)'], [18, 23, 28]);
  report.dailySales.forEach((day, index) => {
    const rowNumber = index + 2;
    const row = dailySheet.addRow([parseLocalISO(day.date), null, null]);
    row.getCell(1).numFmt = 'dd/mm/yyyy';
    setFormula(row.getCell(2), `COUNTIFS(Pedidos!B2:B${ordersEnd},A${rowNumber},Pedidos!C2:C${ordersEnd},"Entregado")`, day.orders);
    setFormula(row.getCell(3), `SUMIFS(Pedidos!F2:F${ordersEnd},Pedidos!B2:B${ordersEnd},A${rowNumber},Pedidos!C2:C${ordersEnd},"Entregado")`, day.revenue);
    row.getCell(3).numFmt = '"$"#,##0';
  });

  if (report.hasAnyCostData) {
    const costsSheet = workbook.addWorksheet('Gastos y costos');
    prepareSheet(costsSheet, ['Pedido', 'Fecha', 'Costos (COP)', 'Gastos (COP)', 'Estado'], [18, 16, 22, 22, 25]);
    report.deliveredOrders.forEach((order) => {
      const row = costsSheet.addRow([order.id, parseLocalISO(orderDate(order)), hasAmount(order.costTotal) ? Number(order.costTotal) : null, hasAmount(order.expensesTotal) ? Number(order.expensesTotal) : null, 'Entregado']);
      row.getCell(2).numFmt = 'dd/mm/yyyy';
      row.getCell(3).numFmt = '"$"#,##0';
      row.getCell(4).numFmt = '"$"#,##0';
    });
    if (report.financeComplete) {
      summary.addRow(['Costos registrados (COP)', null]);
      summary.addRow(['Gastos registrados (COP)', null]);
      summary.addRow(['Utilidad calculada (COP)', null]);
      const rows = costsSheet.rowCount;
      const costsStart = rows > 1 ? 2 : 1;
      setFormula(summary.getCell('B9'), `SUM('Gastos y costos'!C${costsStart}:C${rows})`, report.costs);
      setFormula(summary.getCell('B10'), `SUM('Gastos y costos'!D${costsStart}:D${rows})`, report.expenses);
      setFormula(summary.getCell('B11'), '=B6-B9-B10', report.profit);
      ['B9', 'B10', 'B11'].forEach((address) => { summary.getCell(address).numFmt = '"$"#,##0'; });
    } else {
      summary.addRow(['Utilidad', 'No calculada: faltan costos y/o gastos para todos los pedidos entregados']);
    }
  } else {
    summary.addRow(['Costos y gastos', 'No disponibles; no se inventan valores']);
    summary.addRow(['Utilidad', 'No calculada']);
  }

  if (report.inventory) {
    const inventorySheet = workbook.addWorksheet('Resumen de inventario');
    prepareSheet(inventorySheet, ['Indicador', 'Porciones', 'Jornadas con datos', 'Período'], [38, 18, 23, 32]);
    [
      ['Preparadas', report.inventory.prepared], ['Disponibles', report.inventory.available],
      ['Reservadas', report.inventory.reserved], ['Vendidas', report.inventory.sold], ['Merma', report.inventory.waste],
    ].forEach(([label, amount]) => inventorySheet.addRow([label, amount, report.inventory.days_with_data || 0, formatPeriodLabel(report)]));
  }

  summary.getColumn(1).width = 37;
  summary.getColumn(2).width = 72;
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `reporte-ata-${safeFilePart(`${report.start}-${report.end}`)}.xlsx`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
