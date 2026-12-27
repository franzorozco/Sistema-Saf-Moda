import { useEffect, useMemo, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { saleService } from '../../../services/admin/saleService';
import { formatMoney } from './saleHelpers';

export default function SaleReturnModal({ isOpen, sale, onClose, onCreated }) {
  const [returnType, setReturnType] = useState('refund');
  const [refundMethod, setRefundMethod] = useState('cash');
  const [reason, setReason] = useState('');
  const [draftRows, setDraftRows] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const returnableItems = useMemo(
    () => (sale?.items || []).filter((it) => Number(it.quantity_returnable) > 0),
    [sale]
  );

  useEffect(() => {
    if (!isOpen || !sale) return;
    setError('');
    setReturnType('refund');
    setRefundMethod(sale.customer_id ? 'store_credit' : 'cash');
    setReason('');

    const initial = {};
    (sale.items || []).forEach((it) => {
      initial[it.id] = {
        selected: false,
        quantity: 1,
        item_condition: 'resellable',
        restocked: true,
      };
    });
    setDraftRows(initial);
  }, [isOpen, sale]);

  const updateRow = (itemId, patch) => {
    setDraftRows((prev) => {
      const current = prev[itemId] || {
        selected: false,
        quantity: 1,
        item_condition: 'resellable',
        restocked: true,
      };
      const next = { ...current, ...patch };
      if (next.item_condition !== 'resellable') {
        next.restocked = false;
      }
      return { ...prev, [itemId]: next };
    });
  };

  const estimatedTotal = useMemo(() => {
    return returnableItems.reduce((acc, it) => {
      const row = draftRows[it.id];
      if (!row?.selected) return acc;
      const unitEff = it.quantity > 0 ? it.line_total / it.quantity : it.unit_price;
      const qty = Math.min(Number(row.quantity || 1), Number(it.quantity_returnable));
      return acc + unitEff * qty;
    }, 0);
  }, [returnableItems, draftRows]);

  const selectedCount = useMemo(
    () => returnableItems.filter((it) => draftRows[it.id]?.selected).length,
    [returnableItems, draftRows]
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!sale) return;

    const itemsPayload = returnableItems
      .filter((it) => draftRows[it.id]?.selected)
      .map((it) => {
        const row = draftRows[it.id];
        return {
          sale_item_id: it.id,
          quantity: Math.max(1, Math.min(Number(row.quantity || 1), it.quantity_returnable)),
          item_condition: row.item_condition,
          restocked: row.item_condition === 'resellable' ? Boolean(row.restocked) : false,
        };
      });

    if (itemsPayload.length === 0) {
      setError('Selecciona al menos una prenda para devolver o cambiar.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const res = await saleService.createReturn(sale.id, {
        return_type: returnType,
        refund_method: refundMethod,
        reason: reason.trim() || null,
        items: itemsPayload,
      });
      onCreated?.(res.data);
      onClose();
    } catch (err) {
      setError(err.message || 'No se pudo registrar la devolución.');
    } finally {
      setSaving(false);
    }
  };

  const methodOptions = [
    { value: 'cash', label: 'Efectivo' },
    { value: 'qr_transfer', label: 'QR / Transferencia' },
    { value: 'card', label: 'Tarjeta' },
    ...(sale?.customer_id ? [{ value: 'store_credit', label: 'Crédito en tienda (cliente)' }] : []),
  ];

  return (
    <BaseModal
      isOpen={Boolean(isOpen && sale)}
      onClose={onClose}
      eyebrow={sale ? `Devolución / Cambio · ${sale.sale_number}` : 'Devolución'}
      title="Registrar devolución o cambio de prenda"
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
            disabled={saving || selectedCount === 0}
          >
            {saving ? 'Procesando...' : `Confirmar (${formatMoney(estimatedTotal)})`}
          </button>
        </>
      }
    >
      <form id="sale-return-form" className="admin-form" onSubmit={handleSubmit}>
        {error && <div className="admin-alert">{error}</div>}

        <div className="sal-section">
          <div className="sal-section-head">
            <h4 className="sal-section-title">1. Tipo y Método de Reembolso</h4>
            <span className="sal-section-hint">
              Cliente: <strong>{sale?.customer_name_snapshot || 'SIN NOMBRE'}</strong>
            </span>
          </div>

          <div className="admin-form-grid">
            <div className="admin-field">
              <label>Tipo de operación *</label>
              <CustomSelect
                value={returnType}
                onChange={setReturnType}
                options={[
                  { value: 'refund', label: 'Reembolso' },
                  { value: 'exchange', label: 'Cambio de talla / prenda' },
                  { value: 'store_credit', label: 'Crédito en tienda' },
                ]}
              />
            </div>

            <div className="admin-field">
              <label>Método de devolución *</label>
              <CustomSelect
                value={refundMethod}
                onChange={setRefundMethod}
                options={methodOptions}
              />
            </div>
          </div>

          {!sale?.customer_id && (
            <span className="sal-section-hint">
              Nota: Esta venta fue registrada sin cuenta de cliente, por lo que no permite reembolso a Crédito en Tienda.
            </span>
          )}
        </div>

        <div className="sal-section">
          <div className="sal-section-head">
            <h4 className="sal-section-title">2. Selecciona las Prendas a Devolver</h4>
            <span className="sal-section-hint">
              Las prendas en condición &ldquo;Reventa&rdquo; pueden reingresarse automáticamente al almacén.
            </span>
          </div>

          {returnableItems.length === 0 ? (
            <p className="admin-empty">Todas las prendas de esta venta ya fueron devueltas.</p>
          ) : (
            <div className="admin-form" style={{ gap: '0.55rem' }}>
              {returnableItems.map((it) => {
                const row = draftRows[it.id] || {
                  selected: false,
                  quantity: 1,
                  item_condition: 'resellable',
                  restocked: true,
                };
                return (
                  <div
                    key={it.id}
                    className={`sal-return-item-row ${row.selected ? 'is-selected' : ''}`}
                  >
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={row.selected}
                        onChange={(e) => updateRow(it.id, { selected: e.target.checked })}
                      />
                      <div>
                        <strong style={{ display: 'block', fontSize: '0.86rem' }}>{it.product_name}</strong>
                        <span className="admin-subtext">
                          {it.sku} · {it.variant_label} · Disp. devolver: {it.quantity_returnable}
                        </span>
                      </div>
                    </label>

                    <div className="admin-field">
                      <label>Cant.</label>
                      <input
                        type="number"
                        min="1"
                        max={it.quantity_returnable}
                        className="admin-input admin-input-sm"
                        disabled={!row.selected}
                        value={row.quantity}
                        onChange={(e) => updateRow(it.id, { quantity: e.target.value })}
                      />
                    </div>

                    <div className="admin-field">
                      <label>Condición</label>
                      <CustomSelect
                        disabled={!row.selected}
                        value={row.item_condition}
                        onChange={(val) => updateRow(it.id, { item_condition: val })}
                        options={[
                          { value: 'resellable', label: 'Reventa (OK)' },
                          { value: 'damaged', label: 'Dañado' },
                          { value: 'defective', label: 'Defectuoso' },
                        ]}
                      />
                    </div>

                    <label className="admin-checkbox-row" style={{ fontSize: '0.8rem' }}>
                      <input
                        type="checkbox"
                        disabled={!row.selected || row.item_condition !== 'resellable'}
                        checked={row.item_condition === 'resellable' ? row.restocked : false}
                        onChange={(e) => updateRow(it.id, { restocked: e.target.checked })}
                      />
                      Reingresar stock
                    </label>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="sal-section">
          <div className="admin-field">
            <label>Motivo / Observaciones</label>
            <textarea
              className="admin-textarea"
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ej. Cambio de talla M por L, falla en costura..."
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="admin-subtext">{selectedCount} línea(s) seleccionada(s)</span>
            <div style={{ textAlign: 'right' }}>
              <span className="admin-subtext">Total a reembolsar</span>
              <strong style={{ fontSize: '1.25rem', fontFamily: 'Georgia, serif' }}>
                {formatMoney(estimatedTotal)}
              </strong>
            </div>
          </div>
        </div>
      </form>
    </BaseModal>
  );
}
