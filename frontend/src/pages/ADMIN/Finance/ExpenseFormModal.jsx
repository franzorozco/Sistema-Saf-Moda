import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { financeService } from '../../../services/admin/financeService';

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export default function ExpenseFormModal({ isOpen, expense, meta, onClose, onSaved }) {
  const [branchId, setBranchId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(todayIso());
  const [vendorName, setVendorName] = useState('');
  const [receiptNumber, setReceiptNumber] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const branches = meta.branches || [];
  const categories = (meta.expense_categories || []).filter((c) => c.is_active);
  const paymentMethods = (meta.payment_methods || []).filter(
    (pm) => !['gift_card', 'store_credit'].includes(pm.method_type)
  );

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    if (expense) {
      setBranchId(String(expense.branch_id || ''));
      setCategoryId(String(expense.expense_category_id || ''));
      setPaymentMethodId(String(expense.payment_method_id || ''));
      setAmount(String(expense.amount ?? ''));
      setExpenseDate(expense.expense_date || todayIso());
      setVendorName(expense.vendor_name || '');
      setReceiptNumber(expense.receipt_number || '');
      setDescription(expense.description || '');
    } else {
      const defBr = branches.find((b) => b.is_main) || branches[0];
      setBranchId(defBr ? String(defBr.id) : '');
      setCategoryId(categories[0]?.id ? String(categories[0].id) : '');
      setPaymentMethodId(paymentMethods[0]?.id ? String(paymentMethods[0].id) : '');
      setAmount('');
      setExpenseDate(todayIso());
      setVendorName('');
      setReceiptNumber('');
      setDescription('');
    }
  }, [isOpen, expense, branches, meta.expense_categories, meta.payment_methods]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const payload = {
        branch_id: Number(branchId),
        expense_category_id: Number(categoryId),
        payment_method_id: Number(paymentMethodId),
        amount: Number(amount),
        expense_date: expenseDate,
        vendor_name: vendorName.trim() || null,
        receipt_number: receiptNumber.trim() || null,
        description: description.trim(),
      };

      const res = expense
        ? await financeService.updateExpense(expense.id, payload)
        : await financeService.createExpense(payload);

      onSaved(res.data);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      eyebrow={expense ? expense.expense_number : 'Nuevo gasto'}
      title={expense ? `Editar Gasto — ${expense.expense_number}` : 'Registrar Gasto Operativo'}
      size="lg"
      footer={
        <>
          <button type="button" className="admin-btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button
            type="submit"
            form="expense-form"
            className="admin-btn admin-btn-primary"
            disabled={saving}
          >
            {saving ? 'Guardando...' : expense ? 'Guardar Cambios' : 'Registrar Gasto'}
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
              onChange={setBranchId}
              options={branches.map((b) => ({
                value: String(b.id),
                label: `${b.name} (${b.code})`,
              }))}
            />
          </div>
          <div className="admin-field">
            <label>Categoría de Gasto *</label>
            <CustomSelect
              value={categoryId}
              onChange={setCategoryId}
              options={categories.map((c) => ({
                value: String(c.id),
                label: c.name,
              }))}
            />
          </div>
          <div className="admin-field">
            <label>Método de Pago *</label>
            <CustomSelect
              value={paymentMethodId}
              onChange={setPaymentMethodId}
              options={paymentMethods.map((pm) => ({
                value: String(pm.id),
                label: pm.name,
              }))}
            />
          </div>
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
            <label>Fecha del Gasto *</label>
            <input
              type="date"
              className="admin-input"
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              required
            />
          </div>
          <div className="admin-field">
            <label>Nº Factura / Recibo (opcional)</label>
            <input
              className="admin-input"
              value={receiptNumber}
              onChange={(e) => setReceiptNumber(e.target.value)}
              placeholder="Ej. FAC-9921"
            />
          </div>
          <div className="admin-field admin-field-full">
            <label>Proveedor / Beneficiario (opcional)</label>
            <input
              className="admin-input"
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              placeholder="Ej. CRE, SAGUAPAC, Imprenta Central..."
            />
          </div>
          <div className="admin-field admin-field-full">
            <label>Descripción / Concepto *</label>
            <textarea
              className="admin-textarea"
              rows="2"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Detalle claro del gasto operativo..."
              required
            />
          </div>
        </div>
      </form>
    </BaseModal>
  );
}
