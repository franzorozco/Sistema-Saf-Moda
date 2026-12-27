import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import { useSettings } from '../../../context/SettingsContext';
import { saleService } from '../../../services/admin/saleService';
import {
  DOCUMENT_TYPE_LABELS,
  formatDateTime,
  formatMoney,
  INVOICE_STATUS_LABELS,
  ITEM_CONDITION_LABELS,
  REFUND_METHOD_LABELS,
  RETURN_TYPE_LABELS,
  SALE_CHANNEL_LABELS,
  SALE_STATUS_LABELS,
} from './saleHelpers';

export default function SaleDetailModal({
  saleId,
  initialTab = 'detail',
  onClose,
  onMutated,
  onOpenInvoiceModal,
  onOpenReturnModal,
}) {
  const { settings } = useSettings();
  const [tab, setTab] = useState(initialTab);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [sale, setSale] = useState(null);
  const [cancelReason, setCancelReason] = useState('');

  const loadDetail = async () => {
    if (!saleId) return;
    setLoading(true);
    setError('');
    try {
      const res = await saleService.getDetail(saleId);
      setSale(res.data);
    } catch (err) {
      setError(err.message || 'No se pudo cargar el detalle de la venta.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!saleId) {
      setSale(null);
      return;
    }
    setTab(initialTab || 'detail');
    setSuccessMsg('');
    setCancelReason('');
    loadDetail();
  }, [saleId, initialTab]);

  const handleVoidInvoice = async () => {
    if (!sale?.invoice) return;
    setSaving(true);
    setError('');
    setSuccessMsg('');
    try {
      await saleService.voidInvoice(sale.invoice.id);
      setSuccessMsg('Comprobante anulado correctamente.');
      await loadDetail();
      onMutated?.();
    } catch (err) {
      setError(err.message || 'No se pudo anular el comprobante.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancelSale = async () => {
    if (!sale) return;
    setSaving(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await saleService.cancel(sale.id, { reason: cancelReason.trim() || null });
      setSuccessMsg(res.message || 'Venta anulada.');
      await loadDetail();
      onMutated?.(res.data?.stats);
      setTab('detail');
    } catch (err) {
      setError(err.message || 'No se pudo anular la venta.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BaseModal
      isOpen={Boolean(saleId)}
      onClose={onClose}
      eyebrow={sale ? `Venta · ${sale.sale_number}` : 'Detalle de Venta'}
      title={sale ? sale.customer_name_snapshot || 'SIN NOMBRE' : 'Cargando...'}
      size="xl"
      footer={
        <>
          {sale && tab === 'receipt' && (
            <button type="button" className="admin-btn" onClick={() => window.print()}>
              Imprimir Comprobante
            </button>
          )}
          <button type="button" className="admin-btn admin-btn-primary" onClick={onClose}>
            Cerrar
          </button>
        </>
      }
    >
      {error && <div className="admin-alert">{error}</div>}
      {successMsg && <div className="sal-alert-success">{successMsg}</div>}
      {loading && <p className="admin-empty">Cargando venta...</p>}

      {!loading && sale && (
        <div className="admin-form">
          <div className="sal-detail-banner">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span className={`sal-status-pill is-${sale.status}`}>
                  {SALE_STATUS_LABELS[sale.status] || sale.status}
                </span>
                <span className="sal-channel-badge">
                  {SALE_CHANNEL_LABELS[sale.sale_channel] || sale.sale_channel}
                </span>
                <span className="admin-code-tag">{sale.sale_number}</span>
              </div>
              <span className="admin-subtext">
                {formatDateTime(sale.sold_at)} · {sale.branch?.name} ({sale.warehouse?.name})
              </span>
            </div>

            <div className="admin-actions-row">
              {!sale.invoice && sale.status !== 'cancelled' && (
                <button
                  type="button"
                  className="admin-btn admin-btn-sm"
                  onClick={() => onOpenInvoiceModal?.(sale)}
                >
                  Emitir Factura
                </button>
              )}
              {sale.can_return && (
                <button
                  type="button"
                  className="admin-btn admin-btn-sm"
                  onClick={() => onOpenReturnModal?.(sale)}
                >
                  Devolución / Cambio
                </button>
              )}
            </div>
          </div>

          <div className="sal-detail-kpis">
            <div className="sal-detail-kpi">
              <span>Subtotal</span>
              <strong>{formatMoney(sale.subtotal)}</strong>
            </div>
            <div className="sal-detail-kpi">
              <span>Descuentos</span>
              <strong style={{ color: '#2c663d' }}>-{formatMoney(sale.discount_total)}</strong>
            </div>
            <div className="sal-detail-kpi is-dark">
              <span>Total Cobrado</span>
              <strong>{formatMoney(sale.total_amount)}</strong>
            </div>
            <div className="sal-detail-kpi">
              <span>Margen Estimado</span>
              <strong>{formatMoney(sale.gross_margin)}</strong>
            </div>
          </div>

          <div className="admin-tabs">
            <button
              type="button"
              className={`admin-tab ${tab === 'detail' ? 'is-active' : ''}`}
              onClick={() => setTab('detail')}
            >
              Detalle
            </button>
            <button
              type="button"
              className={`admin-tab ${tab === 'receipt' ? 'is-active' : ''}`}
              onClick={() => setTab('receipt')}
            >
              Comprobante / Recibo
            </button>
            <button
              type="button"
              className={`admin-tab ${tab === 'returns' ? 'is-active' : ''}`}
              onClick={() => setTab('returns')}
            >
              Devoluciones ({sale.returns?.length || 0})
            </button>
            {sale.can_cancel && (
              <button
                type="button"
                className={`admin-tab ${tab === 'cancel' ? 'is-active' : ''}`}
                onClick={() => setTab('cancel')}
              >
                Anular Venta
              </button>
            )}
          </div>

          {tab === 'detail' && (
            <div className="admin-form">
              <div className="sal-meta-grid">
                <div className="sal-meta-item">
                  <small>Cliente / Razón Social</small>
                  <strong>{sale.customer_name_snapshot}</strong>
                  {sale.customer_code && <span className="admin-subtext">{sale.customer_code}</span>}
                </div>
                <div className="sal-meta-item">
                  <small>NIT / CI</small>
                  <strong>{sale.customer_tax_id_snapshot || '—'}</strong>
                </div>
                <div className="sal-meta-item">
                  <small>Vendedor</small>
                  <strong>{sale.seller_name || 'No asignado'}</strong>
                </div>
                <div className="sal-meta-item">
                  <small>Caja</small>
                  <strong>{sale.cash_register?.name || 'Sin sesión de caja'}</strong>
                </div>
              </div>

              <div className="modal-table-box">
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Prenda / Variante</th>
                        <th>Cant.</th>
                        <th>P. Unit.</th>
                        <th>Desc.</th>
                        <th>Total Línea</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(sale.items || []).map((it) => (
                        <tr key={it.id}>
                          <td>
                            <strong>{it.product_name}</strong>
                            <span className="admin-subtext">
                              {it.sku} · {it.variant_label}
                              {it.quantity_returned > 0 && ` · Devuelto: ${it.quantity_returned}`}
                            </span>
                          </td>
                          <td>{it.quantity}</td>
                          <td>{formatMoney(it.unit_price)}</td>
                          <td>{it.discount_amount > 0 ? `-${formatMoney(it.discount_amount)}` : '—'}</td>
                          <td className="admin-price-cell">{formatMoney(it.line_total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="admin-form-grid">
                <div className="sal-section">
                  <h4 className="sal-section-title">Pagos Registrados ({sale.payments?.length || 0})</h4>
                  {(sale.payments || []).map((p) => (
                    <div key={p.id} className="sal-receipt-row" style={{ fontSize: '0.86rem' }}>
                      <span>
                        <strong>{p.payment_method_name}</strong>
                        {(p.gift_card_code || p.reference_number) && (
                          <span className="admin-subtext">
                            Ref: {p.gift_card_code || p.reference_number}
                          </span>
                        )}
                      </span>
                      <strong className="admin-price-cell">{formatMoney(p.amount)}</strong>
                    </div>
                  ))}
                </div>

                <div className="sal-section">
                  <h4 className="sal-section-title">Descuentos Aplicados (Snapshot)</h4>
                  {(sale.discounts || []).length === 0 ? (
                    <span className="admin-subtext">
                      {sale.discount_total > 0
                        ? `Descuento manual total: -${formatMoney(sale.discount_total)}`
                        : 'Sin promociones automáticas o cupones.'}
                    </span>
                  ) : (
                    sale.discounts.map((d) => (
                      <div key={d.id} className="sal-receipt-row" style={{ fontSize: '0.86rem' }}>
                        <span>
                          <strong>{d.discount_name_snapshot}</strong>
                          {d.coupon_code && <span className="admin-subtext">Cupón: {d.coupon_code}</span>}
                        </span>
                        <strong style={{ color: '#2c663d' }}>-{formatMoney(d.applied_amount)}</strong>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {sale.notes && (
                <div className="sal-section">
                  <h4 className="sal-section-title">Notas</h4>
                  <p style={{ margin: 0, fontSize: '0.86rem', whiteSpace: 'pre-line' }}>{sale.notes}</p>
                </div>
              )}
            </div>
          )}

          {tab === 'receipt' && (
            <div className="admin-form">
              <div className="sal-receipt-paper">
                <div className="sal-receipt-head">
                  <h3>{settings.store_name || 'SAF MODA'}</h3>
                  {settings.store_tax_id && <p>NIT: {settings.store_tax_id}</p>}
                  <p>{sale.branch?.name}</p>
                  {sale.branch?.address_line && <p>{sale.branch.address_line}</p>}
                  {(sale.branch?.phone || settings.store_phone) && (
                    <p>Tel: {sale.branch?.phone || settings.store_phone}</p>
                  )}
                  <p style={{ marginTop: '0.5rem', fontWeight: 700, color: 'var(--admin-espresso)' }}>
                    {sale.invoice
                      ? `${DOCUMENT_TYPE_LABELS[sale.invoice.document_type]} ${sale.invoice.invoice_number}`
                      : `NOTA DE VENTA ${sale.sale_number}`}
                  </p>
                  {sale.invoice && (
                    <span className={`sal-status-pill is-${sale.invoice.status}`} style={{ marginTop: '0.35rem' }}>
                      {INVOICE_STATUS_LABELS[sale.invoice.status] || sale.invoice.status}
                    </span>
                  )}
                </div>

                <div className="sal-receipt-rows">
                  <div className="sal-receipt-row">
                    <span>Fecha:</span>
                    <span>{formatDateTime(sale.sold_at)}</span>
                  </div>
                  <div className="sal-receipt-row">
                    <span>Cliente:</span>
                    <strong>{sale.invoice?.customer_legal_name || sale.customer_name_snapshot}</strong>
                  </div>
                  <div className="sal-receipt-row">
                    <span>NIT / CI:</span>
                    <span>{sale.invoice?.customer_tax_id || sale.customer_tax_id_snapshot || '0'}</span>
                  </div>
                  <div className="sal-receipt-row">
                    <span>Venta Ref.:</span>
                    <span>{sale.sale_number}</span>
                  </div>
                </div>

                <div className="sal-receipt-rows">
                  {(sale.items || []).map((it) => (
                    <div key={it.id} className="sal-receipt-row">
                      <span>
                        {it.quantity}× {it.product_name} ({it.variant_label})
                      </span>
                      <span>{formatMoney(it.line_total)}</span>
                    </div>
                  ))}
                </div>

                <div className="sal-receipt-rows">
                  <div className="sal-receipt-row">
                    <span>Subtotal:</span>
                    <span>{formatMoney(sale.subtotal)}</span>
                  </div>
                  {sale.discount_total > 0 && (
                    <div className="sal-receipt-row">
                      <span>Descuentos:</span>
                      <span>-{formatMoney(sale.discount_total)}</span>
                    </div>
                  )}
                  <div className="sal-receipt-total">
                    <span>TOTAL</span>
                    <span>{formatMoney(sale.total_amount)}</span>
                  </div>
                </div>

                <div>
                  {(sale.payments || []).map((p) => (
                    <div key={p.id} className="sal-receipt-row" style={{ fontSize: '0.78rem' }}>
                      <span>{p.payment_method_name}</span>
                      <span>{formatMoney(p.amount)}</span>
                    </div>
                  ))}
                </div>

                <div className="sal-receipt-foot">
                  {settings.receipt_footer_message || '¡Gracias por su compra en SafModa!'}
                  {sale.invoice?.external_cuf && (
                    <div style={{ marginTop: '0.35rem', wordBreak: 'break-all' }}>
                      CUF: {sale.invoice.external_cuf}
                    </div>
                  )}
                </div>
              </div>

              <div className="admin-actions-row" style={{ justifyContent: 'center' }}>
                {!sale.invoice && sale.status !== 'cancelled' && (
                  <button
                    type="button"
                    className="admin-btn admin-btn-primary"
                    onClick={() => onOpenInvoiceModal?.(sale)}
                  >
                    Emitir Comprobante Formal
                  </button>
                )}
                {sale.invoice && sale.invoice.status === 'issued' && (
                  <button
                    type="button"
                    className="admin-btn admin-btn-danger"
                    disabled={saving}
                    onClick={handleVoidInvoice}
                  >
                    Anular Comprobante
                  </button>
                )}
              </div>
            </div>
          )}

          {tab === 'returns' && (
            <div className="admin-form">
              {sale.can_return && (
                <div className="admin-actions-row" style={{ justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="admin-btn admin-btn-primary admin-btn-sm"
                    onClick={() => onOpenReturnModal?.(sale)}
                  >
                    + Nueva Devolución / Cambio
                  </button>
                </div>
              )}

              {(sale.returns || []).length === 0 ? (
                <p className="admin-empty">No hay devoluciones ni cambios registrados en esta venta.</p>
              ) : (
                sale.returns.map((r) => (
                  <div key={r.id} className="sal-section">
                    <div className="sal-section-head">
                      <div>
                        <span className="admin-code-tag">{r.return_number}</span>{' '}
                        <strong>{RETURN_TYPE_LABELS[r.return_type] || r.return_type}</strong>
                        <span className="admin-subtext">
                          {formatDateTime(r.returned_at)} · {REFUND_METHOD_LABELS[r.refund_method] || r.refund_method}
                          {r.processed_by ? ` · Atendió: ${r.processed_by}` : ''}
                        </span>
                      </div>
                      <strong className="admin-price-cell" style={{ color: 'var(--admin-danger)' }}>
                        -{formatMoney(r.total_refund_amount)}
                      </strong>
                    </div>
                    {r.reason && <p style={{ margin: 0, fontSize: '0.84rem' }}>{r.reason}</p>}
                    <div className="admin-chips">
                      {r.items.map((ri) => (
                        <span key={ri.id} className="admin-chip">
                          {ri.quantity}× {ri.product_name} ({ri.sku}) ·{' '}
                          {ITEM_CONDITION_LABELS[ri.item_condition] || ri.item_condition}
                          {ri.restocked ? ' · Reingresado' : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'cancel' && sale.can_cancel && (
            <div className="sal-danger-box">
              <h4 className="sal-section-title" style={{ color: 'var(--admin-danger)' }}>
                Anular venta {sale.sale_number}
              </h4>
              <p className="sal-section-hint" style={{ margin: 0 }}>
                Esta acción reingresará automáticamente todas las prendas al almacén <strong>{sale.warehouse?.name}</strong>, anulará cualquier factura emitida y cancelará las comisiones pendientes.
              </p>
              <div className="admin-field">
                <label>Motivo de anulación (opcional)</label>
                <input
                  className="admin-input"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Ej. Error en cobro, duplicado..."
                />
              </div>
              <div className="admin-actions-row" style={{ justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="admin-btn admin-btn-danger"
                  disabled={saving}
                  onClick={handleCancelSale}
                >
                  {saving ? 'Anulando...' : 'Confirmar Anulación'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </BaseModal>
  );
}
