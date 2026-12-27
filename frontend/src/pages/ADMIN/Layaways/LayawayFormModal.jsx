import { useEffect, useMemo, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { layawayService } from '../../../services/admin/layawayService';
import { defaultExpiryDateInput, formatMoney } from './layawayHelpers';

export default function LayawayFormModal({ isOpen, onClose, meta, onCreated }) {
  const [branchId, setBranchId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [sellerEmployeeId, setSellerEmployeeId] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState([]);
  const [payments, setPayments] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const selectedBranch = useMemo(
    () => (meta.branches || []).find((b) => String(b.id) === String(branchId)),
    [meta.branches, branchId]
  );

  const warehousesForBranch = selectedBranch?.warehouses || [];

  const availableStockItems = useMemo(() => {
    if (!warehouseId) return [];
    return (meta.stock_items || []).filter(
      (s) => String(s.warehouse_id) === String(warehouseId)
    );
  }, [meta.stock_items, warehouseId]);

  const stockOptions = useMemo(
    () =>
      availableStockItems.map((s) => ({
        value: String(s.variant_id),
        label: `${s.sku} · ${s.product_name} (${s.variant_label}) — Disp: ${s.quantity_available} · ${formatMoney(s.base_price)}`,
      })),
    [availableStockItems]
  );

  const selectedCustomer = useMemo(
    () => (meta.customers || []).find((c) => String(c.id) === String(customerId)),
    [meta.customers, customerId]
  );

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    const firstBranch = meta.branches?.[0];
    const firstWh = firstBranch?.warehouses?.[0];
    setBranchId(firstBranch ? String(firstBranch.id) : '');
    setWarehouseId(firstWh ? String(firstWh.id) : '');
    setCustomerId('');
    setSellerEmployeeId('');
    setExpiresAt(defaultExpiryDateInput(meta.default_layaway_days || 15));
    setNotes('');
    setItems([]);

    const cashMethod = (meta.payment_methods || []).find((m) => m.method_type === 'cash') || meta.payment_methods?.[0];
    setPayments(
      cashMethod
        ? [{ id: Date.now(), payment_method_id: String(cashMethod.id), amount: '', reference_number: '' }]
        : []
    );
  }, [isOpen, meta.branches, meta.payment_methods, meta.default_layaway_days]);

  const handleBranchChange = (nextBranchId) => {
    setBranchId(nextBranchId);
    const br = (meta.branches || []).find((b) => String(b.id) === String(nextBranchId));
    const firstWh = br?.warehouses?.[0];
    setWarehouseId(firstWh ? String(firstWh.id) : '');
    setItems([]);
  };

  const handleWarehouseChange = (nextWhId) => {
    setWarehouseId(nextWhId);
    setItems([]);
  };

  const handleAddItem = () => {
    const first = availableStockItems[0];
    if (!first) return;
    setItems((prev) => [
      ...prev,
      {
        id: Date.now() + Math.random(),
        variant_id: String(first.variant_id),
        quantity: '1',
        unit_price: String(first.base_price ?? 0),
      },
    ]);
  };

  const handleItemChange = (rowId, field, value) => {
    setItems((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        if (field === 'variant_id') {
          const found = availableStockItems.find((s) => String(s.variant_id) === String(value));
          return {
            ...row,
            variant_id: value,
            unit_price: found ? String(found.base_price ?? 0) : row.unit_price,
          };
        }
        return { ...row, [field]: value };
      })
    );
  };

  const handleAddPayment = () => {
    const fallback = meta.payment_methods?.[0];
    if (!fallback) return;
    setPayments((prev) => [
      ...prev,
      {
        id: Date.now() + Math.random(),
        payment_method_id: String(fallback.id),
        amount: '',
        reference_number: '',
      },
    ]);
  };

  const handlePaymentChange = (rowId, field, value) => {
    setPayments((prev) =>
      prev.map((row) => (row.id === rowId ? { ...row, [field]: value } : row))
    );
  };

  const totalAmount = useMemo(
    () =>
      items.reduce(
        (acc, row) => acc + Math.max(0, Number(row.quantity || 0)) * Math.max(0, Number(row.unit_price || 0)),
        0
      ),
    [items]
  );

  const totalAdvance = useMemo(
    () => payments.reduce((acc, row) => acc + Math.max(0, Number(row.amount || 0)), 0),
    [payments]
  );

  const balanceDue = Math.max(0, totalAmount - totalAdvance);

  const getMethodType = (pmId) =>
    (meta.payment_methods || []).find((m) => String(m.id) === String(pmId))?.method_type;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!warehouseId) {
      setError('Selecciona un almacén de origen.');
      return;
    }
    if (!customerId) {
      setError('Selecciona un cliente para el apartado.');
      return;
    }
    if (items.length === 0) {
      setError('Agrega al menos una prenda/variante para reservar.');
      return;
    }
    if (totalAdvance <= 0) {
      setError('Ingresa un adelanto (seña) mayor a Bs. 0.00.');
      return;
    }
    if (totalAdvance >= totalAmount) {
      setError('El adelanto debe ser menor al total. Para cobrar el 100%, usa una venta directa en POS.');
      return;
    }

    const cleanPayments = payments
      .filter((p) => Number(p.amount) > 0 && p.payment_method_id)
      .map((p) => ({
        payment_method_id: Number(p.payment_method_id),
        amount: Number(p.amount),
        reference_number: p.reference_number?.trim() || null,
        gift_card_code: getMethodType(p.payment_method_id) === 'gift_card' ? p.reference_number?.trim() : null,
      }));

    if (cleanPayments.length === 0) {
      setError('Agrega al menos un pago de adelanto válido.');
      return;
    }

    setSaving(true);
    try {
      const res = await layawayService.create({
        branch_id: branchId ? Number(branchId) : null,
        warehouse_id: Number(warehouseId),
        customer_id: Number(customerId),
        seller_employee_id: sellerEmployeeId ? Number(sellerEmployeeId) : null,
        expires_at: expiresAt || null,
        notes: notes.trim() || null,
        items: items.map((it) => ({
          variant_id: Number(it.variant_id),
          quantity: Number(it.quantity || 1),
          unit_price: Number(it.unit_price || 0),
        })),
        payments: cleanPayments,
      });

      onCreated?.(res.data);
      onClose();
    } catch (err) {
      setError(err.message || 'No se pudo registrar el apartado.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      eyebrow="Reservas con Seña"
      title="Nuevo apartado de prendas"
      size="xl"
      footer={
        <>
          <button type="button" className="admin-btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button
            type="submit"
            form="layaway-form"
            className="admin-btn admin-btn-primary"
            disabled={saving || items.length === 0}
          >
            {saving ? 'Reservando...' : 'Registrar Apartado'}
          </button>
        </>
      }
    >
      <form id="layaway-form" className="admin-form" onSubmit={handleSubmit}>
        {error && <div className="admin-alert">{error}</div>}

        <div className="lay-section">
          <div className="lay-section-head">
            <h4 className="lay-section-title">1. Sucursal, Cliente y Vencimiento</h4>
            <span className="lay-section-hint">El stock quedará reservado en inventories.quantity_reserved</span>
          </div>

          <div className="admin-form-grid">
            <div className="admin-field">
              <label>Sucursal *</label>
              <CustomSelect
                value={branchId}
                onChange={handleBranchChange}
                placeholder="Seleccionar sucursal..."
                options={(meta.branches || []).map((b) => ({
                  value: String(b.id),
                  label: `${b.code} · ${b.name}`,
                }))}
              />
            </div>

            <div className="admin-field">
              <label>Almacén *</label>
              <CustomSelect
                value={warehouseId}
                onChange={handleWarehouseChange}
                placeholder="Seleccionar almacén..."
                options={warehousesForBranch.map((w) => ({
                  value: String(w.id),
                  label: `${w.code} · ${w.name}`,
                }))}
              />
            </div>

            <div className="admin-field">
              <label>Fecha límite de retiro *</label>
              <input
                type="date"
                className="admin-input"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="admin-form-grid">
            <div className="admin-field">
              <label>Cliente *</label>
              <CustomSelect
                value={customerId}
                onChange={setCustomerId}
                placeholder="Buscar / elegir cliente..."
                options={(meta.customers || []).map((c) => ({
                  value: String(c.id),
                  label: `${c.full_name} (${c.customer_code})${c.store_credit > 0 ? ` · Crédito ${formatMoney(c.store_credit)}` : ''}`,
                }))}
              />
              {selectedCustomer && selectedCustomer.store_credit > 0 && (
                <span className="admin-subtext">
                  Crédito en tienda disponible: <strong>{formatMoney(selectedCustomer.store_credit)}</strong>
                </span>
              )}
            </div>

            <div className="admin-field">
              <label>Vendedor (opcional, para comisión)</label>
              <CustomSelect
                value={sellerEmployeeId}
                onChange={setSellerEmployeeId}
                placeholder="Sin vendedor asignado"
                options={[
                  { value: '', label: 'Sin vendedor asignado' },
                  ...(meta.employees || []).map((emp) => ({
                    value: String(emp.id),
                    label: `${emp.full_name} (${emp.employee_code})`,
                  })),
                ]}
              />
            </div>
          </div>
        </div>

        <div className="lay-section">
          <div className="lay-section-head">
            <h4 className="lay-section-title">2. Prendas / Variantes a Reservar</h4>
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              onClick={handleAddItem}
              disabled={availableStockItems.length === 0}
            >
              + Agregar Prenda
            </button>
          </div>

          {availableStockItems.length === 0 ? (
            <p className="admin-empty">No hay variantes con stock disponible en este almacén.</p>
          ) : items.length === 0 ? (
            <p className="admin-empty">Presiona <strong>+ Agregar Prenda</strong> para seleccionar las prendas a apartar.</p>
          ) : (
            <div className="admin-form" style={{ gap: '0.55rem' }}>
              {items.map((row) => (
                <div key={row.id} className="lay-item-row">
                  <div className="admin-field">
                    <label>Variante (SKU)</label>
                    <CustomSelect
                      value={row.variant_id}
                      onChange={(val) => handleItemChange(row.id, 'variant_id', val)}
                      options={stockOptions}
                    />
                  </div>
                  <div className="admin-field">
                    <label>Cantidad</label>
                    <input
                      type="number"
                      min="1"
                      className="admin-input"
                      value={row.quantity}
                      onChange={(e) => handleItemChange(row.id, 'quantity', e.target.value)}
                    />
                  </div>
                  <div className="admin-field">
                    <label>Precio (Bs.)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className="admin-input"
                      value={row.unit_price}
                      onChange={(e) => handleItemChange(row.id, 'unit_price', e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                    onClick={() => setItems((prev) => prev.filter((x) => x.id !== row.id))}
                  >
                    Quitar
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lay-section">
          <div className="lay-section-head">
            <h4 className="lay-section-title">3. Adelanto / Seña Inicial (Pagos Mixtos)</h4>
            <button type="button" className="admin-btn admin-btn-sm" onClick={handleAddPayment}>
              + Método de Pago
            </button>
          </div>

          <div className="admin-form" style={{ gap: '0.55rem' }}>
            {payments.map((p) => {
              const mType = getMethodType(p.payment_method_id);
              return (
                <div key={p.id} className="lay-payment-row">
                  <div className="admin-field">
                    <label>Método</label>
                    <CustomSelect
                      value={p.payment_method_id}
                      onChange={(val) => handlePaymentChange(p.id, 'payment_method_id', val)}
                      options={(meta.payment_methods || []).map((m) => ({
                        value: String(m.id),
                        label: m.name,
                      }))}
                    />
                  </div>
                  <div className="admin-field">
                    <label>Monto (Bs.)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      className="admin-input"
                      value={p.amount}
                      onChange={(e) => handlePaymentChange(p.id, 'amount', e.target.value)}
                      placeholder="0.00"
                    />
                  </div>
                  <div className="admin-field">
                    <label>{mType === 'gift_card' ? 'Código Gift Card *' : 'Referencia / Comprobante'}</label>
                    <input
                      className="admin-input"
                      value={p.reference_number}
                      onChange={(e) =>
                        handlePaymentChange(
                          p.id,
                          'reference_number',
                          mType === 'gift_card' ? e.target.value.toUpperCase() : e.target.value
                        )
                      }
                      placeholder={mType === 'gift_card' ? 'GC-XXXX-XXXX' : 'Opcional'}
                    />
                  </div>
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                    disabled={payments.length === 1}
                    onClick={() => setPayments((prev) => prev.filter((x) => x.id !== p.id))}
                  >
                    Quitar
                  </button>
                </div>
              );
            })}
          </div>

          <div className="lay-totals-bar">
            <div className="lay-total-card">
              <span>Total Apartado</span>
              <strong>{formatMoney(totalAmount)}</strong>
            </div>
            <div className="lay-total-card">
              <span>Adelanto / Seña</span>
              <strong style={{ color: '#2c663d' }}>{formatMoney(totalAdvance)}</strong>
            </div>
            <div className="lay-total-card is-dark">
              <span>Saldo Pendiente</span>
              <strong>{formatMoney(balanceDue)}</strong>
            </div>
          </div>

          <div className="admin-field">
            <label>Notas / Observaciones</label>
            <textarea
              className="admin-textarea"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Retira el sábado por la tarde..."
            />
          </div>
        </div>
      </form>
    </BaseModal>
  );
}
