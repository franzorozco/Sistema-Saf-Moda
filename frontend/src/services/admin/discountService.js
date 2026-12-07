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
  create: (payload) => apiClient.post(ENDPOINTS.ADMIN.DISCOUNTS, payload),
  update: (id, payload) => apiClient.put(`${ENDPOINTS.ADMIN.DISCOUNTS}/${id}`, payload),
  updateStatus: (id, is_active) =>
    apiClient.put(`${ENDPOINTS.ADMIN.DISCOUNTS}/${id}/status`, { is_active }),
  remove: (id) => apiClient.delete(`${ENDPOINTS.ADMIN.DISCOUNTS}/${id}`),
  restore: (id) => apiClient.post(`${ENDPOINTS.ADMIN.DISCOUNTS}/${id}/restore`, {}),

  // Cupones
  getCoupons: (params = {}) => apiClient.get(`${ENDPOINTS.ADMIN.COUPONS}${buildQuery(params)}`),
  createCoupon: (payload) => apiClient.post(ENDPOINTS.ADMIN.COUPONS, payload),
  createCouponsBatch: (payload) => apiClient.post(ENDPOINTS.ADMIN.COUPONS_BATCH, payload),
  updateCoupon: (couponId, payload) =>
    apiClient.put(`${ENDPOINTS.ADMIN.COUPONS}/${couponId}`, payload),
  deleteCoupon: (couponId) => apiClient.delete(`${ENDPOINTS.ADMIN.COUPONS}/${couponId}`),

  // Simulador e Historial
  simulate: (payload) => apiClient.post(ENDPOINTS.ADMIN.DISCOUNTS_SIMULATE, payload),
  getRedemptions: () => apiClient.get(ENDPOINTS.ADMIN.DISCOUNTS_REDEMPTIONS),
};
