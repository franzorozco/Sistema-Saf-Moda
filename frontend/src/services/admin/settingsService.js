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

export const settingsService = {
  getAll: (branchId = '') =>
    apiClient.get(`${ENDPOINTS.ADMIN.SETTINGS}${buildQuery({ branch_id: branchId })}`),
  getPublic: (branchId = '') =>
    apiClient.get(`${ENDPOINTS.ADMIN.SETTINGS_PUBLIC}${buildQuery({ branch_id: branchId })}`),
  update: (payload) => apiClient.put(ENDPOINTS.ADMIN.SETTINGS, payload),
  resetOverride: (key, branchId) =>
    apiClient.delete(
      `${ENDPOINTS.ADMIN.SETTINGS}/override/${encodeURIComponent(key)}${buildQuery({ branch_id: branchId })}`
    ),
  createPaymentMethod: (payload) =>
    apiClient.post(ENDPOINTS.ADMIN.SETTINGS_PAYMENT_METHODS, payload),
  togglePaymentMethod: (id) =>
    apiClient.put(`${ENDPOINTS.ADMIN.SETTINGS_PAYMENT_METHODS}/${id}/toggle`, {}),
};
