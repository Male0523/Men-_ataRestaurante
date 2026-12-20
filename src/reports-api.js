export class ReportsApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'ReportsApiError';
    this.status = status;
  }
}

async function responseData(response) {
  try { return await response.json(); } catch { return {}; }
}

function messageFrom(data) {
  if (typeof data.detail === 'string') return data.detail;
  return Object.entries(data).map(([field, messages]) => `${field}: ${Array.isArray(messages) ? messages.join(' ') : String(messages)}`).join(' ')
    || 'No fue posible cargar los reportes.';
}

export async function fetchSalesReport(start, end, fetchImpl = fetch, dashboard = false) {
  let response;
  let data;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    response = await fetchImpl(`/api/reports/sales/?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}${dashboard ? '&dashboard=1' : ''}`, {
      method: 'GET', credentials: 'include', headers: { Accept: 'application/json' }, signal: controller.signal,
    });
    data = await responseData(response);
  } catch {
    if (controller.signal.aborted) throw new ReportsApiError('La consulta tardó demasiado. Intenta nuevamente.');
    throw new ReportsApiError('No hay conexión con los reportes de Django. Verifica el servidor e intenta nuevamente.');
  } finally {
    clearTimeout(timeout);
  }
  if (!response.ok) throw new ReportsApiError(messageFrom(data), response.status);
  return {
    source: 'postgresql', sourceLabel: data.source_label,
    start: data.start, end: data.end, validRange: Boolean(data.valid_range),
    deliveredCount: Number(data.delivered_count) || 0,
    revenue: Number(data.revenue) || 0,
    averageTicket: Number(data.average_ticket) || 0,
    portionsSold: Number(data.portions_sold) || 0,
    products: data.products || [], bestProduct: data.best_product || null,
    dailySales: data.daily_sales || [], chartSales: data.chart_sales || [],
    periodOrders: data.period_orders || [], deliveredOrders: data.delivered_orders || [],
    costs: data.costs ?? null, expenses: data.expenses ?? null, profit: data.profit ?? null,
    financeComplete: Boolean(data.finance_complete), hasAnyCostData: Boolean(data.has_any_cost_data),
    inventory: data.inventory || null, dashboard: data.dashboard || null,
  };
}

export async function fetchDashboardReport(date, fetchImpl = fetch) {
  const report = await fetchSalesReport(date, date, fetchImpl, true);
  if (!report.dashboard) throw new ReportsApiError('El servidor no devolvió el resumen operativo. Intenta nuevamente.');
  return report;
}
