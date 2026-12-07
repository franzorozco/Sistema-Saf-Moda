import { apiClient } from '../../api/apiClient';
import { ENDPOINTS } from '../../api/endpoints';

function buildQuery(params = {}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, val]) => {
    if (val !== undefined && val !== null && val !== '') {
      query.append(key, String(val));
    }
  });
  const qs = query.toString();
  return qs ? `?${qs}` : '';
}

export const salesService = {
  getMeta: () => apiClient.get(ENDPOINTS.ADMIN.SALES_META),
  getWarehouseCatalog: (warehouseId) =>
    apiClient.get(`${ENDPOINTS.ADMIN.SALES_CATALOG}${buildQuery({ warehouse_id: warehouseId })}`),

  // Ventas
  getAll: (params = {}) => apiClient.get(`${ENDPOINTS.ADMIN.SALES}${buildQuery(params)}`),
  getById: (id) => apiClient.get(`${ENDPOINTS.ADMIN.SALES}/${id}`),
  create: (payload) => apiClient.post(ENDPOINTS.ADMIN.SALES, payload),
  updateNotes: (id, notes) => apiClient.put(`${ENDPOINTS.ADMIN.SALES}/${id}/notes`, { notes }),
  voidSale: (id, reason) => apiClient.post(`${ENDPOINTS.ADMIN.SALES}/${id}/void`, { reason }),

  // Devoluciones
  getReturns: (params = {}) => apiClient.get(`${ENDPOINTS.ADMIN.SALE_RETURNS}${buildQuery(params)}`),
  createReturn: (saleId, payload) =>
    apiClient.post(`${ENDPOINTS.ADMIN.SALES}/${saleId}/returns`, payload),

  // Facturas y Comprobantes
  getInvoices: (params = {}) => apiClient.get(`${ENDPOINTS.ADMIN.INVOICES}${buildQuery(params)}`),
  emitInvoice: (saleId, payload) =>
    apiClient.post(`${ENDPOINTS.ADMIN.SALES}/${saleId}/invoices`, payload),
  voidInvoice: (invoiceId) =>
    apiClient.post(`${ENDPOINTS.ADMIN.INVOICES}/${invoiceId}/void`, {}),

  // Métodos de pago
  getPaymentMethods: () => apiClient.get(ENDPOINTS.ADMIN.PAYMENT_METHODS),
  createPaymentMethod: (payload) => apiClient.post(ENDPOINTS.ADMIN.PAYMENT_METHODS, payload),
  updatePaymentMethod: (id, payload) =>
    apiClient.put(`${ENDPOINTS.ADMIN.PAYMENT_METHODS}/${id}`, payload),
};
