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

export const saleService = {
  getMeta: () => apiClient.get(ENDPOINTS.ADMIN.SALES_META),
  getAll: (params = {}) => apiClient.get(`${ENDPOINTS.ADMIN.SALES}${buildQuery(params)}`),
  getDetail: (id) => apiClient.get(`${ENDPOINTS.ADMIN.SALES}/${id}`),
  cancel: (id, payload = {}) =>
    apiClient.post(`${ENDPOINTS.ADMIN.SALES}/${id}/cancel`, payload),
  createReturn: (id, payload) =>
    apiClient.post(`${ENDPOINTS.ADMIN.SALES}/${id}/returns`, payload),
  getReturns: (params = {}) =>
    apiClient.get(`${ENDPOINTS.ADMIN.SALE_RETURNS}${buildQuery(params)}`),
  getInvoices: (params = {}) =>
    apiClient.get(`${ENDPOINTS.ADMIN.INVOICES}${buildQuery(params)}`),
  issueInvoice: (saleId, payload) =>
    apiClient.post(`${ENDPOINTS.ADMIN.SALES}/${saleId}/invoice`, payload),
  voidInvoice: (invoiceId) =>
    apiClient.post(`${ENDPOINTS.ADMIN.INVOICES}/${invoiceId}/void`, {}),
};
