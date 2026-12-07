import { useEffect, useMemo, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { salesService } from '../../../services/admin/salesService';

export default function AdminSaleFormModal({ isOpen, meta, onClose, onCreated }) {
  const [branchId, setBranchId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [saleChannel, setSaleChannel] = useState('whatsapp');
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerTaxId, setCustomerTaxId] = useState('');
  const [sellerId, setSellerId] = useState('');
  const [issueDocType, setIssueDocType] = useState('receipt');
  const [globalDiscount, setGlobalDiscount] = useState('0');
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
  const activePaymentMethods = useMemo(
    () => (meta.payment_methods || []).filter((pm) => pm.is_active),
    [meta.payment_methods]
  );

  // Inicializar al abrir
  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setCart([]);
    setSelectedVariantId('');
    setAddQty('1');
    setCustomerId('');
    setCustomerName('');
    setCustomerTaxId('');
    setSellerId('');
    setSaleChannel('whatsapp');
    setIssueDocType('receipt');
    setGlobalDiscount('0');
    setNotes('');

    const defaultBranch = branches.find((b) => b.is_main) || branches[0];
    const bId = defaultBranch ? String(defaultBranch.id) : '';
    const defaultWh = defaultBranch?.warehouses?.[0];
    setBranchId(bId);
    setWarehouseId(defaultWh ? String(defaultWh.id) : '');

    const defaultMethod = activePaymentMethods[0];
    setPayments([
      {
        id: `p-${Date.now()}`,
        payment_method_id: defaultMethod ? String(defaultMethod.id) : '',
        amount: '',
        reference_number: '',
      },
    ]);
  }, [isOpen, branches, activePaymentMethods]);

  // Cargar catálogo disponible cuando cambia el almacén
  useEffect(() => {
    if (!isOpen || !warehouseId) {
      setCatalog([]);
      return;
    }
    setLoadingCatalog(true);
    salesService
      .getWarehouseCatalog(warehouseId)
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

  const handleBranchChange = (nextBranchId) => {
    setBranchId(nextBranchId);
    const br = branches.find((b) => String(b.id) === String(nextBranchId));
    const firstWh = br?.warehouses?.[0];
    setWarehouseId(firstWh ? String(firstWh.id) : '');
    setCart([]);
  };

  const handleCustomerChange = (nextCustId) => {
    setCustomerId(nextCustId);
    const cust = (meta.customers || []).find((c) => String(c.id) === String(nextCustId));
    if (cust) {
      setCustomerName(cust.full_name || '');
      setCustomerTaxId(cust.document_number || '');
    }
  };

  const handleAddToCart = () => {
    if (!selectedVariantId) return;
    const prod = catalog.find((c) => String(c.variant_id) === String(selectedVariantId));
    if (!prod) return;
    const qty = Math.max(1, Number(addQty || 1));

    setCart((prev) => {
      const existing = prev.find((i) => i.variant_id === prod.variant_id);
      if (existing) {
        const nextQty = Math.min(prod.available, existing.quantity + qty);
        return prev.map((i) =>
          i.variant_id === prod.variant_id ? { ...i, quantity: nextQty } : i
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
          discount_amount: 0,
        },
      ];
    });
    setSelectedVariantId('');
    setAddQty('1');
  };

  const updateCartItem = (variantId, key, val) => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.variant_id !== variantId) return item;
        if (key === 'quantity') {
          const parsed = Math.max(1, Math.min(item.available, Number(val || 1)));
          return { ...item, quantity: parsed };
        }
        return { ...item, [key]: Math.max(0, Number(val || 0)) };
      })
    );
  };

  const removeCartItem = (variantId) => {
    setCart((prev) => prev.filter((item) => item.variant_id !== variantId));
  };

  const subtotal = useMemo(
    () => cart.reduce((acc, it) => acc + it.quantity * it.unit_price, 0),
    [cart]
  );

  const itemDiscounts = useMemo(
    () => cart.reduce((acc, it) => acc + Number(it.discount_amount || 0), 0),
    [cart]
  );

  const totalAmount = useMemo(
    () => Math.max(0, subtotal - itemDiscounts - Math.max(0, Number(globalDiscount || 0))),
    [subtotal, itemDiscounts, globalDiscount]
  );

  const totalPaid = useMemo(
    () => payments.reduce((acc, p) => acc + Math.max(0, Number(p.amount || 0)), 0),
    [payments]
  );

  const addPaymentRow = () => {
    const def = activePaymentMethods[0];
    const remaining = Math.max(0, totalAmount - totalPaid);
    setPayments((prev) => [
      ...prev,
      {
        id: `p-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        payment_method_id: def ? String(def.id) : '',
        amount: remaining > 0 ? remaining.toFixed(2) : '',
        reference_number: '',
      },
    ]);
  };

  const updatePaymentRow = (id, key, val) => {
    setPayments((prev) => prev.map((p) => (p.id === id ? { ...p, [key]: val } : p)));
  };

  const removePaymentRow = (id) => {
    setPayments((prev) => (prev.length > 1 ? prev.filter((p) => p.id !== id) : prev));
  };

  const handleExactFill = () => {
    if (payments.length === 0) return;
    setPayments((prev) =>
      prev.map((p, idx) => (idx === 0 ? { ...p, amount: totalAmount.toFixed(2) } : p))
    );
  };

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
      setError('Ingresa al menos un pago válido.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const res = await salesService.create({
        branch_id: branchId ? Number(branchId) : null,
        warehouse_id: Number(warehouseId),
        sale_channel: saleChannel,
        customer_id: customerId ? Number(customerId) : null,
        customer_name_snapshot: customerName.trim() || 'SIN NOMBRE',
        customer_tax_id_snapshot: customerTaxId.trim() || null,
        seller_employee_id: sellerId ? Number(sellerId) : null,
        discount_total: Math.max(0, Number(globalDiscount || 0)),
        issue_document_type: issueDocType,
        notes: notes.trim() || null,
        items: cart.map((it) => ({
          variant_id: it.variant_id,
          quantity: it.quantity,
          unit_price: it.unit_price,
          discount_amount: Number(it.discount_amount || 0),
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
      eyebrow="Registro administrativo"
      title="Nueva Venta Administrativa"
      size="xl"
      footer={
        <>
          <button type="button" className="admin-btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button
            type="submit"
            form="admin-sale-form"
            className="admin-btn admin-btn-primary"
            disabled={saving || cart.length === 0}
          >
            {saving ? 'Registrando...' : `Confirmar Venta (Bs. ${totalAmount.toFixed(2)})`}
          </button>
        </>
      }
    >
      <form id="admin-sale-form" className="admin-form" onSubmit={handleSubmit}>
        {error && <div className="admin-alert">{error}</div>}

        {/* 1. Sucursal, Almacén, Canal y Cliente */}
        <section className="sl-form-block">
          <h3 className="sl-section-title">1. Origen, Canal y Cliente</h3>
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
              <label>Almacén de Despacho *</label>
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
              <label>Canal de Venta *</label>
              <CustomSelect
                value={saleChannel}
                onChange={setSaleChannel}
                options={
                  meta.channels?.length
                    ? meta.channels
                    : [
                        { value: 'whatsapp', label: 'WhatsApp' },
                        { value: 'online', label: 'Tienda Online' },
                        { value: 'pos', label: 'Punto de Venta (POS)' },
                        { value: 'marketplace', label: 'Marketplace' },
                      ]
                }
              />
            </div>
            <div className="admin-field">
              <label>Vendedor (opcional)</label>
              <CustomSelect
                value={sellerId}
                onChange={setSellerId}
                options={[
                  { value: '', label: 'Sin vendedor específico' },
                  ...(meta.employees || []).map((e) => ({
                    value: String(e.id),
                    label: e.full_name,
                  })),
                ]}
              />
            </div>
            <div className="admin-field">
              <label>Cliente Registrado (opcional)</label>
              <CustomSelect
                value={customerId}
                onChange={handleCustomerChange}
                options={[
                  { value: '', label: 'Cliente eventual / Sin registro' },
                  ...(meta.customers || []).map((c) => ({
                    value: String(c.id),
                    label: `${c.full_name}${c.document_number ? ` · ${c.document_number}` : ''}`,
                  })),
                ]}
              />
            </div>
            <div className="admin-field">
              <label>Comprobante Automático</label>
              <CustomSelect
                value={issueDocType}
                onChange={setIssueDocType}
                options={[
                  { value: 'receipt', label: 'Emitir Recibo (REC)' },
                  { value: 'invoice', label: 'Emitir Factura (FAC)' },
                  { value: 'none', label: 'No emitir todavía' },
                ]}
              />
            </div>
            <div className="admin-field">
              <label>Nombre / Razón Social</label>
              <input
                className="admin-input"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="SIN NOMBRE"
              />
            </div>
            <div className="admin-field">
              <label>NIT / CI</label>
              <input
                className="admin-input"
                value={customerTaxId}
                onChange={(e) => setCustomerTaxId(e.target.value)}
                placeholder="NIT o Carnet"
              />
            </div>
          </div>
        </section>

        {/* 2. Prendas con stock disponible */}
        <section className="sl-form-block">
          <h3 className="sl-section-title">2. Prendas a Vender (Stock Disponible)</h3>
          <div className="sl-cart-add-row">
            <div className="admin-field">
              <label>Seleccionar Prenda / Variante</label>
              <CustomSelect
                value={selectedVariantId}
                onChange={setSelectedVariantId}
                loading={loadingCatalog}
                placeholder={
                  catalog.length === 0
                    ? 'Sin stock disponible en este almacén'
                    : 'Buscar variante con stock...'
                }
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
              onClick={handleAddToCart}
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
                    <th>Desc. Línea</th>
                    <th>Subtotal</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {cart.map((it) => (
                    <tr key={it.variant_id}>
                      <td>
                        <strong>{it.product_name}</strong>
                        <span className="admin-subtext">
                          {it.sku} · {it.variant_label} (Máx. {it.available})
                        </span>
                      </td>
                      <td>
                        <input
                          type="number"
                          min="1"
                          max={it.available}
                          className="admin-input"
                          value={it.quantity}
                          onChange={(e) => updateCartItem(it.variant_id, 'quantity', e.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          className="admin-input"
                          value={it.unit_price}
                          onChange={(e) => updateCartItem(it.variant_id, 'unit_price', e.target.value)}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          className="admin-input"
                          value={it.discount_amount}
                          onChange={(e) =>
                            updateCartItem(it.variant_id, 'discount_amount', e.target.value)
                          }
                        />
                      </td>
                      <td className="admin-price-cell">
                        Bs. {Math.max(0, it.quantity * it.unit_price - it.discount_amount).toFixed(2)}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                          onClick={() => removeCartItem(it.variant_id)}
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

          <div className="admin-form-grid">
            <div className="admin-field">
              <label>Descuento Global Adicional (Bs.)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                className="admin-input"
                value={globalDiscount}
                onChange={(e) => setGlobalDiscount(e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label>Notas de la Venta</label>
              <input
                className="admin-input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ej. Envío delivery pagado por QR..."
              />
            </div>
          </div>
        </section>

        {/* 3. Pagos Múltiples */}
        <section className="sl-form-block">
          <div className="sl-section-head">
            <h3 className="sl-section-title">3. Pagos Recibidos (Total: Bs. {totalAmount.toFixed(2)})</h3>
            <div className="admin-actions-row">
              <button type="button" className="admin-btn admin-btn-sm" onClick={handleExactFill}>
                Pago Exacto
              </button>
              <button type="button" className="admin-btn admin-btn-sm" onClick={addPaymentRow}>
                + Dividir Pago
              </button>
            </div>
          </div>

          {payments.map((p) => (
            <div key={p.id} className="sl-pay-row">
              <CustomSelect
                value={p.payment_method_id}
                onChange={(val) => updatePaymentRow(p.id, 'payment_method_id', val)}
                options={activePaymentMethods.map((pm) => ({
                  value: String(pm.id),
                  label: pm.name,
                }))}
              />
              <input
                type="number"
                step="0.01"
                min="0"
                className="admin-input"
                placeholder="Monto Bs."
                value={p.amount}
                onChange={(e) => updatePaymentRow(p.id, 'amount', e.target.value)}
              />
              <input
                className="admin-input"
                placeholder="Nº Referencia / Comprobante"
                value={p.reference_number}
                onChange={(e) => updatePaymentRow(p.id, 'reference_number', e.target.value)}
              />
              <button
                type="button"
                className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                disabled={payments.length === 1}
                onClick={() => removePaymentRow(p.id)}
              >
                Quitar
              </button>
            </div>
          ))}

          <div className="sl-totals-summary">
            <div className="sl-total-line">
              <span>Total a Cobrar</span>
              <strong>Bs. {totalAmount.toFixed(2)}</strong>
            </div>
            <div className="sl-total-line">
              <span>Total Ingresado</span>
              <strong>Bs. {totalPaid.toFixed(2)}</strong>
            </div>
            <div className="sl-total-line is-grand">
              <span>{totalPaid >= totalAmount ? 'Cambio' : 'Faltante'}</span>
              <span>Bs. {Math.abs(totalPaid - totalAmount).toFixed(2)}</span>
            </div>
          </div>
        </section>
      </form>
    </BaseModal>
  );
}
