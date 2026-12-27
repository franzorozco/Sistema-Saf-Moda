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

export const branchService = {
  getMeta: () => apiClient.get(ENDPOINTS.ADMIN.BRANCHES_META),
  list: (params = {}) => apiClient.get(`${ENDPOINTS.ADMIN.BRANCHES}${buildQuery(params)}`),
  show: (id) => apiClient.get(`${ENDPOINTS.ADMIN.BRANCHES}/${id}`),
  create: (payload) => apiClient.post(ENDPOINTS.ADMIN.BRANCHES, payload),
  update: (id, payload) => apiClient.put(`${ENDPOINTS.ADMIN.BRANCHES}/${id}`, payload),
  toggleActive: (id) => apiClient.put(`${ENDPOINTS.ADMIN.BRANCHES}/${id}/toggle`, {}),
  setMain: (id) => apiClient.put(`${ENDPOINTS.ADMIN.BRANCHES}/${id}/set-main`, {}),
  remove: (id) => apiClient.delete(`${ENDPOINTS.ADMIN.BRANCHES}/${id}`),
  restore: (id) => apiClient.post(`${ENDPOINTS.ADMIN.BRANCHES}/${id}/restore`, {}),
  saveVariantPrice: (branchId, payload) =>
    apiClient.post(`${ENDPOINTS.ADMIN.BRANCHES}/${branchId}/prices`, payload),
  removeVariantPrice: (branchId, variantId) =>
    apiClient.delete(`${ENDPOINTS.ADMIN.BRANCHES}/${branchId}/prices/${variantId}`),
};
