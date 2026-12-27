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
  getAll: (params = {}) => apiClient.get(`${ENDPOINTS.ADMIN.LAYAWAYS}${buildQuery(params)}`),
  getDetail: (id) => apiClient.get(`${ENDPOINTS.ADMIN.LAYAWAYS}/${id}`),
  create: (payload) => apiClient.post(ENDPOINTS.ADMIN.LAYAWAYS, payload),
  addPayment: (id, payload) =>
    apiClient.post(`${ENDPOINTS.ADMIN.LAYAWAYS}/${id}/payments`, payload),
  extend: (id, payload) => apiClient.put(`${ENDPOINTS.ADMIN.LAYAWAYS}/${id}/extend`, payload),
  cancel: (id, payload = {}) =>
    apiClient.post(`${ENDPOINTS.ADMIN.LAYAWAYS}/${id}/cancel`, payload),
  expireOverdue: (payload = {}) =>
    apiClient.post(ENDPOINTS.ADMIN.LAYAWAYS_EXPIRE_OVERDUE, payload),

  // Gift Cards
  getGiftCards: (params = {}) =>
    apiClient.get(`${ENDPOINTS.ADMIN.GIFT_CARDS}${buildQuery(params)}`),
  getGiftCardDetail: (id) => apiClient.get(`${ENDPOINTS.ADMIN.GIFT_CARDS}/${id}`),
  lookupGiftCard: (code) =>
    apiClient.get(`${ENDPOINTS.ADMIN.GIFT_CARDS_LOOKUP}/${encodeURIComponent(code)}`),
  createGiftCard: (payload) => apiClient.post(ENDPOINTS.ADMIN.GIFT_CARDS, payload),
  createGiftCardBatch: (payload) => apiClient.post(ENDPOINTS.ADMIN.GIFT_CARDS_BATCH, payload),
  adjustGiftCardBalance: (id, payload) =>
    apiClient.post(`${ENDPOINTS.ADMIN.GIFT_CARDS}/${id}/adjust`, payload),
  updateGiftCardStatus: (id, payload) =>
    apiClient.put(`${ENDPOINTS.ADMIN.GIFT_CARDS}/${id}/status`, payload),
};
