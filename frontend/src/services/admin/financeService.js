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

export const financeService = {
  getMeta: () => apiClient.get(ENDPOINTS.ADMIN.FINANCES_META),
  getOverview: (params = {}) =>
    apiClient.get(`${ENDPOINTS.ADMIN.FINANCES_OVERVIEW}${buildQuery(params)}`),

  getCashRegisters: (params = {}) =>
    apiClient.get(`${ENDPOINTS.ADMIN.FINANCES_CASH_REGISTERS}${buildQuery(params)}`),
  createCashRegister: (payload) =>
    apiClient.post(ENDPOINTS.ADMIN.FINANCES_CASH_REGISTERS, payload),
  toggleCashRegister: (id) =>
    apiClient.put(`${ENDPOINTS.ADMIN.FINANCES_CASH_REGISTERS}/${id}/toggle`, {}),

  getSessions: (params = {}) =>
    apiClient.get(`${ENDPOINTS.ADMIN.FINANCES_SESSIONS}${buildQuery(params)}`),
  getSessionDetail: (id) =>
    apiClient.get(`${ENDPOINTS.ADMIN.FINANCES_SESSIONS}/${id}`),
  openSession: (payload) =>
    apiClient.post(`${ENDPOINTS.ADMIN.FINANCES_SESSIONS}/open`, payload),
  closeSession: (id, payload) =>
    apiClient.post(`${ENDPOINTS.ADMIN.FINANCES_SESSIONS}/${id}/close`, payload),

  getExpenses: (params = {}) =>
    apiClient.get(`${ENDPOINTS.ADMIN.FINANCES_EXPENSES}${buildQuery(params)}`),
  createExpense: (payload) =>
    apiClient.post(ENDPOINTS.ADMIN.FINANCES_EXPENSES, payload),
  updateExpense: (id, payload) =>
    apiClient.put(`${ENDPOINTS.ADMIN.FINANCES_EXPENSES}/${id}`, payload),
  deleteExpense: (id) =>
    apiClient.delete(`${ENDPOINTS.ADMIN.FINANCES_EXPENSES}/${id}`),

  createExpenseCategory: (payload) =>
    apiClient.post(ENDPOINTS.ADMIN.FINANCES_EXPENSE_CATEGORIES, payload),
  toggleExpenseCategory: (id) =>
    apiClient.put(`${ENDPOINTS.ADMIN.FINANCES_EXPENSE_CATEGORIES}/${id}/toggle`, {}),
};
