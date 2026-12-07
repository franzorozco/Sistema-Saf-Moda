import { useEffect, useState } from 'react';
import CustomSelect from '../../../components/CustomSelect';
import { layawayService } from '../../../services/admin/layawayService';
import GiftCardDetailModal from './GiftCardDetailModal';
import GiftCardFormModal from './GiftCardFormModal';
import LayawayDetailModal from './LayawayDetailModal';
import LayawayFormModal from './LayawayFormModal';
import './layaways.css';

const LAYAWAY_STATUS_META = {
  active: { label: 'Activa', cls: 'lw-badge-active' },
  completed: { label: 'Liquidada', cls: 'lw-badge-completed' },
  expired: { label: 'Vencida', cls: 'lw-badge-expired' },
  cancelled: { label: 'Cancelada', cls: 'lw-badge-cancelled' },
};

const GC_STATUS_META = {
  active: { label: 'Activa', cls: 'lw-badge-completed' },
  depleted: { label: 'Agotada', cls: 'lw-badge-depleted' },
  expired: { label: 'Vencida', cls: 'lw-badge-expired' },
  cancelled: { label: 'Anulada', cls: 'lw-badge-cancelled' },
};

export default function LayawaysPage() {
  const [activeTab, setActiveTab] = useState('layaways'); // 'layaways' | 'gift-cards'
  const [meta, setMeta] = useState({
    branches: [],
    payment_methods: [],
    employees: [],
    customers: [],
  });

  // Apartados
  const [layaways, setLayaways] = useState([]);
  const [layawayStats, setLayawayStats] = useState({
    total: 0,
    active: 0,
    completed: 0,
    expired: 0,
    cancelled: 0,
    overdue_active: 0,
    expiring_soon: 0,
    total_committed: 0,
    total_paid: 0,
    total_balance_due: 0,
  });

  // Gift Cards
  const [giftCards, setGiftCards] = useState([]);
  const [gcStats, setGcStats] = useState({
    total: 0,
    active: 0,
    depleted: 0,
    expired: 0,
    cancelled: 0,
    total_issued_amount: 0,
    total_current_balance: 0,
    total_redeemed_amount: 0,
  });

  // Filtros
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [branchId, setBranchId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [expiryFilter, setExpiryFilter] = useState('');

  // Modales
  const [newLayawayOpen, setNewLayawayOpen] = useState(false);
  const [detailLayawayId, setDetailLayawayId] = useState(null);
  const [newGcOpen, setNewGcOpen] = useState(false);
  const [detailGcId, setDetailGcId] = useState(null);

  const [copiedCode, setCopiedCode] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadMeta = async () => {
    try {
      const res = await layawayService.getMeta();
      setMeta(res.data || {});
    } catch (err) {
      setError(err.message);
    }
  };

  const loadLayaways = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await layawayService.getLayaways({
        search: search.trim(),
        branch_id: branchId,
        status: statusFilter,
        expiry_filter: expiryFilter,
      });
      setLayaways(res.data?.items || []);
      if (res.data?.stats) setLayawayStats(res.data.stats);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const loadGiftCards = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await layawayService.getGiftCards({
        search: search.trim(),
        branch_id: branchId,
        status: statusFilter,
      });
      setGiftCards(res.data?.items || []);
      if (res.data?.stats) setGcStats(res.data.stats);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMeta();
  }, []);

  const refreshActiveTab = () => {
    if (activeTab === 'layaways') loadLayaways();
    else loadGiftCards();
  };

  useEffect(() => {
    refreshActiveTab();
  }, [activeTab, branchId, statusFilter, expiryFilter]);

  const handleExpireOverdue = async () => {
    if (saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await layawayService.expireOverdue();
      setNotice(res.message || 'Apartados vencidos procesados y stock liberado.');
      loadLayaways();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async (code) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(''), 1800);
    } catch {
      // ignore
    }
  };

  const handleExportGiftCardsCsv = () => {
    if (giftCards.length === 0) return;
    const headers = ['Codigo', 'Titular', 'Sucursal', 'Saldo Inicial', 'Saldo Actual', 'Vence', 'Estado'];
    const rows = giftCards.map((c) => [
      c.code,
      c.customer_name || 'Portador',
      c.branch_name || 'General',
      Number(c.initial_balance).toFixed(2),
      Number(c.current_balance).toFixed(2),
      c.expires_at || 'Sin vencimiento',
      GC_STATUS_META[c.status]?.label || c.status,
    ]);
    const csv = [headers, ...rows]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'safmoda-gift-cards.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <header className="admin-header">
        <div>
          <h1>Apartados y Gift Cards</h1>
          <p>Seguimiento de prendas reservadas, abonos, liberación de inventario y tarjetas de regalo.</p>
        </div>
        <div className="admin-actions-row">
          {activeTab === 'gift-cards' && (
            <button
              type="button"
              className="admin-btn"
              disabled={giftCards.length === 0}
              onClick={handleExportGiftCardsCsv}
            >
              Exportar CSV
            </button>
          )}
          <button
            type="button"
            className="admin-btn"
            onClick={() => setFiltersOpen((prev) => !prev)}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M3 4h18l-7 8v6l-4 2v-8L3 4z" strokeLinejoin="round" />
            </svg>
            Filtros
          </button>
          {activeTab === 'layaways' ? (
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              onClick={() => setNewLayawayOpen(true)}
            >
              + Nuevo Apartado
            </button>
          ) : (
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              onClick={() => setNewGcOpen(true)}
            >
              + Emitir Gift Card
            </button>
          )}
        </div>
      </header>

      {/* Tabs */}
      <div className="admin-tabs">
        <button
          type="button"
          className={`admin-tab ${activeTab === 'layaways' ? 'is-active' : ''}`}
          onClick={() => {
            setActiveTab('layaways');
            setStatusFilter('');
            setExpiryFilter('');
          }}
        >
          Apartados y Reservas
        </button>
        <button
          type="button"
          className={`admin-tab ${activeTab === 'gift-cards' ? 'is-active' : ''}`}
          onClick={() => {
            setActiveTab('gift-cards');
            setStatusFilter('');
          }}
        >
          Gift Cards (Tarjetas de Regalo)
        </button>
      </div>

      {/* KPIs */}
      {activeTab === 'layaways' ? (
        <section className="admin-kpi-grid">
          {loading ? (
            <>
              <div className="lw-skeleton-kpi" />
              <div className="lw-skeleton-kpi" />
              <div className="lw-skeleton-kpi" />
              <div className="lw-skeleton-kpi" />
            </>
          ) : (
            <>
              <article className="admin-kpi-card">
                <span className="admin-kpi-label">Apartados Activos</span>
                <strong className="admin-kpi-value">{layawayStats.active}</strong>
                <span className="admin-subtext">Liquidados: {layawayStats.completed}</span>
              </article>
              <article className="admin-kpi-card">
                <span className="admin-kpi-label">Total Comprometido</span>
                <strong className="admin-kpi-value">
                  Bs. {Number(layawayStats.total_committed).toFixed(2)}
                </strong>
                <span className="admin-subtext">
                  Abonado: Bs. {Number(layawayStats.total_paid).toFixed(2)}
                </span>
              </article>
              <article className="admin-kpi-card">
                <span className="admin-kpi-label">Saldo por Cobrar</span>
                <strong className="admin-kpi-value">
                  Bs. {Number(layawayStats.total_balance_due).toFixed(2)}
                </strong>
              </article>
              <article className="admin-kpi-card">
                <span className="admin-kpi-label">Vencidos / Por Vencer</span>
                <strong className="admin-kpi-value">
                  {layawayStats.overdue_active} / {layawayStats.expiring_soon}
                </strong>
                <span className="admin-subtext">Histórico vencidos: {layawayStats.expired}</span>
              </article>
            </>
          )}
        </section>
      ) : (
        <section className="admin-kpi-grid">
          {loading ? (
            <>
              <div className="lw-skeleton-kpi" />
              <div className="lw-skeleton-kpi" />
              <div className="lw-skeleton-kpi" />
              <div className="lw-skeleton-kpi" />
            </>
          ) : (
            <>
              <article className="admin-kpi-card">
                <span className="admin-kpi-label">Gift Cards Activas</span>
                <strong className="admin-kpi-value">{gcStats.active}</strong>
                <span className="admin-subtext">Total emitidas: {gcStats.total}</span>
              </article>
              <article className="admin-kpi-card">
                <span className="admin-kpi-label">Saldo Circulante</span>
                <strong className="admin-kpi-value">
                  Bs. {Number(gcStats.total_current_balance).toFixed(2)}
                </strong>
              </article>
              <article className="admin-kpi-card">
                <span className="admin-kpi-label">Total Emitido</span>
                <strong className="admin-kpi-value">
                  Bs. {Number(gcStats.total_issued_amount).toFixed(2)}
                </strong>
              </article>
              <article className="admin-kpi-card">
                <span className="admin-kpi-label">Total Canjeado</span>
                <strong className="admin-kpi-value">
                  Bs. {Number(gcStats.total_redeemed_amount).toFixed(2)}
                </strong>
                <span className="admin-subtext">Agotadas: {gcStats.depleted}</span>
              </article>
            </>
          )}
        </section>
      )}

      {activeTab === 'layaways' && !loading && layawayStats.overdue_active > 0 && (
        <div className="lw-overdue-banner">
          <span>
            Hay <strong>{layawayStats.overdue_active} apartado(s) vencido(s)</strong> que aún mantienen
            mercadería reservada.
          </span>
          <button
            type="button"
            className="admin-btn admin-btn-sm admin-btn-danger"
            disabled={saving}
            onClick={handleExpireOverdue}
          >
            {saving ? 'Procesando...' : 'Procesar Vencidos y Liberar Stock'}
          </button>
        </div>
      )}

      {error && <div className="admin-alert">{error}</div>}
      {notice && <div className="admin-badge">{notice}</div>}

      {/* Filtros */}
      {filtersOpen && (
        <div className="admin-toolbar">
          <input
            className="admin-input"
            placeholder={
              activeTab === 'layaways'
                ? 'Buscar por Nº RES-, cliente, teléfono o SKU...'
                : 'Buscar por código Gift Card o titular...'
            }
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') refreshActiveTab();
            }}
          />
          <CustomSelect
            value={branchId}
            onChange={setBranchId}
            options={[
              { value: '', label: 'Todas las sucursales' },
              ...(meta.branches || []).map((b) => ({
                value: String(b.id),
                label: `${b.name} (${b.code})`,
              })),
            ]}
          />
          {activeTab === 'layaways' ? (
            <>
              <CustomSelect
                value={statusFilter}
                onChange={setStatusFilter}
                options={[
                  { value: '', label: 'Todos los estados' },
                  { value: 'active', label: 'Activos' },
                  { value: 'completed', label: 'Liquidados' },
                  { value: 'expired', label: 'Vencidos' },
                  { value: 'cancelled', label: 'Cancelados' },
                ]}
              />
              <CustomSelect
                value={expiryFilter}
                onChange={setExpiryFilter}
                options={[
                  { value: '', label: 'Cualquier vencimiento' },
                  { value: 'expiring_soon', label: 'Por vencer (próximos 3 días)' },
                  { value: 'overdue', label: 'Vencidos sin procesar' },
                ]}
              />
            </>
          ) : (
            <CustomSelect
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: '', label: 'Todos los estados' },
                { value: 'active', label: 'Activas' },
                { value: 'depleted', label: 'Agotadas' },
                { value: 'expired', label: 'Vencidas' },
                { value: 'cancelled', label: 'Anuladas' },
              ]}
            />
          )}
          <button type="button" className="admin-btn admin-btn-primary" onClick={refreshActiveTab}>
            Buscar
          </button>
        </div>
      )}

      {/* TAB 1: APARTADOS */}
      {activeTab === 'layaways' && (
        <section className="admin-panel">
          <div className="admin-table-wrap">
            {loading ? (
              <div>
                <div className="lw-skeleton-row" />
                <div className="lw-skeleton-row" />
                <div className="lw-skeleton-row" />
              </div>
            ) : layaways.length === 0 ? (
              <p className="admin-empty">
                No se encontraron apartados con los filtros actuales. Puedes crear uno aquí o desde el POS.
              </p>
            ) : (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Apartado</th>
                    <th>Cliente</th>
                    <th>Sucursal</th>
                    <th>Prendas</th>
                    <th>Progreso / Saldo</th>
                    <th>Vencimiento</th>
                    <th>Estado</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {layaways.map((l) => {
                    const st = LAYAWAY_STATUS_META[l.status] || { label: l.status, cls: '' };
                    return (
                      <tr key={l.id}>
                        <td>
                          <span className="admin-code-tag">{l.layaway_number}</span>
                          {l.sale_number && (
                            <span className="admin-subtext">Venta: {l.sale_number}</span>
                          )}
                        </td>
                        <td>
                          <strong>{l.customer_name}</strong>
                          <span className="admin-subtext">{l.customer_phone || 'Sin teléfono'}</span>
                        </td>
                        <td>
                          <strong>{l.branch_name}</strong>
                          <span className="admin-subtext">{l.warehouse_name}</span>
                        </td>
                        <td>
                          <strong>{l.units_count} u.</strong>
                          <span className="admin-subtext">{l.items_count} ítem(s)</span>
                        </td>
                        <td>
                          <div className="lw-progress-wrap">
                            <progress className="lw-progress" value={l.progress_pct} max="100" />
                            <div className="lw-progress-meta">
                              <span>
                                Bs. {Number(l.paid_amount).toFixed(2)} / {Number(l.total_amount).toFixed(2)}
                              </span>
                              <strong>{l.progress_pct}%</strong>
                            </div>
                            {l.balance_due > 0 && l.status === 'active' && (
                              <span className="admin-subtext">
                                Debe: Bs. {Number(l.balance_due).toFixed(2)}
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          <span>{l.expires_date}</span>
                          {l.status === 'active' && (
                            <span className="admin-subtext">
                              {l.is_overdue
                                ? `Vencido (${Math.abs(l.days_left || 0)}d)`
                                : `En ${l.days_left ?? 0}d`}
                            </span>
                          )}
                        </td>
                        <td>
                          <span className={`admin-badge ${st.cls}`}>{st.label}</span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-primary"
                            onClick={() => setDetailLayawayId(l.id)}
                          >
                            {l.status === 'active' ? 'Abonar / Gestionar' : 'Ver Detalle'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {/* TAB 2: GIFT CARDS */}
      {activeTab === 'gift-cards' && (
        <section className="admin-panel">
          <div className="admin-table-wrap">
            {loading ? (
              <div>
                <div className="lw-skeleton-row" />
                <div className="lw-skeleton-row" />
              </div>
            ) : giftCards.length === 0 ? (
              <p className="admin-empty">
                No hay Gift Cards emitidas todavía. Haz clic en &quot;+ Emitir Gift Card&quot; para crear una o un lote.
              </p>
            ) : (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Titular</th>
                    <th>Sucursal</th>
                    <th>Saldo Disponible</th>
                    <th>Vencimiento</th>
                    <th>Estado</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {giftCards.map((c) => {
                    const st = GC_STATUS_META[c.status] || { label: c.status, cls: '' };
                    return (
                      <tr key={c.id}>
                        <td>
                          <button
                            type="button"
                            className="lw-code-copy"
                            onClick={() => handleCopy(c.code)}
                            title="Copiar código"
                          >
                            {c.code}
                          </button>
                          {copiedCode === c.code && (
                            <span className="lw-copied-tag">¡Copiado!</span>
                          )}
                        </td>
                        <td>
                          <strong>{c.customer_name || 'Al Portador'}</strong>
                          {c.customer_phone && (
                            <span className="admin-subtext">{c.customer_phone}</span>
                          )}
                        </td>
                        <td>{c.branch_name || 'Todas'}</td>
                        <td>
                          <div className="lw-progress-wrap">
                            <progress className="lw-progress" value={c.remaining_pct} max="100" />
                            <div className="lw-progress-meta">
                              <strong>Bs. {Number(c.current_balance).toFixed(2)}</strong>
                              <span>de Bs. {Number(c.initial_balance).toFixed(2)}</span>
                            </div>
                          </div>
                        </td>
                        <td>{c.expires_at || 'Sin vencimiento'}</td>
                        <td>
                          <span className={`admin-badge ${st.cls}`}>{st.label}</span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-primary"
                            onClick={() => setDetailGcId(c.id)}
                          >
                            Ver / Movimientos
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {/* Modales */}
      <LayawayFormModal
        isOpen={newLayawayOpen}
        meta={meta}
        onClose={() => setNewLayawayOpen(false)}
        onCreated={() => loadLayaways()}
      />

      <LayawayDetailModal
        layawayId={detailLayawayId}
        paymentMethods={meta.payment_methods}
        onClose={() => setDetailLayawayId(null)}
        onUpdated={() => loadLayaways()}
      />

      <GiftCardFormModal
        isOpen={newGcOpen}
        branches={meta.branches}
        customers={meta.customers}
        onClose={() => setNewGcOpen(false)}
        onCreated={() => loadGiftCards()}
      />

      <GiftCardDetailModal
        cardId={detailGcId}
        onClose={() => setDetailGcId(null)}
        onUpdated={() => loadGiftCards()}
      />
    </>
  );
}
