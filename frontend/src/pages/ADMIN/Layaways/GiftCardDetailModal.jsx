import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { layawayService } from '../../../services/admin/layawayService';

const TX_LABELS = {
  issue: 'Emisión Inicial',
  redeem: 'Canje / Consumo',
  refund: 'Reembolso',
  adjustment: 'Ajuste Manual',
};

const GC_STATUS_LABELS = {
  active: 'Activa',
  depleted: 'Agotada',
  expired: 'Vencida',
  cancelled: 'Anulada',
};

function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('es-BO', { dateStyle: 'medium', timeStyle: 'short' });
}

export default function GiftCardDetailModal({ cardId, onClose, onUpdated }) {
  const [card, setCard] = useState(null);
  const [loading, setLoading] = useState(false);
  const [txType, setTxType] = useState('redeem');
  const [direction, setDirection] = useState('credit');
  const [amount, setAmount] = useState('');
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadCard = async (id) => {
    setLoading(true);
    setError('');
    try {
      const res = await layawayService.getGiftCardById(id);
      setCard(res.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!cardId) return;
    setAmount('');
    setNotice('');
    setCopied(false);
    loadCard(cardId);
  }, [cardId]);

  const handleAdjust = async (e) => {
    e.preventDefault();
    if (!card || Number(amount) <= 0 || saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await layawayService.adjustGiftCard(card.id, {
        transaction_type: txType,
        amount: Number(amount),
        direction: txType === 'adjustment' ? direction : undefined,
      });
      setCard(res.data);
      setAmount('');
      setNotice('Movimiento registrado correctamente.');
      if (onUpdated) onUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (nextStatus) => {
    if (!card || saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await layawayService.updateGiftCardStatus(card.id, nextStatus);
      setCard(res.data);
      setNotice(`Estado actualizado a ${GC_STATUS_LABELS[nextStatus] || nextStatus}.`);
      if (onUpdated) onUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async () => {
    if (!card) return;
    try {
      await navigator.clipboard.writeText(card.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <BaseModal
      isOpen={!!cardId}
      onClose={onClose}
      eyebrow={card ? `Gift Card · ${GC_STATUS_LABELS[card.status] || card.status}` : 'Cargando...'}
      title={card ? `Tarjeta ${card.code}` : 'Detalle de Gift Card'}
      size="lg"
      footer={
        <>
          {card && (
            <button type="button" className="admin-btn" onClick={() => window.print()}>
              Imprimir Tarjeta
            </button>
          )}
          {card && card.status !== 'cancelled' && (
            <button
              type="button"
              className="admin-btn admin-btn-ghost-danger"
              disabled={saving}
              onClick={() => handleToggleStatus('cancelled')}
            >
              Anular Tarjeta
            </button>
          )}
          {card && card.status === 'cancelled' && (
            <button
              type="button"
              className="admin-btn"
              disabled={saving}
              onClick={() => handleToggleStatus('active')}
            >
              Reactivar Tarjeta
            </button>
          )}
          <button type="button" className="admin-btn admin-btn-primary" onClick={onClose}>
            Cerrar
          </button>
        </>
      }
    >
      {loading || !card ? (
        <div className="lw-skeleton-row" />
      ) : (
        <div className="admin-form">
          {error && <div className="admin-alert">{error}</div>}
          {notice && <div className="admin-badge">{notice}</div>}

          {/* Tarjeta visual */}
          <div className="gc-visual-card">
            <div className="gc-visual-top">
              <div>
                <div className="gc-visual-brand">SAF MODA</div>
                <span className="gc-visual-sub">Gift Card · Tarjeta de Regalo</span>
              </div>
              <div className="gc-visual-balance">
                <span>Saldo Disponible</span>
                <strong>Bs. {Number(card.current_balance).toFixed(2)}</strong>
              </div>
            </div>

            <div className="gc-visual-bottom">
              <div>
                <div className="gc-visual-code">{card.code}</div>
                <button type="button" className="admin-btn admin-btn-sm" onClick={handleCopy}>
                  {copied ? '¡Código Copiado!' : 'Copiar Código'}
                </button>
              </div>
              <div className="gc-visual-meta">
                <div>Titular: {card.customer_name || 'Al Portador'}</div>
                <div>Saldo Inicial: Bs. {Number(card.initial_balance).toFixed(2)}</div>
                <div>Vence: {card.expires_at || 'Sin vencimiento'}</div>
              </div>
            </div>
          </div>

          {card.status !== 'cancelled' && (
            <form className="lw-form-block" onSubmit={handleAdjust}>
              <h3 className="lw-section-title">Canjear, Recargar o Ajustar Saldo</h3>
              <div className="gc-adjust-row">
                <div className="admin-field">
                  <label>Operación</label>
                  <CustomSelect
                    value={txType}
                    onChange={setTxType}
                    options={[
                      { value: 'redeem', label: 'Canje / Consumo (-)' },
                      { value: 'refund', label: 'Reembolso / Devolución (+)' },
                      { value: 'adjustment', label: 'Ajuste / Recarga Manual' },
                    ]}
                  />
                </div>
                {txType === 'adjustment' ? (
                  <div className="admin-field">
                    <label>Dirección</label>
                    <CustomSelect
                      value={direction}
                      onChange={setDirection}
                      options={[
                        { value: 'credit', label: 'Sumar (+)' },
                        { value: 'debit', label: 'Restar (-)' },
                      ]}
                    />
                  </div>
                ) : (
                  <div className="admin-field">
                    <label>Efecto</label>
                    <input
                      className="admin-input"
                      readOnly
                      value={txType === 'redeem' ? 'Descuenta (-)' : 'Suma (+)'}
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
                    required
                  />
                </div>
                <button type="submit" className="admin-btn admin-btn-primary" disabled={saving}>
                  Aplicar
                </button>
              </div>
            </form>
          )}

          <div className="lw-section-head">
            <h3 className="lw-section-title">
              Historial de Movimientos ({card.transactions?.length || 0})
            </h3>
          </div>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Tipo</th>
                  <th>Venta</th>
                  <th>Variación</th>
                  <th>Saldo Resultante</th>
                </tr>
              </thead>
              <tbody>
                {(card.transactions || []).map((tx) => (
                  <tr key={tx.id}>
                    <td>{formatDateTime(tx.created_at)}</td>
                    <td>{TX_LABELS[tx.transaction_type] || tx.transaction_type}</td>
                    <td>{tx.sale_number || '—'}</td>
                    <td>
                      <strong>
                        {tx.amount_delta >= 0 ? '+' : ''}
                        Bs. {Number(tx.amount_delta).toFixed(2)}
                      </strong>
                    </td>
                    <td className="admin-price-cell">Bs. {Number(tx.balance_after).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </BaseModal>
  );
}
