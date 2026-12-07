import { useEffect, useMemo, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { salesService } from '../../../services/admin/salesService';

export default function SaleReturnModal({ saleId, onClose, onReturned }) {
  const [sale, setSale] = useState(null);
  const [loading, setLoading] = useState(false);
  const [lines, setLines] = useState([]);
  const [returnType, setReturnType] = useState('refund');
  const [refundMethod, setRefundMethod] = useState('cash');
  const [reason, setReason] = useState('');
  const [issueCreditNote, setIssueCreditNote] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!saleId) return;
    setLoading(true);
    setError('');
    setReturnType('refund');
    setRefundMethod('cash');
    setReason('');
    setIssueCreditNote(false);

    salesService
      .getById(saleId)
      .then((res) => {
        const detail = res.data;
        setSale(detail);
        setIssueCreditNote((detail.invoices || []).some((inv) => inv.status === 'issued' && inv.document_type === 'invoice'));
        setLines(
          (detail.items || [])
            .filter((it) => it.returnable_qty > 0)
            .map((it) => ({
              sale_item_id: it.id,
              sku: it.sku,
              product_name: it.product_name,
              variant_label: it.variant_label,
              max_qty: it.returnable_qty,
              unit_net: it.quantity > 0 ? it.line_total / it.quantity : it.unit_price,
              quantity: 0,
              item_condition: 'resellable',
            }))
        );
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [saleId]);

  const updateLine = (saleItemId, key, val) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.sale_item_id !== saleItemId) return l;
        if (key === 'quantity') {
          const parsed = Math.max(0, Math.min(l.max_qty, Number(val || 0)));
          return { ...l, quantity: parsed };
        }
        return { ...l, [key]: val };
      })
    );
  };

  const selectedLines = useMemo(() => lines.filter((l) => l.quantity > 0), [lines]);
  const totalRefund = useMemo(
    () => selectedLines.reduce((acc, l) => acc + l.quantity * l.unit_net, 0),
    [selectedLines]
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!sale || selectedLines.length === 0 || saving) return;
    setSaving(true);
    setError('');
    try {
      await salesService.createReturn(sale.id, {
        return_type: returnType,
        refund_method: refundMethod,
        reason: reason.trim(),
        issue_credit_note: issueCreditNote,
        items: selectedLines.map((l) => ({
          sale_item_id: l.sale_item_id,
          quantity: l.quantity,
          item_condition: l.item_condition,
        })),
      });
      onReturned();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <BaseModal
      isOpen={!!saleId}
      onClose={onClose}
      eyebrow={sale?.sale_number || 'Devolución'}
      title="Registrar Devolución o Cambio"
      size="xl"
      footer={
        <>
          <button type="button" className="admin-btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button
            type="submit"
            form="sale-return-form"
            className="admin-btn admin-btn-primary"
            disabled={saving || selectedLines.length === 0}
          >
            {saving
              ? 'Procesando...'
              : `Confirmar Devolución (Bs. ${totalRefund.toFixed(2)})`}
          </button>
        </>
      }
    >
      {loading ? (
        <div className="sl-skeleton-row" />
      ) : (
        <form id="sale-return-form" className="admin-form" onSubmit={handleSubmit}>
          {error && <div className="admin-alert">{error}</div>}

          <div className="sl-form-block">
            <div className="sl-section-head">
              <h3 className="sl-section-title">1. Selecciona las prendas a devolver</h3>
              <span className="admin-subtext">
                Las prendas en estado &quot;Reingresable&quot; vuelven automáticamente al stock del almacén.
              </span>
            </div>

            {lines.length === 0 ? (
              <p className="admin-empty">Todas las prendas de esta venta ya fueron devueltas.</p>
            ) : (
              lines.map((l) => (
                <div key={l.sale_item_id} className="sl-return-item-row">
                  <div>
                    <strong>{l.product_name}</strong>
                    <span className="admin-subtext">
                      {l.sku} · {l.variant_label} · Disp. para devolver: {l.max_qty} u.
                    </span>
                  </div>
                  <div className="admin-field">
                    <label>Cant.</label>
                    <input
                      type="number"
                      min="0"
                      max={l.max_qty}
                      className="admin-input"
                      value={l.quantity}
                      onChange={(e) => updateLine(l.sale_item_id, 'quantity', e.target.value)}
                    />
                  </div>
                  <div className="admin-field">
                    <label>Condición</label>
                    <CustomSelect
                      value={l.item_condition}
                      onChange={(val) => updateLine(l.sale_item_id, 'item_condition', val)}
                      options={[
                        { value: 'resellable', label: 'Reingresable (+Stock)' },
                        { value: 'damaged', label: 'Dañada (Sin reingreso)' },
                        { value: 'defective', label: 'Defectuosa (Sin reingreso)' },
                      ]}
                    />
                  </div>
                  <div className="admin-price-cell">
                    Bs. {(l.quantity * l.unit_net).toFixed(2)}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="sl-form-block">
            <h3 className="sl-section-title">2. Tipo de Devolución y Reembolso</h3>
            <div className="admin-form-grid">
              <div className="admin-field">
                <label>Tipo de Operación *</label>
                <CustomSelect
                  value={returnType}
                  onChange={(val) => {
                    setReturnType(val);
                    if (val === 'store_credit') setRefundMethod('store_credit');
                  }}
                  options={[
                    { value: 'refund', label: 'Reembolso de Dinero' },
                    { value: 'store_credit', label: 'Abono a Crédito en Tienda' },
                    { value: 'exchange', label: 'Cambio de Prenda / Talla' },
                  ]}
                />
              </div>
              <div className="admin-field">
                <label>Método de Reembolso *</label>
                <CustomSelect
                  value={refundMethod}
                  onChange={setRefundMethod}
                  options={[
                    { value: 'cash', label: 'Efectivo' },
                    { value: 'qr_transfer', label: 'QR / Transferencia' },
                    { value: 'card', label: 'Tarjeta' },
                    {
                      value: 'store_credit',
                      label: sale?.customer_id
                        ? 'Crédito en Tienda (Saldo del cliente)'
                        : 'Crédito en Tienda (Requiere cliente registrado)',
                    },
                  ]}
                />
              </div>
              <div className="admin-field admin-field-full">
                <label>Motivo de la Devolución *</label>
                <input
                  className="admin-input"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Ej. Cambio de talla M a L, prenda con falla de costura..."
                  required
                />
              </div>
            </div>

            <label className="admin-checkbox-row">
              <input
                type="checkbox"
                checked={issueCreditNote}
                onChange={(e) => setIssueCreditNote(e.target.checked)}
              />
              Emitir Nota de Crédito (NC) automáticamente en el módulo de comprobantes
            </label>
          </div>
        </form>
      )}
    </BaseModal>
  );
}
