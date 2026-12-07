import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { layawayService } from '../../../services/admin/layawayService';

const STATUS_LABELS = {
  active: 'Activa',
  completed: 'Liquidada',
  expired: 'Vencida',
  cancelled: 'Cancelada',
};

function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('es-BO', { dateStyle: 'medium', timeStyle: 'short' });
}

export default function LayawayDetailModal({ layawayId, paymentMethods = [], onClose, onUpdated }) {
  const [layaway, setLayaway] = useState(null);
  const [loading, setLoading] = useState(false);
  const [printMode, setPrintMode] = useState(false);

  // Form Abono
  const [pmId, setPmId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payRef, setPayRef] = useState('');

  // Form Prórroga
  const [newExpiresAt, setNewExpiresAt] = useState('');
  const [extendReason, setExtendReason] = useState('');

  // Form Cancelación
  const [showCancelBox, setShowCancelBox] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [refundToCredit, setRefundToCredit] = useState(true);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadDetail = async (id) => {
    setLoading(true);
    setError('');
    try {
      const res = await layawayService.getLayawayById(id);
      const data = res.data;
      setLayaway(data);
      setNewExpiresAt(data?.expires_date || '');
      setPayAmount('');
      setPayRef('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!layawayId) return;
    setPrintMode(false);
    setShowCancelBox(false);
    setCancelReason('');
    setNotice('');
    setPmId(paymentMethods[0]?.id ? String(paymentMethods[0].id) : '');
    loadDetail(layawayId);
  }, [layawayId]);

  const handleAddPayment = async (e) => {
    e.preventDefault();
    if (!layaway || !pmId || Number(payAmount) <= 0 || saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await layawayService.addLayawayPayment(layaway.id, [
        {
          payment_method_id: Number(pmId),
          amount: Number(payAmount),
          reference_number: payRef.trim() || null,
        },
      ]);
      setLayaway(res.data);
      setPayAmount('');
      setPayRef('');
      setNotice(
        res.data?.status === 'completed'
          ? `Apartado liquidado al 100%. Venta generada: ${res.data.sale_number}`
          : 'Abono registrado correctamente.'
      );
      if (onUpdated) onUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleExtend = async (e) => {
    e.preventDefault();
    if (!layaway || !newExpiresAt || saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await layawayService.extendLayaway(layaway.id, {
        expires_at: newExpiresAt,
        reason: extendReason.trim() || null,
      });
      setLayaway(res.data);
      setExtendReason('');
      setNotice('Plazo de vencimiento actualizado.');
      if (onUpdated) onUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async (e) => {
    e.preventDefault();
    if (!layaway || cancelReason.trim().length < 3 || saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await layawayService.cancelLayaway(layaway.id, {
        reason: cancelReason.trim(),
        refund_to_store_credit: refundToCredit,
      });
      setLayaway(res.data);
      setShowCancelBox(false);
      setNotice('Apartado cancelado y stock reservado liberado.');
      if (onUpdated) onUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <BaseModal
      isOpen={!!layawayId}
      onClose={onClose}
      eyebrow={layaway ? `${layaway.layaway_number} · ${STATUS_LABELS[layaway.status] || layaway.status}` : 'Cargando...'}
      title={layaway ? `Apartado — ${layaway.customer_name}` : 'Detalle de Apartado'}
      size="xl"
      footer={
        <>
          {layaway && (
            <button
              type="button"
              className="admin-btn"
              onClick={() => setPrintMode((prev) => !prev)}
            >
              {printMode ? 'Volver al Detalle' : 'Vista Imprimible'}
            </button>
          )}
          {layaway && printMode && (
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              onClick={() => window.print()}
            >
              Imprimir Comprobante
            </button>
          )}
          <button type="button" className="admin-btn admin-btn-primary" onClick={onClose}>
            Cerrar
          </button>
        </>
      }
    >
      {loading || !layaway ? (
        <div>
          <div className="lw-skeleton-row" />
          <div className="lw-skeleton-row" />
        </div>
      ) : printMode ? (
        <div className="lw-print-sheet">
          <div className="lw-print-head">
            <div>
              <h2>SAF MODA</h2>
              <span className="admin-subtext">
                {layaway.branch_name} — {layaway.branch_address}, {layaway.branch_city}
              </span>
            </div>
            <div>
              <strong>Comprobante de Apartado {layaway.layaway_number}</strong>
              <span className="admin-subtext">Estado: {STATUS_LABELS[layaway.status]}</span>
              <span className="admin-subtext">Vence: {layaway.expires_date}</span>
            </div>
          </div>

          <div className="lw-detail-grid">
            <div className="lw-detail-box">
              <h4>Cliente</h4>
              <strong>{layaway.customer_name}</strong>
              <span>Tel: {layaway.customer_phone || '—'}</span>
              <span>CI/NIT: {layaway.customer_document || '—'}</span>
            </div>
            <div className="lw-detail-box">
              <h4>Resumen de Cuenta</h4>
              <span>Total Apartado: Bs. {Number(layaway.total_amount).toFixed(2)}</span>
              <span>Total Abonado: Bs. {Number(layaway.paid_amount).toFixed(2)}</span>
              <strong>Saldo Pendiente: Bs. {Number(layaway.balance_due).toFixed(2)}</strong>
            </div>
            <div className="lw-detail-box">
              <h4>Sucursal</h4>
              <span>{layaway.branch_name}</span>
              <span>Almacén: {layaway.warehouse_name}</span>
            </div>
          </div>

          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>SKU</th>
                  <th>Prenda Apartada</th>
                  <th>Cant.</th>
                  <th>P. Unit.</th>
                  <th>Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {(layaway.items || []).map((it) => (
                  <tr key={it.id}>
                    <td>{it.sku}</td>
                    <td>
                      {it.product_name} · {it.variant_label}
                    </td>
                    <td>{it.quantity}</td>
                    <td>Bs. {Number(it.unit_price).toFixed(2)}</td>
                    <td className="admin-price-cell">Bs. {Number(it.line_total).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="admin-form">
          {error && <div className="admin-alert">{error}</div>}
          {notice && <div className="admin-badge">{notice}</div>}

          {/* Resumen */}
          <div className="lw-detail-grid">
            <div className="lw-detail-box">
              <h4>Cliente y Origen</h4>
              <strong>{layaway.customer_name}</strong>
              <span>Tel: {layaway.customer_phone || '—'}</span>
              <span>Sucursal: {layaway.branch_name}</span>
              <span>Almacén: {layaway.warehouse_name}</span>
              {layaway.sale_number && (
                <span>
                  Venta Final: <strong className="admin-code-tag">{layaway.sale_number}</strong>
                </span>
              )}
            </div>

            <div className="lw-detail-box">
              <h4>Estado Financiero ({layaway.progress_pct}%)</h4>
              <progress className="lw-progress" value={layaway.progress_pct} max="100" />
              <span>Total: Bs. {Number(layaway.total_amount).toFixed(2)}</span>
              <span>Abonado: Bs. {Number(layaway.paid_amount).toFixed(2)}</span>
              <strong>Saldo Pendiente: Bs. {Number(layaway.balance_due).toFixed(2)}</strong>
            </div>

            <div className="lw-detail-box">
              <h4>Vigencia y Plazo</h4>
              <span>Creado: {formatDateTime(layaway.created_at)}</span>
              <span>Vence: {layaway.expires_date}</span>
              {layaway.status === 'active' && (
                <span>
                  {layaway.is_overdue
                    ? `Vencido hace ${Math.abs(layaway.days_left || 0)} día(s)`
                    : `Quedan ${layaway.days_left ?? 0} día(s)`}
                </span>
              )}
              {layaway.notes && <span className="admin-subtext">{layaway.notes}</span>}
            </div>
          </div>

          {/* Prendas */}
          <div className="lw-section-head">
            <h3 className="lw-section-title">Prendas Apartadas ({layaway.items?.length || 0})</h3>
          </div>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>SKU</th>
                  <th>Prenda / Variante</th>
                  <th>Cant.</th>
                  <th>P. Unit.</th>
                  <th>Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {(layaway.items || []).map((it) => (
                  <tr key={it.id}>
                    <td>
                      <span className="admin-code-tag">{it.sku}</span>
                    </td>
                    <td>
                      <strong>{it.product_name}</strong>
                      <span className="admin-subtext">{it.variant_label}</span>
                    </td>
                    <td>{it.quantity}</td>
                    <td>Bs. {Number(it.unit_price).toFixed(2)}</td>
                    <td className="admin-price-cell">Bs. {Number(it.line_total).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagos / Abonos */}
          <div className="lw-section-head">
            <h3 className="lw-section-title">Historial de Abonos ({layaway.payments?.length || 0})</h3>
          </div>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Método</th>
                  <th>Referencia</th>
                  <th>Recibido por</th>
                  <th>Monto</th>
                </tr>
              </thead>
              <tbody>
                {(layaway.payments || []).map((p) => (
                  <tr key={p.id}>
                    <td>{formatDateTime(p.paid_at)}</td>
                    <td>
                      <strong>{p.method_name}</strong>
                    </td>
                    <td>{p.reference_number || '—'}</td>
                    <td>{p.received_by || 'Sistema'}</td>
                    <td className="admin-price-cell">Bs. {Number(p.amount).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Acciones operativas cuando sigue Activo */}
          {layaway.status === 'active' && (
            <>
              <div className="lw-action-grid">
                <form className="lw-form-block" onSubmit={handleAddPayment}>
                  <div className="lw-section-head">
                    <h4 className="lw-section-title">Registrar Abono o Liquidar</h4>
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm"
                      onClick={() => setPayAmount(String(Number(layaway.balance_due).toFixed(2)))}
                    >
                      Liquidar Total (Bs. {Number(layaway.balance_due).toFixed(2)})
                    </button>
                  </div>
                  <div className="admin-field">
                    <label>Método de Pago</label>
                    <CustomSelect
                      value={pmId}
                      onChange={setPmId}
                      options={paymentMethods.map((pm) => ({
                        value: String(pm.id),
                        label: pm.name,
                      }))}
                    />
                  </div>
                  <div className="admin-form-grid">
                    <div className="admin-field">
                      <label>Monto del Abono (Bs.) *</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        max={layaway.balance_due}
                        className="admin-input"
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                        required
                      />
                    </div>
                    <div className="admin-field">
                      <label>Referencia</label>
                      <input
                        className="admin-input"
                        value={payRef}
                        onChange={(e) => setPayRef(e.target.value)}
                        placeholder="Opcional"
                      />
                    </div>
                  </div>
                  <button type="submit" className="admin-btn admin-btn-primary" disabled={saving}>
                    {saving ? 'Procesando...' : 'Registrar Abono'}
                  </button>
                </form>

                <form className="lw-form-block" onSubmit={handleExtend}>
                  <div className="lw-section-head">
                    <h4 className="lw-section-title">Extender Vencimiento / Cancelar</h4>
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                      onClick={() => setShowCancelBox((prev) => !prev)}
                    >
                      {showCancelBox ? 'Ocultar Cancelación' : 'Cancelar Apartado'}
                    </button>
                  </div>
                  <div className="admin-field">
                    <label>Nueva Fecha Límite *</label>
                    <input
                      type="date"
                      className="admin-input"
                      value={newExpiresAt}
                      onChange={(e) => setNewExpiresAt(e.target.value)}
                      required
                    />
                  </div>
                  <div className="admin-field">
                    <label>Motivo de Prórroga (opcional)</label>
                    <input
                      className="admin-input"
                      value={extendReason}
                      onChange={(e) => setExtendReason(e.target.value)}
                      placeholder="Ej. Cliente solicitó 5 días adicionales..."
                    />
                  </div>
                  <button type="submit" className="admin-btn" disabled={saving}>
                    Guardar Prórroga
                  </button>
                </form>
              </div>

              {showCancelBox && (
                <form className="lw-form-block" onSubmit={handleCancel}>
                  <h4 className="lw-section-title">Cancelar Apartado y Liberar Stock</h4>
                  <div className="admin-field">
                    <label>Motivo de Cancelación *</label>
                    <input
                      className="admin-input"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder="Ej. Cliente desistió de la reserva..."
                      required
                    />
                  </div>
                  <label className="admin-checkbox-row">
                    <input
                      type="checkbox"
                      checked={refundToCredit}
                      onChange={(e) => setRefundToCredit(e.target.checked)}
                    />
                    Devolver lo abonado (Bs. {Number(layaway.paid_amount).toFixed(2)}) al Crédito en Tienda del cliente
                  </label>
                  <button
                    type="submit"
                    className="admin-btn admin-btn-danger"
                    disabled={saving || cancelReason.trim().length < 3}
                  >
                    Confirmar Cancelación
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      )}
    </BaseModal>
  );
}
