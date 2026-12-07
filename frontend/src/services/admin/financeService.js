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
  getMeta: () => apiClient.get(ENDPOINTS.ADMIN.FINANCE_META),
  getOverview: (params = {}) =>
    apiClient.get(`${ENDPOINTS.ADMIN.FINANCE_OVERVIEW}${buildQuery(params)}`),
  getCashSessions: (params = {}) =>
    apiClient.get(`${ENDPOINTS.ADMIN.FINANCE_CASH_SESSIONS}${buildQuery(params)}`),

  getExpenses: (params = {}) =>
    apiClient.get(`${ENDPOINTS.ADMIN.EXPENSES}${buildQuery(params)}`),
  createExpense: (payload) => apiClient.post(ENDPOINTS.ADMIN.EXPENSES, payload),
  updateExpense: (id, payload) => apiClient.put(`${ENDPOINTS.ADMIN.EXPENSES}/${id}`, payload),
  deleteExpense: (id) => apiClient.delete(`${ENDPOINTS.ADMIN.EXPENSES}/${id}`),

  createExpenseCategory: (payload) =>
    apiClient.post(ENDPOINTS.ADMIN.EXPENSE_CATEGORIES, payload),
  updateExpenseCategory: (id, payload) =>
    apiClient.put(`${ENDPOINTS.ADMIN.EXPENSE_CATEGORIES}/${id}`, payload),
};
