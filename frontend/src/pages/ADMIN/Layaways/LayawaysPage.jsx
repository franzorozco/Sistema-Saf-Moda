import { useEffect, useMemo, useState } from 'react';
import ConfirmModal from '../../../components/ConfirmModal';
import CustomSelect from '../../../components/CustomSelect';
import { layawayService } from '../../../services/admin/layawayService';
import GiftCardBatchModal from './GiftCardBatchModal';
import GiftCardDetailModal from './GiftCardDetailModal';
import GiftCardFormModal from './GiftCardFormModal';
import LayawayDetailModal from './LayawayDetailModal';
import LayawayFormModal from './LayawayFormModal';
import {
  formatDate,
  formatMoney,
  GIFT_CARD_STATUS_LABELS,
  LAYAWAY_STATUS_LABELS,
} from './layawayHelpers';
import './layaways.css';

export default function LayawaysPage() {
  const [activeTab, setActiveTab] = useState('layaways'); // 'layaways' | 'gift-cards'

  const [meta, setMeta] = useState({
    branches: [],
    customers: [],
    employees: [],
    payment_methods: [],
    stock_items: [],
    default_layaway_days: 15,
  });

  const [layaways, setLayaways] = useState([]);
  const [stats, setStats] = useState({
    active_count: 0,
    overdue_count: 0,
    total_reserved_value: 0,
    total_collected_active: 0,
    total_balance_due: 0,
    completed_count: 0,
    active_gift_cards_count: 0,
    active_gift_cards_balance: 0,
  });

  const [giftCards, setGiftCards] = useState([]);
  const [gcSummary, setGcSummary] = useState({
    total_count: 0,
    active_count: 0,
    total_issued_amount: 0,
    total_available_balance: 0,
    total_redeemed_amount: 0,
  });

  const [loading, setLoading] = useState(false);
  const [gcLoading, setGcLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [copiedCode, setCopiedCode] = useState('');

  // Filtros Apartados
  const [search, setSearch] = useState('');
  const [filterBranchId, setFilterBranchId] = useState('');
  const [filterStatus, setFilterStatus] = useState('');

  // Filtros Gift Cards
  const [gcSearch, setGcSearch] = useState('');
  const [gcBranchId, setGcBranchId] = useState('');
  const [gcStatus, setGcStatus] = useState('');

  // Modales
  const [formOpen, setFormOpen] = useState(false);
  const [detailLayawayId, setDetailLayawayId] = useState(null);
  const [expireConfirmOpen, setExpireConfirmOpen] = useState(false);

  const [gcFormOpen, setGcFormOpen] = useState(false);
  const [gcBatchOpen, setGcBatchOpen] = useState(false);
  const [detailGcId, setDetailGcId] = useState(null);

  const loadMeta = async () => {
    try {
      const res = await layawayService.getMeta();
      if (res.data) setMeta(res.data);
    } catch (err) {
      setError(err.message || 'No se pudieron cargar los datos base.');
    }
  };

  const loadLayaways = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await layawayService.getAll({
        branch_id: filterBranchId,
        status: filterStatus,
      });
      setLayaways(res.data?.items || []);
      if (res.data?.stats) setStats(res.data.stats);
    } catch (err) {
      setError(err.message || 'No se pudieron cargar los apartados.');
    } finally {
      setLoading(false);
    }
  };

  const loadGiftCards = async () => {
    setGcLoading(true);
    setError('');
    try {
      const res = await layawayService.getGiftCards({
        branch_id: gcBranchId,
        status: gcStatus,
      });
      setGiftCards(res.data?.items || []);
      if (res.data?.summary) setGcSummary(res.data.summary);
    } catch (err) {
      setError(err.message || 'No se pudieron cargar las Gift Cards.');
    } finally {
      setGcLoading(false);
    }
  };

  useEffect(() => {
    loadMeta();
  }, []);

  useEffect(() => {
    loadLayaways();
  }, [filterBranchId, filterStatus]);

  useEffect(() => {
    if (activeTab === 'gift-cards') {
      loadGiftCards();
    }
  }, [activeTab, gcBranchId, gcStatus]);

  const filteredLayaways = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return layaways;
    return layaways.filter((l) => {
      const custName = (l.customer?.full_name || '').toLowerCase();
      const custDoc = (l.customer?.document_number || '').toLowerCase();
      const custPhone = (l.customer?.phone || '').toLowerCase();
      const skuMatch = (l.items || []).some(
        (it) =>
          (it.sku || '').toLowerCase().includes(term) ||
          (it.product_name || '').toLowerCase().includes(term)
      );
      return (
        (l.layaway_number || '').toLowerCase().includes(term) ||
        custName.includes(term) ||
        custDoc.includes(term) ||
        custPhone.includes(term) ||
        skuMatch
      );
    });
  }, [layaways, search]);

  const filteredGiftCards = useMemo(() => {
    const term = gcSearch.trim().toLowerCase();
    if (!term) return giftCards;
    return giftCards.filter(
      (gc) =>
        (gc.code || '').toLowerCase().includes(term) ||
        (gc.customer_name || '').toLowerCase().includes(term)
    );
  }, [giftCards, gcSearch]);

  const handleLayawayCreated = (data) => {
    if (data?.layaway) {
      setLayaways((prev) => [data.layaway, ...prev]);
    }
    if (data?.stats) setStats(data.stats);
    setSuccessMsg(`Apartado ${data?.layaway?.layaway_number || ''} creado y stock reservado.`);
    loadMeta();
    setTimeout(() => setSuccessMsg(''), 4000);
  };

  const handleLayawayMutated = (updated, nextStats) => {
    if (updated) {
      setLayaways((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
    }
    if (nextStats) setStats(nextStats);
    loadMeta();
  };

  const handleExpireOverdue = async () => {
    setError('');
    try {
      const res = await layawayService.expireOverdue({ refund_to_store_credit: false });
      setSuccessMsg(res.message || 'Apartados vencidos procesados.');
      if (res.data?.stats) setStats(res.data.stats);
      loadLayaways();
      loadMeta();
      setTimeout(() => setSuccessMsg(''), 4500);
    } catch (err) {
      setError(err.message || 'No se pudieron liberar los apartados vencidos.');
    }
  };

  const handleCopy = async (code) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(''), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <section className="admin-panel">
      <header className="admin-header">
        <div>
          <h1>Apartados y Gift Cards</h1>
          <p>
            Reservas de prendas con seña, control de stock apartado, abonos mixtos y tarjetas de regalo.
          </p>
        </div>
        <div className="admin-actions-row">
          <button type="button" className="admin-btn" onClick={() => setGcFormOpen(true)}>
            + Nueva Gift Card
          </button>
          <button type="button" className="admin-btn" onClick={() => setGcBatchOpen(true)}>
            Lote Gift Cards
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-primary"
            onClick={() => setFormOpen(true)}
          >
            + Nuevo Apartado
          </button>
        </div>
      </header>

      {/* KPIs */}
      <div className="admin-kpi-grid">
        <div className="admin-kpi-card">
          <span className="admin-kpi-label">Apartados Activos</span>
          <strong className="admin-kpi-value">{stats.active_count}</strong>
          <span className="admin-subtext">
            {stats.overdue_count > 0 ? `${stats.overdue_count} vencido(s)` : `${stats.completed_count} liquidados en total`}
          </span>
        </div>
        <div className="admin-kpi-card">
          <span className="admin-kpi-label">Saldo por Cobrar</span>
          <strong className="admin-kpi-value">{formatMoney(stats.total_balance_due)}</strong>
          <span className="admin-subtext">Valor reservado: {formatMoney(stats.total_reserved_value)}</span>
        </div>
        <div className="admin-kpi-card">
          <span className="admin-kpi-label">Adelantos Recaudados</span>
          <strong className="admin-kpi-value">{formatMoney(stats.total_collected_active)}</strong>
          <span className="admin-subtext">En reservas activas</span>
        </div>
        <div className="admin-kpi-card">
          <span className="admin-kpi-label">Gift Cards Activas</span>
          <strong className="admin-kpi-value">{formatMoney(stats.active_gift_cards_balance)}</strong>
          <span className="admin-subtext">{stats.active_gift_cards_count} tarjeta(s) con saldo</span>
        </div>
      </div>

      {error && <div className="admin-alert">{error}</div>}
      {successMsg && <div className="lay-alert-success">{successMsg}</div>}

      {stats.overdue_count > 0 && activeTab === 'layaways' && (
        <div className="lay-alert-banner">
          <span>
            Tienes <strong>{stats.overdue_count} apartado(s) vencido(s)</strong> reteniendo stock en inventario.
          </span>
          <button
            type="button"
            className="admin-btn admin-btn-sm admin-btn-danger"
            onClick={() => setExpireConfirmOpen(true)}
          >
            Liberar Stock Vencido
          </button>
        </div>
      )}

      {/* TABS */}
      <div className="admin-tabs">
        <button
          type="button"
          className={`admin-tab ${activeTab === 'layaways' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('layaways')}
        >
          Apartados / Reservas ({stats.active_count})
        </button>
        <button
          type="button"
          className={`admin-tab ${activeTab === 'gift-cards' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('gift-cards')}
        >
          Gift Cards ({stats.active_gift_cards_count})
        </button>
      </div>

      {/* TAB 1: APARTADOS */}
      {activeTab === 'layaways' && (
        <div className="admin-panel">
          <div className="lay-section">
            <div className="lay-toolbar-3">
              <div className="admin-field">
                <label>Buscar (código RES-, cliente, CI, teléfono o SKU)</label>
                <input
                  className="admin-input"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Ej. RES-00001, Ana, P0001..."
                />
              </div>
              <div className="admin-field">
                <label>Sucursal</label>
                <CustomSelect
                  value={filterBranchId}
                  onChange={setFilterBranchId}
                  placeholder="Todas"
                  options={[
                    { value: '', label: 'Todas las sucursales' },
                    ...(meta.branches || []).map((b) => ({ value: String(b.id), label: b.name })),
                  ]}
                />
              </div>
              <div className="admin-field">
                <label>Estado</label>
                <CustomSelect
                  value={filterStatus}
                  onChange={setFilterStatus}
                  placeholder="Todos"
                  options={[
                    { value: '', label: 'Todos los estados' },
                    { value: 'active', label: 'Activos' },
                    { value: 'overdue', label: 'Vencidos (activos)' },
                    { value: 'expiring_soon', label: 'Por vencer (3 días)' },
                    { value: 'completed', label: 'Liquidados' },
                    { value: 'expired', label: 'Expirados' },
                    { value: 'cancelled', label: 'Cancelados' },
                  ]}
                />
              </div>
            </div>
          </div>

          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Cliente</th>
                  <th>Prendas</th>
                  <th>Progreso de Pago</th>
                  <th>Vencimiento</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={7} className="admin-empty">
                      Cargando apartados...
                    </td>
                  </tr>
                ) : filteredLayaways.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="admin-empty">
                      No se encontraron apartados. Crea uno con &ldquo;+ Nuevo Apartado&rdquo;.
                    </td>
                  </tr>
                ) : (
                  filteredLayaways.map((l) => {
                    const effectiveStatus = l.is_overdue ? 'overdue' : l.status;
                    const unitsCount = (l.items || []).reduce((acc, it) => acc + it.quantity, 0);
                    return (
                      <tr key={l.id}>
                        <td>
                          <span className="admin-code-tag">{l.layaway_number}</span>
                          <span className="admin-subtext">{l.branch?.name}</span>
                        </td>
                        <td>
                          <strong>{l.customer?.full_name || 'Cliente'}</strong>
                          <span className="admin-subtext">
                            {l.customer?.phone || l.customer?.document_number || l.customer?.customer_code}
                          </span>
                        </td>
                        <td>
                          <strong>{unitsCount} prenda(s)</strong>
                          <span className="admin-subtext">
                            {(l.items || [])[0]?.product_name || '—'}
                            {(l.items || []).length > 1 ? ` +${l.items.length - 1}` : ''}
                          </span>
                        </td>
                        <td>
                          <div className="lay-progress-wrap">
                            <div className="lay-progress-labels">
                              <span>{formatMoney(l.paid_amount)}</span>
                              <strong>{formatMoney(l.total_amount)}</strong>
                            </div>
                            <div className="lay-progress-track">
                              <div
                                className={`lay-progress-fill ${
                                  l.progress_percent >= 100
                                    ? 'is-complete'
                                    : l.progress_percent < 30
                                      ? 'is-low'
                                      : ''
                                }`}
                                style={{ width: `${l.progress_percent}%` }}
                              />
                            </div>
                            {l.balance_due > 0 && (
                              <span className="admin-subtext">Saldo: {formatMoney(l.balance_due)}</span>
                            )}
                          </div>
                        </td>
                        <td>
                          <span>{formatDate(l.expires_at)}</span>
                          {l.status === 'active' && (
                            <span className="admin-subtext" style={{ color: l.is_overdue ? 'var(--admin-danger)' : undefined }}>
                              {l.is_overdue
                                ? `Vencido hace ${Math.abs(l.days_remaining || 0)} día(s)`
                                : l.days_remaining === 0
                                  ? 'Vence hoy'
                                  : `Faltan ${l.days_remaining} día(s)`}
                            </span>
                          )}
                        </td>
                        <td>
                          <span className={`lay-status-pill is-${effectiveStatus}`}>
                            {LAYAWAY_STATUS_LABELS[effectiveStatus] || effectiveStatus}
                          </span>
                        </td>
                        <td>
                          <div className="admin-actions-row">
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm admin-btn-ghost"
                              onClick={() => setDetailLayawayId(l.id)}
                            >
                              {l.status === 'active' ? 'Ver / Abonar' : 'Ver'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: GIFT CARDS */}
      {activeTab === 'gift-cards' && (
        <div className="admin-panel">
          <div className="lay-section">
            <div className="lay-toolbar-3">
              <div className="admin-field">
                <label>Buscar por código o titular</label>
                <input
                  className="admin-input"
                  value={gcSearch}
                  onChange={(e) => setGcSearch(e.target.value)}
                  placeholder="Ej. GC-XXXX-XXXX o nombre del cliente..."
                />
              </div>
              <div className="admin-field">
                <label>Sucursal emisora</label>
                <CustomSelect
                  value={gcBranchId}
                  onChange={setGcBranchId}
                  placeholder="Todas"
                  options={[
                    { value: '', label: 'Todas las sucursales' },
                    ...(meta.branches || []).map((b) => ({ value: String(b.id), label: b.name })),
                  ]}
                />
              </div>
              <div className="admin-field">
                <label>Estado</label>
                <CustomSelect
                  value={gcStatus}
                  onChange={setGcStatus}
                  placeholder="Todos"
                  options={[
                    { value: '', label: 'Todos los estados' },
                    { value: 'active', label: 'Activas' },
                    { value: 'depleted', label: 'Agotadas' },
                    { value: 'expired', label: 'Vencidas' },
                    { value: 'cancelled', label: 'Anuladas' },
                  ]}
                />
              </div>
            </div>
            <div className="lay-section-hint">
              Total emitido: <strong>{formatMoney(gcSummary.total_issued_amount)}</strong> · Canjeado:{' '}
              <strong>{formatMoney(gcSummary.total_redeemed_amount)}</strong> · Disponible:{' '}
              <strong>{formatMoney(gcSummary.total_available_balance)}</strong>
            </div>
          </div>

          <div className="admin-table-wrap">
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
                {gcLoading ? (
                  <tr>
                    <td colSpan={7} className="admin-empty">
                      Cargando Gift Cards...
                    </td>
                  </tr>
                ) : filteredGiftCards.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="admin-empty">
                      No hay Gift Cards registradas. Emite una con &ldquo;+ Nueva Gift Card&rdquo;.
                    </td>
                  </tr>
                ) : (
                  filteredGiftCards.map((gc) => (
                    <tr key={gc.id}>
                      <td>
                        <div className="lay-gc-code-wrap">
                          <span className="lay-gc-code">{gc.code}</span>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-ghost"
                            onClick={() => handleCopy(gc.code)}
                          >
                            {copiedCode === gc.code ? 'Copiado' : 'Copiar'}
                          </button>
                        </div>
                      </td>
                      <td>{gc.customer_name || <span className="admin-subtext">Al portador</span>}</td>
                      <td>{gc.branch_name || 'Global'}</td>
                      <td>
                        <div className="lay-progress-wrap">
                          <div className="lay-progress-labels">
                            <strong>{formatMoney(gc.current_balance)}</strong>
                            <span>de {formatMoney(gc.initial_balance)}</span>
                          </div>
                          <div className="lay-progress-track">
                            <div
                              className={`lay-progress-fill ${gc.remaining_percent > 0 ? 'is-complete' : 'is-low'}`}
                              style={{ width: `${gc.remaining_percent}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td>{gc.expires_at ? formatDate(gc.expires_at) : 'Sin vencimiento'}</td>
                      <td>
                        <span className={`lay-status-pill is-${gc.effective_status}`}>
                          {GIFT_CARD_STATUS_LABELS[gc.effective_status] || gc.effective_status}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-ghost"
                          onClick={() => setDetailGcId(gc.id)}
                        >
                          Ver / Ajustar
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODALES */}
      <LayawayFormModal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        meta={meta}
        onCreated={handleLayawayCreated}
      />

      <LayawayDetailModal
        layawayId={detailLayawayId}
        paymentMethods={meta.payment_methods || []}
        onClose={() => setDetailLayawayId(null)}
        onMutated={handleLayawayMutated}
      />

      <GiftCardFormModal
        isOpen={gcFormOpen}
        onClose={() => setGcFormOpen(false)}
        branches={meta.branches || []}
        customers={meta.customers || []}
        onCreated={(data) => {
          if (data?.gift_card) setGiftCards((prev) => [data.gift_card, ...prev]);
          if (data?.summary) setGcSummary(data.summary);
          setActiveTab('gift-cards');
          setSuccessMsg(`Gift Card ${data?.gift_card?.code || ''} emitida.`);
          loadLayaways();
          setTimeout(() => setSuccessMsg(''), 4000);
        }}
      />

      <GiftCardBatchModal
        isOpen={gcBatchOpen}
        onClose={() => setGcBatchOpen(false)}
        branches={meta.branches || []}
        onGenerated={(data) => {
          if (data?.items) setGiftCards((prev) => [...data.items, ...prev]);
          if (data?.summary) setGcSummary(data.summary);
          setActiveTab('gift-cards');
          loadLayaways();
        }}
      />

      <GiftCardDetailModal
        giftCardId={detailGcId}
        onClose={() => setDetailGcId(null)}
        onMutated={(updated, nextSummary) => {
          if (updated) {
            setGiftCards((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
          }
          if (nextSummary) setGcSummary(nextSummary);
          loadLayaways();
        }}
      />

      <ConfirmModal
        isOpen={expireConfirmOpen}
        onClose={() => setExpireConfirmOpen(false)}
        eyebrow="Control de Stock"
        title="¿Liberar stock de apartados vencidos?"
        message={`Se marcarán como expirados los ${stats.overdue_count} apartado(s) vencido(s) y sus prendas reservadas volverán al stock disponible para la venta.`}
        confirmLabel="Liberar Stock"
        variant="danger"
        onConfirm={handleExpireOverdue}
      />
    </section>
  );
}
