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

export const discountService = {
  getMeta: () => apiClient.get(ENDPOINTS.ADMIN.DISCOUNTS_META),
  getAll: (params = {}) => apiClient.get(`${ENDPOINTS.ADMIN.DISCOUNTS}${buildQuery(params)}`),
  getDetail: (id) => apiClient.get(`${ENDPOINTS.ADMIN.DISCOUNTS}/${id}`),
  create: (payload) => apiClient.post(ENDPOINTS.ADMIN.DISCOUNTS, payload),
  update: (id, payload) => apiClient.put(`${ENDPOINTS.ADMIN.DISCOUNTS}/${id}`, payload),
  toggleActive: (id) => apiClient.put(`${ENDPOINTS.ADMIN.DISCOUNTS}/${id}/toggle`, {}),
  duplicate: (id) => apiClient.post(`${ENDPOINTS.ADMIN.DISCOUNTS}/${id}/duplicate`, {}),
  softDelete: (id) => apiClient.delete(`${ENDPOINTS.ADMIN.DISCOUNTS}/${id}`),
  restore: (id) => apiClient.post(`${ENDPOINTS.ADMIN.DISCOUNTS}/${id}/restore`, {}),
  forceDelete: (id) => apiClient.delete(`${ENDPOINTS.ADMIN.DISCOUNTS}/${id}/force`),
  simulate: (payload) => apiClient.post(ENDPOINTS.ADMIN.DISCOUNTS_SIMULATE, payload),
  getHistory: (params = {}) =>
    apiClient.get(`${ENDPOINTS.ADMIN.DISCOUNTS_HISTORY}${buildQuery(params)}`),

  // Cupones
  getCoupons: (params = {}) => apiClient.get(`${ENDPOINTS.ADMIN.COUPONS}${buildQuery(params)}`),
  createCoupon: (payload) => apiClient.post(ENDPOINTS.ADMIN.COUPONS, payload),
  createCouponBatch: (payload) => apiClient.post(ENDPOINTS.ADMIN.COUPONS_BATCH, payload),
  updateCoupon: (id, payload) => apiClient.put(`${ENDPOINTS.ADMIN.COUPONS}/${id}`, payload),
  toggleCoupon: (id) => apiClient.put(`${ENDPOINTS.ADMIN.COUPONS}/${id}/toggle`, {}),
  deleteCoupon: (id) => apiClient.delete(`${ENDPOINTS.ADMIN.COUPONS}/${id}`),
};
