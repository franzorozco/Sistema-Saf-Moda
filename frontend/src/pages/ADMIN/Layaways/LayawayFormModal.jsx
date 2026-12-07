import { useEffect, useMemo, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { layawayService } from '../../../services/admin/layawayService';

function futureDate(days = 15) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export default function LayawayFormModal({ isOpen, meta, onClose, onCreated }) {
  const [branchId, setBranchId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [sellerId, setSellerId] = useState('');
  const [expiresAt, setExpiresAt] = useState(futureDate(15));
  const [discountTotal, setDiscountTotal] = useState('0');
  const [notes, setNotes] = useState('');

  const [catalog, setCatalog] = useState([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [selectedVariantId, setSelectedVariantId] = useState('');
  const [addQty, setAddQty] = useState('1');
  const [cart, setCart] = useState([]);
  const [payments, setPayments] = useState([]);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const branches = meta.branches || [];
  const paymentMethods = meta.payment_methods || [];

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setCart([]);
    setSelectedVariantId('');
    setAddQty('1');
    setCustomerId(meta.customers?.[0]?.id ? String(meta.customers[0].id) : '');
    setSellerId('');
    setExpiresAt(futureDate(15));
    setDiscountTotal('0');
    setNotes('');

    const defBranch = branches.find((b) => b.is_main) || branches[0];
    setBranchId(defBranch ? String(defBranch.id) : '');
    setWarehouseId(defBranch?.warehouses?.[0]?.id ? String(defBranch.warehouses[0].id) : '');

    const defPm = paymentMethods[0];
    setPayments([
      {
        id: `p-${Date.now()}`,
        payment_method_id: defPm ? String(defPm.id) : '',
        amount: '',
        reference_number: '',
      },
    ]);
  }, [isOpen, branches, paymentMethods, meta.customers]);

  useEffect(() => {
    if (!isOpen || !warehouseId) {
      setCatalog([]);
      return;
    }
    setLoadingCatalog(true);
    layawayService
      .getCatalog(warehouseId)
      .then((res) => {
        setCatalog(res.data || []);
        setSelectedVariantId('');
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoadingCatalog(false));
  }, [isOpen, warehouseId]);

  const selectedBranch = useMemo(
    () => branches.find((b) => String(b.id) === String(branchId)) || null,
    [branches, branchId]
  );

  const handleBranchChange = (nextId) => {
    setBranchId(nextId);
    const br = branches.find((b) => String(b.id) === String(nextId));
    setWarehouseId(br?.warehouses?.[0]?.id ? String(br.warehouses[0].id) : '');
    setCart([]);
  };

  const handleAddItem = () => {
    if (!selectedVariantId) return;
    const prod = catalog.find((c) => String(c.variant_id) === String(selectedVariantId));
    if (!prod) return;
    const qty = Math.max(1, Number(addQty || 1));

    setCart((prev) => {
      const existing = prev.find((i) => i.variant_id === prod.variant_id);
      if (existing) {
        return prev.map((i) =>
          i.variant_id === prod.variant_id
            ? { ...i, quantity: Math.min(prod.available, i.quantity + qty) }
            : i
        );
      }
      return [
        ...prev,
        {
          variant_id: prod.variant_id,
          sku: prod.sku,
          product_name: prod.product_name,
          variant_label: prod.variant_label,
          available: prod.available,
          quantity: Math.min(prod.available, qty),
          unit_price: prod.base_price,
        },
      ];
    });
    setSelectedVariantId('');
    setAddQty('1');
  };

  const subtotal = useMemo(
    () => cart.reduce((acc, it) => acc + it.quantity * it.unit_price, 0),
    [cart]
  );

  const totalAmount = useMemo(
    () => Math.max(0, subtotal - Math.max(0, Number(discountTotal || 0))),
    [subtotal, discountTotal]
  );

  const paidAmount = useMemo(
    () => payments.reduce((acc, p) => acc + Math.max(0, Number(p.amount || 0)), 0),
    [payments]
  );

  const balanceDue = Math.max(0, totalAmount - paidAmount);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving || cart.length === 0) return;

    const validPayments = payments
      .filter((p) => p.payment_method_id && Number(p.amount) > 0)
      .map((p) => ({
        payment_method_id: Number(p.payment_method_id),
        amount: Number(p.amount),
        reference_number: p.reference_number.trim() || null,
      }));

    if (validPayments.length === 0) {
      setError('Ingresa el adelanto inicial para apartar las prendas.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const res = await layawayService.createLayaway({
        branch_id: branchId ? Number(branchId) : null,
        warehouse_id: Number(warehouseId),
        customer_id: Number(customerId),
        seller_employee_id: sellerId ? Number(sellerId) : null,
        expires_at: expiresAt || null,
        discount_total: Math.max(0, Number(discountTotal || 0)),
        notes: notes.trim() || null,
        items: cart.map((it) => ({
          variant_id: it.variant_id,
          quantity: it.quantity,
          unit_price: it.unit_price,
        })),
        payments: validPayments,
      });
      onCreated(res.data);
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
      eyebrow="Nueva reserva"
      title="Crear Apartado con Adelanto"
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
            disabled={saving || cart.length === 0 || !customerId}
          >
            {saving ? 'Reservando...' : 'Confirmar Apartado'}
          </button>
        </>
      }
    >
      <form id="layaway-form" className="admin-form" onSubmit={handleSubmit}>
        {error && <div className="admin-alert">{error}</div>}

        <section className="lw-form-block">
          <h3 className="lw-section-title">1. Sucursal, Cliente y Plazo</h3>
          <div className="admin-form-grid">
            <div className="admin-field">
              <label>Sucursal *</label>
              <CustomSelect
                value={branchId}
                onChange={handleBranchChange}
                options={branches.map((b) => ({
                  value: String(b.id),
                  label: `${b.name} (${b.code})`,
                }))}
              />
            </div>
            <div className="admin-field">
              <label>Almacén *</label>
              <CustomSelect
                value={warehouseId}
                onChange={(val) => {
                  setWarehouseId(val);
                  setCart([]);
                }}
                options={(selectedBranch?.warehouses || []).map((w) => ({
                  value: String(w.id),
                  label: `${w.name} (${w.code})`,
                }))}
              />
            </div>
            <div className="admin-field">
              <label>Cliente (Obligatorio) *</label>
              <CustomSelect
                value={customerId}
                onChange={setCustomerId}
                placeholder="Seleccionar cliente..."
                options={(meta.customers || []).map((c) => ({
                  value: String(c.id),
                  label: `${c.full_name}${c.phone ? ` · ${c.phone}` : ''}`,
                }))}
              />
            </div>
            <div className="admin-field">
              <label>Vendedor (opcional)</label>
              <CustomSelect
                value={sellerId}
                onChange={setSellerId}
                options={[
                  { value: '', label: 'Sin vendedor asignado' },
                  ...(meta.employees || []).map((e) => ({
                    value: String(e.id),
                    label: e.full_name,
                  })),
                ]}
              />
            </div>
            <div className="admin-field">
              <label>Fecha Límite / Vencimiento *</label>
              <input
                type="date"
                className="admin-input"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                required
              />
            </div>
            <div className="admin-field">
              <label>Descuento (Bs.)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                className="admin-input"
                value={discountTotal}
                onChange={(e) => setDiscountTotal(e.target.value)}
              />
            </div>
            <div className="admin-field admin-field-full">
              <label>Notas</label>
              <input
                className="admin-input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Acuerdos de retiro, tallas reservadas..."
              />
            </div>
          </div>
        </section>

        <section className="lw-form-block">
          <h3 className="lw-section-title">2. Prendas a Reservar (Se bloquea Stock Reservado)</h3>
          <div className="lw-cart-add-row">
            <div className="admin-field">
              <label>Prenda con stock disponible</label>
              <CustomSelect
                value={selectedVariantId}
                onChange={setSelectedVariantId}
                loading={loadingCatalog}
                placeholder="Seleccionar variante..."
                options={catalog.map((c) => ({
                  value: String(c.variant_id),
                  label: `${c.sku} — ${c.product_name} (${c.variant_label}) · Disp: ${c.available} · Bs. ${c.base_price.toFixed(2)}`,
                }))}
              />
            </div>
            <div className="admin-field">
              <label>Cant.</label>
              <input
                type="number"
                min="1"
                className="admin-input"
                value={addQty}
                onChange={(e) => setAddQty(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              disabled={!selectedVariantId}
              onClick={handleAddItem}
            >
              + Agregar
            </button>
          </div>

          {cart.length > 0 && (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Prenda</th>
                    <th>Cant.</th>
                    <th>Precio (Bs.)</th>
                    <th>Total</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {cart.map((it) => (
                    <tr key={it.variant_id}>
                      <td>
                        <strong>{it.product_name}</strong>
                        <span className="admin-subtext">
                          {it.sku} · {it.variant_label}
                        </span>
                      </td>
                      <td>{it.quantity}</td>
                      <td>Bs. {Number(it.unit_price).toFixed(2)}</td>
                      <td className="admin-price-cell">
                        Bs. {(it.quantity * it.unit_price).toFixed(2)}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                          onClick={() =>
                            setCart((prev) => prev.filter((x) => x.variant_id !== it.variant_id))
                          }
                        >
                          Quitar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="lw-form-block">
          <div className="lw-section-head">
            <h3 className="lw-section-title">
              3. Adelanto Inicial (Total: Bs. {totalAmount.toFixed(2)} · Saldo: Bs. {balanceDue.toFixed(2)})
            </h3>
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              onClick={() =>
                setPayments((prev) => [
                  ...prev,
                  {
                    id: `p-${Date.now()}`,
                    payment_method_id: paymentMethods[0]?.id ? String(paymentMethods[0].id) : '',
                    amount: '',
                    reference_number: '',
                  },
                ])
              }
            >
              + Dividir Adelanto
            </button>
          </div>

          {payments.map((p) => (
            <div key={p.id} className="lw-pay-row">
              <CustomSelect
                value={p.payment_method_id}
                onChange={(val) =>
                  setPayments((prev) =>
                    prev.map((x) => (x.id === p.id ? { ...x, payment_method_id: val } : x))
                  )
                }
                options={paymentMethods.map((pm) => ({
                  value: String(pm.id),
                  label: pm.name,
                }))}
              />
              <input
                type="number"
                step="0.01"
                min="0"
                className="admin-input"
                placeholder="Adelanto Bs."
                value={p.amount}
                onChange={(e) =>
                  setPayments((prev) =>
                    prev.map((x) => (x.id === p.id ? { ...x, amount: e.target.value } : x))
                  )
                }
              />
              <input
                className="admin-input"
                placeholder="Referencia / Comprobante"
                value={p.reference_number}
                onChange={(e) =>
                  setPayments((prev) =>
                    prev.map((x) => (x.id === p.id ? { ...x, reference_number: e.target.value } : x))
                  )
                }
              />
              <button
                type="button"
                className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                disabled={payments.length === 1}
                onClick={() =>
                  setPayments((prev) => prev.filter((x) => x.id !== p.id))
                }
              >
                Quitar
              </button>
            </div>
          ))}
        </section>
      </form>
    </BaseModal>
  );
}
