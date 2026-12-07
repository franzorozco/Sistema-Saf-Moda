import { apiClient } from '../../api/apiClient';
import { ENDPOINTS } from '../../api/endpoints';

export const productService = {
  getAll: () => apiClient.get(ENDPOINTS.ADMIN.PRODUCTS),
  getById: (id) => apiClient.get(`${ENDPOINTS.ADMIN.PRODUCTS}/${id}`),
  create: (payload) => apiClient.post(ENDPOINTS.ADMIN.PRODUCTS, payload),
  update: (id, payload) => apiClient.put(`${ENDPOINTS.ADMIN.PRODUCTS}/${id}`, payload),
  remove: (id) => apiClient.delete(`${ENDPOINTS.ADMIN.PRODUCTS}/${id}`),
  getVariants: (productId) => apiClient.get(`${ENDPOINTS.ADMIN.PRODUCTS}/${productId}/variants`),
  createVariant: (productId, payload) =>
    apiClient.post(`${ENDPOINTS.ADMIN.PRODUCTS}/${productId}/variants`, payload),
  createVariantsBatch: (productId, payload) =>
    apiClient.post(`${ENDPOINTS.ADMIN.PRODUCTS}/${productId}/variants/batch`, payload),
  updateVariant: (variantId, payload) =>
    apiClient.put(`${ENDPOINTS.ADMIN.PRODUCT_VARIANTS}/${variantId}`, payload),
  deleteVariant: (variantId) =>
    apiClient.delete(`${ENDPOINTS.ADMIN.PRODUCT_VARIANTS}/${variantId}`),
  getImages: (productId) => apiClient.get(`${ENDPOINTS.ADMIN.PRODUCTS}/${productId}/images`),
  getMediaLibrary: (params = {}) => {
    const query = new URLSearchParams();
    if (params.search) query.set('search', params.search);
    if (params.product_id) query.set('product_id', String(params.product_id));
    const qs = query.toString();
    return apiClient.get(`${ENDPOINTS.ADMIN.MEDIA_LIBRARY}${qs ? `?${qs}` : ''}`);
  },
  uploadImage: (productId, formData) =>
    apiClient.postForm(`${ENDPOINTS.ADMIN.PRODUCTS}/${productId}/images`, formData),
  assignExistingImage: (productId, payload) =>
    apiClient.post(`${ENDPOINTS.ADMIN.PRODUCTS}/${productId}/images`, payload),
  reorderImages: (productId, payload) =>
    apiClient.put(`${ENDPOINTS.ADMIN.PRODUCTS}/${productId}/images/reorder`, payload),
  setPrimaryImage: (imageId, payload = {}) =>
    apiClient.put(`${ENDPOINTS.ADMIN.PRODUCT_IMAGE_ITEM}/${imageId}/primary`, payload),
  deleteImage: (imageId, params = {}) => {
    const query = new URLSearchParams();
    if (params.attribute_id) query.set('attribute_id', String(params.attribute_id));
    if (params.attribute_value_id) query.set('attribute_value_id', String(params.attribute_value_id));
    const qs = query.toString();
    return apiClient.delete(`${ENDPOINTS.ADMIN.PRODUCT_IMAGE_ITEM}/${imageId}${qs ? `?${qs}` : ''}`);
  },
};
