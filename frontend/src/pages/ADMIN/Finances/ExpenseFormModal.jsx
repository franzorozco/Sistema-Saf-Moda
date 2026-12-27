import { useEffect, useMemo, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { financeService } from '../../../services/admin/financeService';
import { todayDateInput } from './financeHelpers';

export default function ExpenseFormModal({
  isOpen,
  onClose,
  expense = null,
  meta,
  onSaved,
}) {
  const isEdit = Boolean(expense?.id);

  const [branchId, setBranchId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(todayDateInput());
  const [vendorName, setVendorName] = useState('');
  const [receiptNumber, setReceiptNumber] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    if (expense) {
      setBranchId(String(expense.branch_id || ''));
      setCategoryId(String(expense.expense_category_id || ''));
      setPaymentMethodId(String(expense.payment_method_id || ''));
      setSessionId(expense.cash_register_session_id ? String(expense.cash_register_session_id) : '');
      setAmount(String(expense.amount ?? ''));
      setExpenseDate(expense.expense_date || todayDateInput());
      setVendorName(expense.vendor_name || '');
      setReceiptNumber(expense.receipt_number || '');
      setDescription(expense.description || '');
    } else {
      const firstBranch = meta.branches?.[0];
      const activeCat = (meta.expense_categories || []).find((c) => c.is_active) || meta.expense_categories?.[0];
      const cashPm = (meta.payment_methods || []).find((m) => m.method_type === 'cash') || meta.payment_methods?.[0];
      setBranchId(firstBranch ? String(firstBranch.id) : '');
      setCategoryId(activeCat ? String(activeCat.id) : '');
      setPaymentMethodId(cashPm ? String(cashPm.id) : '');
      setSessionId('');
      setAmount('');
      setExpenseDate(todayDateInput());
      setVendorName('');
      setReceiptNumber('');
      setDescription('');
    }
  }, [isOpen, expense, meta.branches, meta.expense_categories, meta.payment_methods]);

  const branchOpenSessions = useMemo(
    () => (meta.open_sessions || []).filter((s) => !branchId || String(s.branch_id) === String(branchId)),
    [meta.open_sessions, branchId]
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!branchId || !categoryId || !paymentMethodId || Number(amount) <= 0 || !description.trim()) {
      setError('Completa sucursal, categoría, método, monto mayor a 0 y descripción.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const payload = {
        branch_id: Number(branchId),
        expense_category_id: Number(categoryId),
        payment_method_id: Number(paymentMethodId),
        cash_register_session_id: sessionId ? Number(sessionId) : null,
        amount: Number(amount),
        expense_date: expenseDate,
        vendor_name: vendorName.trim() || null,
        receipt_number: receiptNumber.trim() || null,
        description: description.trim(),
      };

      const res = isEdit
        ? await financeService.updateExpense(expense.id, payload)
        : await financeService.createExpense(payload);

      onSaved?.(res.data, isEdit);
      onClose();
    } catch (err) {
      setError(err.message || 'No se pudo guardar el gasto.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      eyebrow="Gastos Operativos"
      title={isEdit ? `Editar gasto ${expense.expense_number}` : 'Registrar nuevo gasto'}
      wide
      footer={
        <>
          <button type="button" className="admin-btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" form="expense-form" className="admin-btn admin-btn-primary" disabled={saving}>
            {saving ? 'Guardando...' : isEdit ? 'Guardar Cambios' : 'Registrar Gasto'}
          </button>
        </>
      }
    >
      <form id="expense-form" className="admin-form" onSubmit={handleSubmit}>
        {error && <div className="admin-alert">{error}</div>}

        <div className="admin-form-grid">
          <div className="admin-field">
            <label>Sucursal *</label>
            <CustomSelect
              value={branchId}
              onChange={(val) => {
                setBranchId(val);
                setSessionId('');
              }}
              options={(meta.branches || []).map((b) => ({
                value: String(b.id),
                label: `${b.code} · ${b.name}`,
              }))}
            />
          </div>
          <div className="admin-field">
            <label>Categoría *</label>
            <CustomSelect
              value={categoryId}
              onChange={setCategoryId}
              options={(meta.expense_categories || [])
                .filter((c) => c.is_active || String(c.id) === String(categoryId))
                .map((c) => ({ value: String(c.id), label: c.name }))}
            />
          </div>
          <div className="admin-field">
            <label>Fecha *</label>
            <input
              type="date"
              className="admin-input"
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="admin-form-grid">
          <div className="admin-field">
            <label>Monto (Bs.) *</label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              className="admin-input"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              required
            />
          </div>
          <div className="admin-field">
            <label>Método de pago *</label>
            <CustomSelect
              value={paymentMethodId}
              onChange={setPaymentMethodId}
              options={(meta.payment_methods || []).map((m) => ({
                value: String(m.id),
                label: m.name,
              }))}
            />
          </div>
          <div className="admin-field">
            <label>Descontar de caja abierta (opcional)</label>
            <CustomSelect
              value={sessionId}
              onChange={setSessionId}
              placeholder="No descontar de caja"
              options={[
                { value: '', label: 'Fondo externo / No descontar de caja' },
                ...branchOpenSessions.map((s) => ({
                  value: String(s.id),
                  label: `${s.register_name} (${s.employee_name || 'Abierta'})`,
                })),
              ]}
            />
          </div>
        </div>

        <div className="admin-form-grid">
          <div className="admin-field">
            <label>Proveedor / Beneficiario</label>
            <input
              className="admin-input"
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              placeholder="Ej. ENDE, Librería Central..."
            />
          </div>
          <div className="admin-field">
            <label>Nro. de factura o recibo</label>
            <input
              className="admin-input"
              value={receiptNumber}
              onChange={(e) => setReceiptNumber(e.target.value)}
              placeholder="Opcional"
            />
          </div>
        </div>

        <div className="admin-field">
          <label>Descripción / Concepto *</label>
          <textarea
            className="admin-textarea"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ej. Compra de bolsas kraft, pago de internet del mes..."
            required
          />
        </div>
      </form>
    </BaseModal>
  );
}
