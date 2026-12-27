import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import { financeService } from '../../../services/admin/financeService';
import { formatDateTime, formatMoney, SESSION_STATUS_LABELS } from './financeHelpers';

export default function SessionDetailModal({ sessionId, onClose, onClosed }) {
  const [loading, setLoading] = useState(false);
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [session, setSession] = useState(null);
  const [countedAmount, setCountedAmount] = useState('');
  const [closingNotes, setClosingNotes] = useState('');

  const loadDetail = async () => {
    if (!sessionId) return;
    setLoading(true);
    setError('');
    try {
      const res = await financeService.getSessionDetail(sessionId);
      setSession(res.data);
      if (res.data?.status === 'open') {
        setCountedAmount(String(Number(res.data?.breakdown?.expected_cash ?? 0).toFixed(2)));
      }
    } catch (err) {
      setError(err.message || 'No se pudo cargar el detalle de la sesión.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!sessionId) {
      setSession(null);
      return;
    }
    setSuccessMsg('');
    setClosingNotes('');
    loadDetail();
  }, [sessionId]);

  const handleCloseSession = async (e) => {
    e.preventDefault();
    if (!session) return;
    setClosing(true);
    setError('');
    try {
      const res = await financeService.closeSession(session.id, {
        counted_amount: Number(countedAmount || 0),
        closing_notes: closingNotes.trim() || null,
      });
      setSuccessMsg(res.message || 'Caja cerrada correctamente.');
      await loadDetail();
      onClosed?.();
    } catch (err) {
      setError(err.message || 'No se pudo cerrar la caja.');
    } finally {
      setClosing(false);
    }
  };

  const b = session?.breakdown;
  const liveDiff =
    session?.status === 'open' && countedAmount !== ''
      ? Number(countedAmount || 0) - Number(b?.expected_cash || 0)
      : Number(session?.difference_amount || 0);

  return (
    <BaseModal
      isOpen={Boolean(sessionId)}
      onClose={onClose}
      eyebrow={session ? `Arqueo · ${session.register_code} (${session.branch_name})` : 'Arqueo de Caja'}
      title={session ? session.register_name : 'Cargando...'}
      size="xl"
      footer={
        <button type="button" className="admin-btn admin-btn-primary" onClick={onClose}>
          Cerrar
        </button>
      }
    >
      {error && <div className="admin-alert">{error}</div>}
      {successMsg && <div className="fin-alert-success">{successMsg}</div>}
      {loading && <p className="admin-empty">Cargando arqueo...</p>}

      {!loading && session && b && (
        <div className="admin-form">
          <div className="fin-section">
            <div className="fin-section-head">
              <div>
                <span className={`fin-status-pill is-${session.status}`}>
                  {SESSION_STATUS_LABELS[session.status] || session.status}
                </span>{' '}
                <strong>{session.employee_name}</strong>
              </div>
              <span className="admin-subtext">
                Apertura: {formatDateTime(session.opened_at)}
                {session.closed_at ? ` · Cierre: ${formatDateTime(session.closed_at)}` : ''}
              </span>
            </div>

            <div className="fin-overview-grid">
              <div className="fin-arqueo-box">
                <h4 className="fin-section-title">Efectivo en Cajón</h4>
                <div className="fin-arqueo-row">
                  <span>Fondo inicial</span>
                  <strong>{formatMoney(b.opening_amount)}</strong>
                </div>
                <div className="fin-arqueo-row">
                  <span>(+) Ventas en efectivo</span>
                  <strong style={{ color: '#2c663d' }}>+{formatMoney(b.cash_sales)}</strong>
                </div>
                <div className="fin-arqueo-row">
                  <span>(+) Abonos de apartados (efectivo)</span>
                  <strong style={{ color: '#2c663d' }}>+{formatMoney(b.cash_layaways)}</strong>
                </div>
                <div className="fin-arqueo-row">
                  <span>(-) Gastos caja chica (efectivo)</span>
                  <strong style={{ color: 'var(--admin-danger)' }}>-{formatMoney(b.cash_expenses)}</strong>
                </div>
                <div className="fin-arqueo-total">
                  <span>Efectivo Esperado</span>
                  <span>{formatMoney(b.expected_cash)}</span>
                </div>
                {session.status === 'closed' && (
                  <>
                    <div className="fin-arqueo-row">
                      <span>Efectivo Contado</span>
                      <strong>{formatMoney(session.counted_amount)}</strong>
                    </div>
                    <div className="fin-arqueo-row">
                      <span>Diferencia</span>
                      <span
                        className={
                          session.difference_amount > 0
                            ? 'fin-diff-pos'
                            : session.difference_amount < 0
                              ? 'fin-diff-neg'
                              : 'fin-diff-zero'
                        }
                      >
                        {session.difference_amount > 0 ? '+' : ''}
                        {formatMoney(session.difference_amount)}
                      </span>
                    </div>
                  </>
                )}
              </div>

              <div className="fin-arqueo-box">
                <h4 className="fin-section-title">
                  Ventas por Método ({session.sales_count})
                </h4>
                {(b.sales_by_method || []).length === 0 ? (
                  <span className="admin-subtext">Aún no hay ventas vinculadas a esta sesión.</span>
                ) : (
                  b.sales_by_method.map((m) => (
                    <div key={m.id} className="fin-arqueo-row">
                      <span>{m.name}</span>
                      <strong>{formatMoney(m.total)}</strong>
                    </div>
                  ))
                )}
                <div className="fin-arqueo-total">
                  <span>Total Vendido</span>
                  <span>{formatMoney(b.total_sales)}</span>
                </div>
                <div className="fin-arqueo-row">
                  <span>Total Gastos registrados</span>
                  <span>{formatMoney(b.total_expenses)}</span>
                </div>
              </div>
            </div>
          </div>

          {session.status === 'open' && (
            <form className="fin-section" onSubmit={handleCloseSession}>
              <div className="fin-section-head">
                <h4 className="fin-section-title">Cerrar Caja y Registrar Arqueo</h4>
                <span
                  className={
                    liveDiff > 0.009
                      ? 'fin-diff-pos'
                      : liveDiff < -0.009
                        ? 'fin-diff-neg'
                        : 'fin-diff-zero'
                  }
                >
                  {Math.abs(liveDiff) < 0.01
                    ? 'Cuadrado (Bs. 0.00)'
                    : liveDiff > 0
                      ? `Sobrante: +${formatMoney(liveDiff)}`
                      : `Faltante: ${formatMoney(liveDiff)}`}
                </span>
              </div>

              <div className="admin-form-grid">
                <div className="admin-field">
                  <label>Efectivo contado físicamente (Bs.) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="admin-input"
                    value={countedAmount}
                    onChange={(e) => setCountedAmount(e.target.value)}
                    required
                  />
                </div>
                <div className="admin-field">
                  <label>Notas de cierre (opcional)</label>
                  <input
                    className="admin-input"
                    value={closingNotes}
                    onChange={(e) => setClosingNotes(e.target.value)}
                    placeholder="Observaciones del arqueo..."
                  />
                </div>
              </div>

              <div className="admin-actions-row" style={{ justifyContent: 'flex-end' }}>
                <button type="submit" className="admin-btn admin-btn-primary" disabled={closing}>
                  {closing ? 'Cerrando...' : 'Confirmar Cierre de Caja'}
                </button>
              </div>
            </form>
          )}

          {(session.expenses || []).length > 0 && (
            <div>
              <h4 className="fin-section-title" style={{ marginBottom: '0.5rem' }}>
                Gastos de Caja Chica en esta Sesión ({session.expenses.length})
              </h4>
              <div className="modal-table-box">
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Código</th>
                        <th>Categoría</th>
                        <th>Descripción</th>
                        <th>Método</th>
                        <th>Monto</th>
                      </tr>
                    </thead>
                    <tbody>
                      {session.expenses.map((e) => (
                        <tr key={e.id}>
                          <td><span className="admin-code-tag">{e.expense_number}</span></td>
                          <td>{e.category_name}</td>
                          <td>{e.description}</td>
                          <td>{e.payment_method_name}</td>
                          <td className="admin-price-cell" style={{ color: 'var(--admin-danger)' }}>
                            -{formatMoney(e.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </BaseModal>
  );
}
