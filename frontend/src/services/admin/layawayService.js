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

export const layawayService = {
  getMeta: () => apiClient.get(ENDPOINTS.ADMIN.LAYAWAYS_META),
  getCatalog: (warehouseId) =>
    apiClient.get(`${ENDPOINTS.ADMIN.LAYAWAYS_CATALOG}${buildQuery({ warehouse_id: warehouseId })}`),

  // Apartados
  getLayaways: (params = {}) =>
    apiClient.get(`${ENDPOINTS.ADMIN.LAYAWAYS}${buildQuery(params)}`),
  getLayawayById: (id) => apiClient.get(`${ENDPOINTS.ADMIN.LAYAWAYS}/${id}`),
  createLayaway: (payload) => apiClient.post(ENDPOINTS.ADMIN.LAYAWAYS, payload),
  addLayawayPayment: (id, payments) =>
    apiClient.post(`${ENDPOINTS.ADMIN.LAYAWAYS}/${id}/payments`, { payments }),
  extendLayaway: (id, payload) =>
    apiClient.put(`${ENDPOINTS.ADMIN.LAYAWAYS}/${id}/extend`, payload),
  cancelLayaway: (id, payload) =>
    apiClient.post(`${ENDPOINTS.ADMIN.LAYAWAYS}/${id}/cancel`, payload),
  expireOverdue: () => apiClient.post(ENDPOINTS.ADMIN.LAYAWAYS_EXPIRE_OVERDUE, {}),

  // Gift Cards
  getGiftCards: (params = {}) =>
    apiClient.get(`${ENDPOINTS.ADMIN.GIFT_CARDS}${buildQuery(params)}`),
  getGiftCardById: (id) => apiClient.get(`${ENDPOINTS.ADMIN.GIFT_CARDS}/${id}`),
  createGiftCard: (payload) => apiClient.post(ENDPOINTS.ADMIN.GIFT_CARDS, payload),
  createGiftCardsBatch: (payload) => apiClient.post(ENDPOINTS.ADMIN.GIFT_CARDS_BATCH, payload),
  adjustGiftCard: (id, payload) =>
    apiClient.post(`${ENDPOINTS.ADMIN.GIFT_CARDS}/${id}/adjust`, payload),
  updateGiftCardStatus: (id, status) =>
    apiClient.put(`${ENDPOINTS.ADMIN.GIFT_CARDS}/${id}/status`, { status }),
};
