import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { layawayService } from '../../../services/admin/layawayService';
import {
  formatDate,
  formatDateTime,
  formatMoney,
  LAYAWAY_STATUS_LABELS,
  toDateInputValue,
} from './layawayHelpers';

export default function LayawayDetailModal({
  layawayId,
  paymentMethods = [],
  onClose,
  onMutated,
}) {
  const [tab, setTab] = useState('overview'); // 'overview' | 'payment' | 'manage'
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [layaway, setLayaway] = useState(null);

  // Abono
  const [payments, setPayments] = useState([]);

  // Extensión y cancelación
  const [newExpiry, setNewExpiry] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [refundToCredit, setRefundToCredit] = useState(true);
  const [cancelReason, setCancelReason] = useState('');

  const resetPaymentRow = () => {
    const cash = paymentMethods.find((m) => m.method_type === 'cash') || paymentMethods[0];
    setPayments(
      cash
        ? [{ id: Date.now(), payment_method_id: String(cash.id), amount: '', reference_number: '' }]
        : []
    );
  };

  const loadDetail = async () => {
    if (!layawayId) return;
    setLoading(true);
    setError('');
    try {
      const res = await layawayService.getDetail(layawayId);
      const data = res.data;
      setLayaway(data);
      setNewExpiry(toDateInputValue(data?.expires_at));
      setNewNotes(data?.notes || '');
    } catch (err) {
      setError(err.message || 'No se pudo cargar el detalle del apartado.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!layawayId) {
      setLayaway(null);
      return;
    }
    setTab('overview');
    setSuccessMsg('');
    setCancelReason('');
    setRefundToCredit(true);
    resetPaymentRow();
    loadDetail();
  }, [layawayId]);

  const getMethodType = (pmId) =>
    paymentMethods.find((m) => String(m.id) === String(pmId))?.method_type;

  const handleFillExactBalance = () => {
    if (!layaway) return;
    const cash = paymentMethods.find((m) => m.method_type === 'cash') || paymentMethods[0];
    setPayments([
      {
        id: Date.now(),
        payment_method_id: String(payments[0]?.payment_method_id || cash?.id || ''),
        amount: String(Number(layaway.balance_due || 0).toFixed(2)),
        reference_number: payments[0]?.reference_number || '',
      },
    ]);
  };

  const handleAddPaymentSubmit = async (e) => {
    e.preventDefault();
    if (!layaway) return;
    const clean = payments
      .filter((p) => Number(p.amount) > 0 && p.payment_method_id)
      .map((p) => ({
        payment_method_id: Number(p.payment_method_id),
        amount: Number(p.amount),
        reference_number: p.reference_number?.trim() || null,
        gift_card_code: getMethodType(p.payment_method_id) === 'gift_card' ? p.reference_number?.trim() : null,
      }));

    if (clean.length === 0) {
      setError('Ingresa un monto de abono válido.');
      return;
    }

    setSaving(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await layawayService.addPayment(layaway.id, { payments: clean });
      setLayaway(res.data?.layaway);
      setSuccessMsg(res.message || 'Abono registrado.');
      resetPaymentRow();
      onMutated?.(res.data?.layaway, res.data?.stats);
      setTab('overview');
    } catch (err) {
      setError(err.message || 'No se pudo registrar el abono.');
    } finally {
      setSaving(false);
    }
  };

  const handleExtend = async (e) => {
    e.preventDefault();
    if (!layaway) return;
    setSaving(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await layawayService.extend(layaway.id, {
        expires_at: newExpiry,
        notes: newNotes.trim() || null,
      });
      setLayaway(res.data?.layaway);
      setSuccessMsg(res.message || 'Plazo actualizado.');
      onMutated?.(res.data?.layaway, res.data?.stats);
    } catch (err) {
      setError(err.message || 'No se pudo extender el plazo.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async () => {
    if (!layaway) return;
    setSaving(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await layawayService.cancel(layaway.id, {
        refund_to_store_credit: refundToCredit,
        reason: cancelReason.trim() || null,
      });
      setLayaway(res.data?.layaway);
      setSuccessMsg(res.message || 'Apartado cancelado.');
      onMutated?.(res.data?.layaway, res.data?.stats);
      setTab('overview');
    } catch (err) {
      setError(err.message || 'No se pudo cancelar el apartado.');
    } finally {
      setSaving(false);
    }
  };

  const effectiveStatus = layaway?.is_overdue ? 'overdue' : layaway?.status;

  return (
    <BaseModal
      isOpen={Boolean(layawayId)}
      onClose={onClose}
      eyebrow={layaway ? `Apartado · ${layaway.layaway_number}` : 'Detalle de Apartado'}
      title={layaway?.customer?.full_name || 'Cargando...'}
      size="xl"
      footer={
        <button type="button" className="admin-btn admin-btn-primary" onClick={onClose}>
          Cerrar
        </button>
      }
    >
      {error && <div className="admin-alert">{error}</div>}
      {successMsg && <div className="lay-alert-success">{successMsg}</div>}
      {loading && <p className="admin-empty">Cargando detalle del apartado...</p>}

      {!loading && layaway && (
        <div className="admin-form">
          <div className="lay-detail-banner">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span className={`lay-status-pill is-${effectiveStatus}`}>
                  {LAYAWAY_STATUS_LABELS[effectiveStatus] || effectiveStatus}
                </span>
                <span className="admin-code-tag">{layaway.layaway_number}</span>
                {layaway.sale_number && (
                  <span className="admin-badge">Venta: {layaway.sale_number}</span>
                )}
              </div>
              <span className="admin-subtext">
                {layaway.branch?.name} · {layaway.warehouse?.name}
                {layaway.seller_name ? ` · Vendedor: ${layaway.seller_name}` : ''}
              </span>
            </div>

            <div className="lay-progress-wrap" style={{ minWidth: '200px' }}>
              <div className="lay-progress-labels">
                <span>Pagado {layaway.progress_percent}%</span>
                <span>Límite: {formatDate(layaway.expires_at)}</span>
              </div>
              <div className="lay-progress-track">
                <div
                  className={`lay-progress-fill ${layaway.progress_percent >= 100 ? 'is-complete' : ''}`}
                  style={{ width: `${layaway.progress_percent}%` }}
                />
              </div>
            </div>
          </div>

          <div className="lay-detail-kpis">
            <div className="lay-detail-kpi">
              <span>Total Apartado</span>
              <strong>{formatMoney(layaway.total_amount)}</strong>
            </div>
            <div className="lay-detail-kpi">
              <span>Abonado</span>
              <strong style={{ color: '#2c663d' }}>{formatMoney(layaway.paid_amount)}</strong>
            </div>
            <div className="lay-detail-kpi">
              <span>Saldo Pendiente</span>
              <strong>{formatMoney(layaway.balance_due)}</strong>
            </div>
            <div className="lay-detail-kpi">
              <span>Teléfono Cliente</span>
              <strong style={{ fontSize: '1rem' }}>{layaway.customer?.phone || 'Sin teléfono'}</strong>
            </div>
          </div>

          <div className="admin-tabs">
            <button
              type="button"
              className={`admin-tab ${tab === 'overview' ? 'is-active' : ''}`}
              onClick={() => setTab('overview')}
            >
              Prendas y Pagos ({layaway.items?.length || 0})
            </button>
            {layaway.status === 'active' && (
              <>
                <button
                  type="button"
                  className={`admin-tab ${tab === 'payment' ? 'is-active' : ''}`}
                  onClick={() => setTab('payment')}
                >
                  Registrar Abono / Liquidar
                </button>
                <button
                  type="button"
                  className={`admin-tab ${tab === 'manage' ? 'is-active' : ''}`}
                  onClick={() => setTab('manage')}
                >
                  Extender Plazo / Cancelar
                </button>
              </>
            )}
          </div>

          {tab === 'overview' && (
            <div className="admin-form">
              <div className="modal-table-box">
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Prenda / Variante</th>
                        <th>Cant.</th>
                        <th>P. Unitario</th>
                        <th>Subtotal</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(layaway.items || []).map((it) => (
                        <tr key={it.id}>
                          <td>
                            <strong>{it.product_name}</strong>
                            <span className="admin-subtext">
                              {it.sku} · {it.variant_label}
                            </span>
                          </td>
                          <td>{it.quantity}</td>
                          <td>{formatMoney(it.unit_price)}</td>
                          <td className="admin-price-cell">{formatMoney(it.line_total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h4 className="lay-section-title" style={{ marginBottom: '0.5rem' }}>
                  Historial de Adelantos y Abonos ({layaway.payments?.length || 0})
                </h4>
                <div className="modal-table-box">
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
                        {(layaway.payments || []).length === 0 ? (
                          <tr>
                            <td colSpan={5} className="admin-empty">Sin pagos registrados.</td>
                          </tr>
                        ) : (
                          layaway.payments.map((p) => (
                            <tr key={p.id}>
                              <td>{formatDateTime(p.paid_at)}</td>
                              <td>{p.payment_method_name}</td>
                              <td>{p.reference_number || '—'}</td>
                              <td>{p.received_by || 'Sistema'}</td>
                              <td className="admin-price-cell" style={{ color: '#2c663d' }}>
                                +{formatMoney(p.amount)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {layaway.notes && (
                <div className="lay-section">
                  <h4 className="lay-section-title">Notas</h4>
                  <p style={{ margin: 0, fontSize: '0.88rem', whiteSpace: 'pre-line' }}>
                    {layaway.notes}
                  </p>
                </div>
              )}
            </div>
          )}

          {tab === 'payment' && layaway.status === 'active' && (
            <form className="lay-section" onSubmit={handleAddPaymentSubmit}>
              <div className="lay-section-head">
                <h4 className="lay-section-title">
                  Saldo pendiente por cobrar: {formatMoney(layaway.balance_due)}
                </h4>
                <div className="admin-actions-row">
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm"
                    onClick={handleFillExactBalance}
                  >
                    Completar Saldo Exacto
                  </button>
                  <button
                    type="button"
                    className="admin-btn admin-btn-sm"
                    onClick={() => {
                      const fb = paymentMethods[0];
                      if (!fb) return;
                      setPayments((prev) => [
                        ...prev,
                        { id: Date.now() + Math.random(), payment_method_id: String(fb.id), amount: '', reference_number: '' },
                      ]);
                    }}
                  >
                    + Otro Método
                  </button>
                </div>
              </div>

              <p className="lay-section-hint">
                Si el abono completa el total, el sistema convierte automáticamente el apartado en venta, libera el stock reservado y descuenta el inventario físico.
              </p>

              <div className="admin-form" style={{ gap: '0.55rem' }}>
                {payments.map((p) => {
                  const mType = getMethodType(p.payment_method_id);
                  return (
                    <div key={p.id} className="lay-payment-row">
                      <div className="admin-field">
                        <label>Método</label>
                        <CustomSelect
                          value={p.payment_method_id}
                          onChange={(val) =>
                            setPayments((prev) =>
                              prev.map((x) => (x.id === p.id ? { ...x, payment_method_id: val } : x))
                            )
                          }
                          options={paymentMethods.map((m) => ({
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
                          onChange={(e) =>
                            setPayments((prev) =>
                              prev.map((x) => (x.id === p.id ? { ...x, amount: e.target.value } : x))
                            )
                          }
                          placeholder="0.00"
                        />
                      </div>
                      <div className="admin-field">
                        <label>{mType === 'gift_card' ? 'Código Gift Card *' : 'Referencia'}</label>
                        <input
                          className="admin-input"
                          value={p.reference_number}
                          onChange={(e) =>
                            setPayments((prev) =>
                              prev.map((x) =>
                                x.id === p.id
                                  ? {
                                      ...x,
                                      reference_number: mType === 'gift_card' ? e.target.value.toUpperCase() : e.target.value,
                                    }
                                  : x
                              )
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

              <div className="admin-actions-row" style={{ justifyContent: 'flex-end' }}>
                <button type="submit" className="admin-btn admin-btn-primary" disabled={saving}>
                  {saving ? 'Procesando...' : 'Registrar Abono'}
                </button>
              </div>
            </form>
          )}

          {tab === 'manage' && layaway.status === 'active' && (
            <div className="admin-form">
              <form className="lay-section" onSubmit={handleExtend}>
                <div className="lay-section-head">
                  <h4 className="lay-section-title">Extender Fecha Límite</h4>
                </div>
                <div className="admin-form-grid">
                  <div className="admin-field">
                    <label>Nueva fecha límite *</label>
                    <input
                      type="date"
                      className="admin-input"
                      value={newExpiry}
                      onChange={(e) => setNewExpiry(e.target.value)}
                      required
                    />
                  </div>
                  <div className="admin-field">
                    <label>Notas</label>
                    <input
                      className="admin-input"
                      value={newNotes}
                      onChange={(e) => setNewNotes(e.target.value)}
                      placeholder="Motivo de prórroga..."
                    />
                  </div>
                </div>
                <div className="admin-actions-row" style={{ justifyContent: 'flex-end' }}>
                  <button type="submit" className="admin-btn" disabled={saving}>
                    {saving ? 'Guardando...' : 'Guardar Nueva Fecha'}
                  </button>
                </div>
              </form>

              <div className="lay-danger-box">
                <h4 className="lay-section-title" style={{ color: 'var(--admin-danger)' }}>
                  Cancelar Apartado y Liberar Stock
                </h4>
                <p className="lay-section-hint" style={{ margin: 0 }}>
                  Las prendas reservadas volverán a estar disponibles para la venta inmediata.
                </p>
                <label className="admin-checkbox-row">
                  <input
                    type="checkbox"
                    checked={refundToCredit}
                    onChange={(e) => setRefundToCredit(e.target.checked)}
                  />
                  Devolver el adelanto ({formatMoney(layaway.paid_amount)}) al Crédito en Tienda del cliente
                </label>
                <div className="admin-field">
                  <label>Motivo de cancelación (opcional)</label>
                  <input
                    className="admin-input"
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder="Ej. Solicitud de la clienta, cambio de prenda..."
                  />
                </div>
                <div className="admin-actions-row" style={{ justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="admin-btn admin-btn-danger"
                    disabled={saving}
                    onClick={handleCancel}
                  >
                    {saving ? 'Cancelando...' : 'Cancelar Apartado'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </BaseModal>
  );
}
