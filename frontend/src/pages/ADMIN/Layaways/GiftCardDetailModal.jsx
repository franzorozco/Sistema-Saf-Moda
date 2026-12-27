import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { layawayService } from '../../../services/admin/layawayService';
import {
  formatDate,
  formatDateTime,
  formatMoney,
  GIFT_CARD_STATUS_LABELS,
  GIFT_CARD_TX_LABELS,
} from './layawayHelpers';

export default function GiftCardDetailModal({ giftCardId, onClose, onMutated }) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [gc, setGc] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [copied, setCopied] = useState(false);

  // Ajuste manual
  const [txType, setTxType] = useState('redeem');
  const [direction, setDirection] = useState('subtract');
  const [amount, setAmount] = useState('');

  const loadDetail = async () => {
    if (!giftCardId) return;
    setLoading(true);
    setError('');
    try {
      const res = await layawayService.getGiftCardDetail(giftCardId);
      setGc(res.data?.gift_card);
      setTransactions(res.data?.transactions || []);
    } catch (err) {
      setError(err.message || 'No se pudo cargar la Gift Card.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!giftCardId) {
      setGc(null);
      setTransactions([]);
      return;
    }
    setSuccessMsg('');
    setAmount('');
    loadDetail();
  }, [giftCardId]);

  const handleCopy = async () => {
    if (!gc?.code) return;
    try {
      await navigator.clipboard.writeText(gc.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  const handleAdjust = async (e) => {
    e.preventDefault();
    if (!gc || Number(amount) <= 0) return;
    setSaving(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await layawayService.adjustGiftCardBalance(gc.id, {
        transaction_type: txType,
        amount: Number(amount),
        direction,
      });
      setGc(res.data?.gift_card);
      setAmount('');
      setSuccessMsg('Movimiento registrado correctamente.');
      onMutated?.(res.data?.gift_card, res.data?.summary);
      loadDetail();
    } catch (err) {
      setError(err.message || 'No se pudo registrar el movimiento.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleCancel = async () => {
    if (!gc) return;
    const nextStatus = gc.status === 'cancelled' ? 'active' : 'cancelled';
    setSaving(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await layawayService.updateGiftCardStatus(gc.id, { status: nextStatus });
      setGc(res.data?.gift_card);
      setSuccessMsg(nextStatus === 'cancelled' ? 'Gift Card anulada.' : 'Gift Card reactivada.');
      onMutated?.(res.data?.gift_card, res.data?.summary);
    } catch (err) {
      setError(err.message || 'No se pudo actualizar el estado.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BaseModal
      isOpen={Boolean(giftCardId)}
      onClose={onClose}
      eyebrow="Detalle de Gift Card"
      title={gc ? gc.code : 'Cargando...'}
      wide
      footer={
        <>
          {gc && (
            <button
              type="button"
              className={`admin-btn ${gc.status === 'cancelled' ? '' : 'admin-btn-danger'}`}
              onClick={handleToggleCancel}
              disabled={saving}
            >
              {gc.status === 'cancelled' ? 'Reactivar' : 'Anular Gift Card'}
            </button>
          )}
          <button type="button" className="admin-btn admin-btn-primary" onClick={onClose}>
            Cerrar
          </button>
        </>
      }
    >
      {error && <div className="admin-alert">{error}</div>}
      {successMsg && <div className="lay-alert-success">{successMsg}</div>}
      {loading && <p className="admin-empty">Cargando tarjeta...</p>}

      {!loading && gc && (
        <div className="admin-form">
          <div className="lay-detail-banner">
            <div>
              <div className="lay-gc-code-wrap">
                <span className="lay-gc-code">{gc.code}</span>
                <button type="button" className="admin-btn admin-btn-sm" onClick={handleCopy}>
                  {copied ? 'Copiado' : 'Copiar'}
                </button>
                <span className={`lay-status-pill is-${gc.effective_status}`}>
                  {GIFT_CARD_STATUS_LABELS[gc.effective_status] || gc.effective_status}
                </span>
              </div>
              <span className="admin-subtext">
                Titular: {gc.customer_name || 'Al portador'} · Sucursal: {gc.branch_name || 'Global'} · Vence:{' '}
                {gc.expires_at ? formatDate(gc.expires_at) : 'Sin vencimiento'}
              </span>
            </div>

            <div className="lay-progress-wrap" style={{ minWidth: '170px' }}>
              <div className="lay-progress-labels">
                <span>Saldo {gc.remaining_percent}%</span>
                <span>{formatMoney(gc.current_balance)}</span>
              </div>
              <div className="lay-progress-track">
                <div
                  className={`lay-progress-fill ${gc.remaining_percent > 0 ? 'is-complete' : 'is-low'}`}
                  style={{ width: `${gc.remaining_percent}%` }}
                />
              </div>
            </div>
          </div>

          <div className="lay-totals-bar">
            <div className="lay-total-card">
              <span>Saldo Inicial</span>
              <strong>{formatMoney(gc.initial_balance)}</strong>
            </div>
            <div className="lay-total-card">
              <span>Consumido</span>
              <strong>{formatMoney(gc.used_amount)}</strong>
            </div>
            <div className="lay-total-card is-dark">
              <span>Saldo Disponible</span>
              <strong>{formatMoney(gc.current_balance)}</strong>
            </div>
          </div>

          {gc.status !== 'cancelled' && (
            <form className="lay-section" onSubmit={handleAdjust}>
              <div className="lay-section-head">
                <h4 className="lay-section-title">Registrar Movimiento Manual</h4>
              </div>
              <div className="admin-form-grid">
                <div className="admin-field">
                  <label>Tipo de movimiento</label>
                  <CustomSelect
                    value={txType}
                    onChange={(val) => {
                      setTxType(val);
                      if (val === 'redeem') setDirection('subtract');
                      if (val === 'refund') setDirection('add');
                    }}
                    options={[
                      { value: 'redeem', label: 'Canje / Descuento de saldo' },
                      { value: 'refund', label: 'Recarga / Reembolso' },
                      { value: 'adjustment', label: 'Ajuste manual' },
                    ]}
                  />
                </div>
                {txType === 'adjustment' && (
                  <div className="admin-field">
                    <label>Acción</label>
                    <CustomSelect
                      value={direction}
                      onChange={setDirection}
                      options={[
                        { value: 'subtract', label: 'Restar del saldo' },
                        { value: 'add', label: 'Sumar al saldo' },
                      ]}
                    />
                  </div>
                )}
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
              </div>
              <div className="admin-actions-row" style={{ justifyContent: 'flex-end' }}>
                <button type="submit" className="admin-btn admin-btn-primary" disabled={saving}>
                  {saving ? 'Aplicando...' : 'Aplicar Movimiento'}
                </button>
              </div>
            </form>
          )}

          <div>
            <h4 className="lay-section-title" style={{ marginBottom: '0.5rem' }}>
              Historial de Movimientos ({transactions.length})
            </h4>
            <div className="modal-table-box">
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Fecha</th>
                      <th>Tipo</th>
                      <th>Venta</th>
                      <th>Movimiento</th>
                      <th>Saldo Final</th>
                    </tr>
                  </thead>
                  <tbody>
                    {transactions.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="admin-empty">Sin movimientos registrados.</td>
                      </tr>
                    ) : (
                      transactions.map((t) => (
                        <tr key={t.id}>
                          <td>{formatDateTime(t.created_at)}</td>
                          <td>{GIFT_CARD_TX_LABELS[t.transaction_type] || t.transaction_type}</td>
                          <td>{t.sale_number ? <span className="admin-code-tag">{t.sale_number}</span> : '—'}</td>
                          <td
                            className="admin-price-cell"
                            style={{ color: t.amount_delta >= 0 ? '#2c663d' : 'var(--admin-danger)' }}
                          >
                            {t.amount_delta >= 0 ? '+' : ''}
                            {formatMoney(t.amount_delta)}
                          </td>
                          <td className="admin-price-cell">{formatMoney(t.balance_after)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </BaseModal>
  );
}
