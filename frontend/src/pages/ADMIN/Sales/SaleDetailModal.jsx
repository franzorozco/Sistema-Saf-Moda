import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import { salesService } from '../../../services/admin/salesService';

const STATUS_LABELS = {
  completed: 'Completada',
  partial_refund: 'Devolución Parcial',
  refunded: 'Devuelta',
  cancelled: 'Anulada',
  pending: 'Pendiente',
};

const CHANNEL_LABELS = {
  pos: 'Punto de Venta (POS)',
  whatsapp: 'WhatsApp',
  online: 'Tienda Online',
  marketplace: 'Marketplace',
};

const DOC_TYPE_LABELS = {
  invoice: 'Factura',
  receipt: 'Recibo',
  credit_note: 'Nota de Crédito',
};

function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('es-BO', { dateStyle: 'medium', timeStyle: 'short' });
}

export default function SaleDetailModal({
  saleId,
  onClose,
  onOpenEmitInvoice,
  onOpenReturn,
  onOpenVoid,
  onUpdated,
}) {
  const [sale, setSale] = useState(null);
  const [loading, setLoading] = useState(false);
  const [notes, setNotes] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [printMode, setPrintMode] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadDetail = async (id) => {
    setLoading(true);
    setError('');
    try {
      const res = await salesService.getById(id);
      setSale(res.data);
      setNotes(res.data?.notes || '');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!saleId) return;
    setPrintMode(false);
    setNotice('');
    loadDetail(saleId);
  }, [saleId]);

  const handleSaveNotes = async () => {
    if (!sale || savingNotes) return;
    setSavingNotes(true);
    setError('');
    setNotice('');
    try {
      const res = await salesService.updateNotes(sale.id, notes);
      setSale(res.data);
      setNotice('Notas administrativas guardadas.');
      if (onUpdated) onUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingNotes(false);
    }
  };

  const handleVoidInvoice = async (invoiceId) => {
    if (!sale) return;
    setError('');
    try {
      await salesService.voidInvoice(invoiceId);
      await loadDetail(sale.id);
      if (onUpdated) onUpdated();
      setNotice('Comprobante anulado.');
    } catch (err) {
      setError(err.message);
    }
  };

  const canReturn =
    sale &&
    !['cancelled', 'refunded'].includes(sale.status) &&
    (sale.items || []).some((it) => it.returnable_qty > 0);

  const canVoid =
    sale &&
    sale.status === 'completed' &&
    (sale.returns || []).length === 0;

  const activeDoc =
    (sale?.invoices || []).find((i) => i.status === 'issued' && i.document_type !== 'credit_note') ||
    null;

  return (
    <BaseModal
      isOpen={!!saleId}
      onClose={onClose}
      eyebrow={sale ? `${sale.sale_number} · ${CHANNEL_LABELS[sale.sale_channel] || sale.sale_channel}` : 'Cargando...'}
      title={sale ? `Detalle de Venta — ${sale.customer_name}` : 'Detalle de Venta'}
      size="xl"
      footer={
        <>
          {sale && (
            <button
              type="button"
              className="admin-btn"
              onClick={() => setPrintMode((prev) => !prev)}
            >
              {printMode ? 'Volver al Detalle' : 'Vista Imprimible'}
            </button>
          )}
          {sale && printMode && (
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              onClick={() => window.print()}
            >
              Imprimir Comprobante
            </button>
          )}
          {sale && !printMode && sale.status !== 'cancelled' && (
            <button
              type="button"
              className="admin-btn"
              onClick={() => onOpenEmitInvoice(sale)}
            >
              Emitir Factura / Recibo
            </button>
          )}
          {canReturn && !printMode && (
            <button
              type="button"
              className="admin-btn"
              onClick={() => onOpenReturn(sale.id)}
            >
              Registrar Devolución
            </button>
          )}
          {canVoid && !printMode && (
            <button
              type="button"
              className="admin-btn admin-btn-ghost-danger"
              onClick={() => onOpenVoid(sale)}
            >
              Anular Venta
            </button>
          )}
          <button type="button" className="admin-btn admin-btn-primary" onClick={onClose}>
            Cerrar
          </button>
        </>
      }
    >
      {loading || !sale ? (
        <div>
          <div className="sl-skeleton-row" />
          <div className="sl-skeleton-row" />
          <div className="sl-skeleton-row" />
        </div>
      ) : printMode ? (
        <div className="sl-print-sheet">
          <div className="sl-print-brand">
            <div>
              <h2>SAF MODA</h2>
              <span className="admin-subtext">
                {sale.branch?.name} — {sale.branch?.address_line}, {sale.branch?.city}
              </span>
              {sale.branch?.phone && (
                <span className="admin-subtext">Tel: {sale.branch.phone}</span>
              )}
            </div>
            <div className="sl-print-doc-meta">
              <strong>
                {activeDoc
                  ? `${DOC_TYPE_LABELS[activeDoc.document_type] || 'Comprobante'} ${activeDoc.invoice_number}`
                  : `Nota de Venta ${sale.sale_number}`}
              </strong>
              <span>Venta: {sale.sale_number}</span>
              <span>Fecha: {formatDateTime(sale.sold_at)}</span>
              {activeDoc?.external_cuf && <span>CUF: {activeDoc.external_cuf}</span>}
            </div>
          </div>

          <div className="sl-detail-grid">
            <div className="sl-detail-box">
              <h4>Cliente</h4>
              <strong>{activeDoc?.customer_legal_name || sale.customer_name}</strong>
              <span>NIT / CI: {activeDoc?.customer_tax_id || sale.customer_tax_id || '0'}</span>
            </div>
            <div className="sl-detail-box">
              <h4>Atención</h4>
              <span>Canal: {CHANNEL_LABELS[sale.sale_channel] || sale.sale_channel}</span>
              <span>Vendedor: {sale.seller_name || 'Administración'}</span>
            </div>
            <div className="sl-detail-box">
              <h4>Pagos</h4>
              {(sale.payments || []).map((p) => (
                <span key={p.id}>
                  {p.method_name}: Bs. {Number(p.amount).toFixed(2)}
                </span>
              ))}
            </div>
          </div>

          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>SKU</th>
                  <th>Prenda</th>
                  <th>Cant.</th>
                  <th>P. Unit.</th>
                  <th>Desc.</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {(sale.items || []).map((it) => (
                  <tr key={it.id}>
                    <td>{it.sku}</td>
                    <td>
                      {it.product_name} · {it.variant_label}
                    </td>
                    <td>{it.quantity}</td>
                    <td>Bs. {Number(it.unit_price).toFixed(2)}</td>
                    <td>Bs. {Number(it.discount_amount).toFixed(2)}</td>
                    <td className="admin-price-cell">Bs. {Number(it.line_total).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="sl-totals-summary">
            <div className="sl-total-line">
              <span>Subtotal</span>
              <span>Bs. {Number(sale.subtotal).toFixed(2)}</span>
            </div>
            <div className="sl-total-line">
              <span>Descuentos</span>
              <span>- Bs. {Number(sale.discount_total).toFixed(2)}</span>
            </div>
            <div className="sl-total-line is-grand">
              <span>Total Pagado</span>
              <span>Bs. {Number(sale.total_amount).toFixed(2)}</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="admin-form">
          {error && <div className="admin-alert">{error}</div>}
          {notice && <div className="admin-badge">{notice}</div>}

          {/* Resumen superior */}
          <div className="sl-detail-grid">
            <div className="sl-detail-box">
              <h4>Operación y Origen</h4>
              <span>
                Estado:{' '}
                <strong>{STATUS_LABELS[sale.status] || sale.status}</strong>
              </span>
              <span>Fecha: {formatDateTime(sale.sold_at)}</span>
              <span>Sucursal: {sale.branch?.name || '—'}</span>
              <span>Almacén: {sale.warehouse?.name || '—'}</span>
              {sale.cash_register && <span>Caja POS: {sale.cash_register.name}</span>}
            </div>

            <div className="sl-detail-box">
              <h4>Cliente y Vendedor</h4>
              <strong>{sale.customer_name}</strong>
              <span>NIT / CI: {sale.customer_tax_id || 'No registrado'}</span>
              {sale.customer_phone && <span>Tel: {sale.customer_phone}</span>}
              <span>Vendedor: {sale.seller_name || 'Sin vendedor asignado'}</span>
            </div>

            <div className="sl-detail-box">
              <h4>Rentabilidad Gerencial</h4>
              <span>
                Venta Bruta: <strong>Bs. {Number(sale.total_amount).toFixed(2)}</strong>
              </span>
              {sale.returned_amount > 0 && (
                <span>
                  Devuelto: <strong>- Bs. {Number(sale.returned_amount).toFixed(2)}</strong>
                </span>
              )}
              <span>Costo Mercadería: Bs. {Number(sale.cost_total).toFixed(2)}</span>
              <span>
                Utilidad Estimada:{' '}
                <strong className={sale.profit_estimated >= 0 ? 'sl-profit-pos' : 'sl-profit-neg'}>
                  Bs. {Number(sale.profit_estimated).toFixed(2)}
                </strong>
              </span>
            </div>
          </div>

          {/* Prendas */}
          <div className="sl-section-head">
            <h3 className="sl-section-title">Detalle de Prendas ({sale.items?.length || 0})</h3>
          </div>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>SKU</th>
                  <th>Prenda / Variante</th>
                  <th>Cant.</th>
                  <th>Precio Unit.</th>
                  <th>Costo Unit.</th>
                  <th>Desc.</th>
                  <th>Subtotal</th>
                  <th>Margen</th>
                </tr>
              </thead>
              <tbody>
                {(sale.items || []).map((it) => (
                  <tr key={it.id}>
                    <td>
                      <span className="admin-code-tag">{it.sku}</span>
                    </td>
                    <td>
                      <strong>{it.product_name}</strong>
                      <span className="admin-subtext">{it.variant_label}</span>
                    </td>
                    <td>
                      <strong>{it.quantity}</strong>
                      {it.returned_qty > 0 && (
                        <span className="admin-subtext">Devueltas: {it.returned_qty}</span>
                      )}
                    </td>
                    <td>Bs. {Number(it.unit_price).toFixed(2)}</td>
                    <td>Bs. {Number(it.unit_cost_snapshot).toFixed(2)}</td>
                    <td>Bs. {Number(it.discount_amount).toFixed(2)}</td>
                    <td className="admin-price-cell">Bs. {Number(it.line_total).toFixed(2)}</td>
                    <td className={it.margin_line >= 0 ? 'sl-profit-pos' : 'sl-profit-neg'}>
                      Bs. {Number(it.margin_line).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagos */}
          <div className="sl-section-head">
            <h3 className="sl-section-title">Pagos Registrados</h3>
          </div>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Método</th>
                  <th>Referencia</th>
                  <th>Fecha de Pago</th>
                  <th>Monto</th>
                </tr>
              </thead>
              <tbody>
                {(sale.payments || []).map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.method_name}</strong>
                    </td>
                    <td>{p.reference_number || '—'}</td>
                    <td>{formatDateTime(p.paid_at)}</td>
                    <td className="admin-price-cell">Bs. {Number(p.amount).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Facturas / Comprobantes vinculados */}
          <div className="sl-section-head">
            <h3 className="sl-section-title">Facturas y Comprobantes ({sale.invoices?.length || 0})</h3>
          </div>
          {(sale.invoices || []).length === 0 ? (
            <p className="admin-subtext">No se ha emitido factura ni recibo formal para esta venta todavía.</p>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Número</th>
                    <th>Tipo</th>
                    <th>Razón Social / NIT</th>
                    <th>Total</th>
                    <th>Estado</th>
                    <th>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {sale.invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td>
                        <span className="admin-code-tag">{inv.invoice_number}</span>
                      </td>
                      <td>{DOC_TYPE_LABELS[inv.document_type] || inv.document_type}</td>
                      <td>
                        <strong>{inv.customer_legal_name}</strong>
                        <span className="admin-subtext">NIT/CI: {inv.customer_tax_id || '0'}</span>
                      </td>
                      <td className="admin-price-cell">Bs. {Number(inv.total_amount).toFixed(2)}</td>
                      <td>
                        <span className={`admin-badge ${inv.status === 'issued' ? 'sl-badge-completed' : 'sl-badge-cancelled'}`}>
                          {inv.status === 'issued' ? 'Emitida' : 'Anulada'}
                        </span>
                      </td>
                      <td>
                        {inv.status === 'issued' && (
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                            onClick={() => handleVoidInvoice(inv.id)}
                          >
                            Anular Doc.
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Devoluciones vinculadas */}
          {(sale.returns || []).length > 0 && (
            <>
              <div className="sl-section-head">
                <h3 className="sl-section-title">Devoluciones Registradas ({sale.returns.length})</h3>
              </div>
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Nº Devolución</th>
                      <th>Fecha</th>
                      <th>Tipo / Método</th>
                      <th>Motivo</th>
                      <th>Monto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sale.returns.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <span className="admin-code-tag">{r.return_number}</span>
                        </td>
                        <td>{formatDateTime(r.returned_at)}</td>
                        <td>
                          {r.return_type} · {r.refund_method}
                        </td>
                        <td>{r.reason}</td>
                        <td className="admin-price-cell">Bs. {Number(r.total_refund_amount).toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* Notas administrativas */}
          <div className="sl-notes-bar">
            <div className="admin-field sl-notes-input">
              <label>Notas Administrativas</label>
              <input
                className="admin-input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Observaciones internas de entrega, comprobante, envío..."
              />
            </div>
            <button
              type="button"
              className="admin-btn"
              disabled={savingNotes}
              onClick={handleSaveNotes}
            >
              {savingNotes ? 'Guardando...' : 'Guardar Nota'}
            </button>
          </div>
        </div>
      )}
    </BaseModal>
  );
}
