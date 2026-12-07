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
  getAll: (params = {}) => apiClient.get(`${ENDPOINTS.ADMIN.BRANCHES}${buildQuery(params)}`),
  getById: (id) => apiClient.get(`${ENDPOINTS.ADMIN.BRANCHES}/${id}`),
  create: (payload) => apiClient.post(ENDPOINTS.ADMIN.BRANCHES, payload),
  update: (id, payload) => apiClient.put(`${ENDPOINTS.ADMIN.BRANCHES}/${id}`, payload),
  updateStatus: (id, is_active) =>
    apiClient.put(`${ENDPOINTS.ADMIN.BRANCHES}/${id}/status`, { is_active }),
  remove: (id) => apiClient.delete(`${ENDPOINTS.ADMIN.BRANCHES}/${id}`),
  restore: (id) => apiClient.post(`${ENDPOINTS.ADMIN.BRANCHES}/${id}/restore`, {}),

  // Galería multi-imagen (R2: branch/photos)
  uploadImages: (branchId, formData) =>
    apiClient.postForm(`${ENDPOINTS.ADMIN.BRANCHES}/${branchId}/images`, formData),
  reorderImages: (branchId, ordered_ids) =>
    apiClient.put(`${ENDPOINTS.ADMIN.BRANCHES}/${branchId}/images/reorder`, { ordered_ids }),
  setPrimaryImage: (imageId) =>
    apiClient.put(`${ENDPOINTS.ADMIN.BRANCH_IMAGE_ITEM}/${imageId}/primary`, {}),
  deleteImage: (imageId) =>
    apiClient.delete(`${ENDPOINTS.ADMIN.BRANCH_IMAGE_ITEM}/${imageId}`),

  // Almacenes de la sucursal
  createWarehouse: (payload) => apiClient.post(ENDPOINTS.ADMIN.WAREHOUSES, payload),
  updateWarehouse: (warehouseId, payload) =>
    apiClient.put(`${ENDPOINTS.ADMIN.WAREHOUSES}/${warehouseId}`, payload),

  // Cajas registradoras de la sucursal
  createCashRegister: (branchId, payload) =>
    apiClient.post(`${ENDPOINTS.ADMIN.BRANCHES}/${branchId}/cash-registers`, payload),
  updateCashRegister: (registerId, payload) =>
    apiClient.put(`${ENDPOINTS.ADMIN.CASH_REGISTERS}/${registerId}`, payload),
  deleteCashRegister: (registerId) =>
    apiClient.delete(`${ENDPOINTS.ADMIN.CASH_REGISTERS}/${registerId}`),
};
