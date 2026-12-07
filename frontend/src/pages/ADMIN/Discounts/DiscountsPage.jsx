import { useEffect, useState } from 'react';
import ConfirmModal from '../../../components/ConfirmModal';
import CustomSelect from '../../../components/CustomSelect';
import { discountService } from '../../../services/admin/discountService';
import CouponBatchModal from './CouponBatchModal';
import CouponFormModal from './CouponFormModal';
import DiscountFormModal from './DiscountFormModal';
import './discounts.css';

const LIFECYCLE_META = {
  active: { label: 'Vigente', cls: 'ds-badge-live' },
  scheduled: { label: 'Programada', cls: 'ds-badge-scheduled' },
  expired: { label: 'Vencida', cls: 'ds-badge-expired' },
  inactive: { label: 'Pausada', cls: 'admin-badge-muted' },
  archived: { label: 'Archivada', cls: 'ds-badge-danger' },
};

const APPLIES_TO_LABELS = {
  entire_order: 'Todo el carrito',
  departments: 'Departamentos',
  categories: 'Categorías',
  products: 'Productos',
  variants: 'Variantes SKU',
};

function formatBenefit(d) {
  if (d.discount_type === 'percentage') {
    return `${Number(d.discount_value)}% OFF${
      d.max_discount_amount ? ` (Tope Bs. ${Number(d.max_discount_amount).toFixed(0)})` : ''
    }`;
  }
  if (d.discount_type === 'fixed_amount') {
    return `- Bs. ${Number(d.discount_value).toFixed(2)}`;
  }
  if (d.discount_type === 'buy_x_get_y') {
    const buy = d.buy_quantity || 2;
    const get = d.get_quantity || 1;
    return `Lleva ${buy}, Gratis ${get}`;
  }
  if (d.discount_type === 'fixed_price') {
    return `Precio Fijo Bs. ${Number(d.discount_value).toFixed(2)}`;
  }
  return String(d.discount_value);
}

function formatDateTime(val) {
  if (!val) return 'Sin vencimiento';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return val;
  return d.toLocaleString('es-BO', { dateStyle: 'short', timeStyle: 'short' });
}

export default function DiscountsPage() {
  const [activeTab, setActiveTab] = useState('discounts'); // 'discounts' | 'coupons' | 'simulator' | 'redemptions'
  const [meta, setMeta] = useState({
    branches: [],
    departments: [],
    categories: [],
    products: [],
    variants: [],
    customers: [],
    discount_types: [],
    applies_to_options: [],
    customer_tiers: [],
  });

  // Tab 1: Campañas / Descuentos
  const [discounts, setDiscounts] = useState([]);
  const [stats, setStats] = useState({
    total_discounts: 0,
    live_discounts: 0,
    scheduled_discounts: 0,
    archived_discounts: 0,
    active_coupons: 0,
    total_coupons: 0,
    total_redemptions: 0,
    total_saved: 0,
  });

  // Tab 2: Cupones
  const [coupons, setCoupons] = useState([]);
  const [couponStats, setCouponStats] = useState({
    total: 0,
    active: 0,
    exhausted: 0,
    total_uses: 0,
  });
  const [copiedCode, setCopiedCode] = useState('');

  // Tab 3: Simulador en vivo
  const [simBranchId, setSimBranchId] = useState('');
  const [simCustomerId, setSimCustomerId] = useState('');
  const [simTier, setSimTier] = useState('regular');
  const [simCouponCode, setSimCouponCode] = useState('');
  const [simVariantId, setSimVariantId] = useState('');
  const [simQty, setSimQty] = useState('1');
  const [simPrice, setSimPrice] = useState('150');
  const [simCart, setSimCart] = useState([]);
  const [simResult, setSimResult] = useState(null);
  const [simLoading, setSimLoading] = useState(false);

  // Tab 4: Canjes
  const [redemptions, setRedemptions] = useState([]);
  const [redemptionStats, setRedemptionStats] = useState({
    total_count: 0,
    total_saved: 0,
    with_coupon: 0,
  });

  // Filtros
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [couponDiscountFilter, setCouponDiscountFilter] = useState('');
  const [couponStatusFilter, setCouponStatusFilter] = useState('');

  // Modales
  const [discountModalOpen, setDiscountModalOpen] = useState(false);
  const [editingDiscount, setEditingDiscount] = useState(null);
  const [couponModalOpen, setCouponModalOpen] = useState(false);
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const loadMeta = async () => {
    try {
      const res = await discountService.getMeta();
      const m = res.data || {};
      setMeta(m);
      if (m.branches?.length && !simBranchId) {
        const main = m.branches.find((b) => b.is_main) || m.branches[0];
        setSimBranchId(String(main.id));
      }
      if (m.variants?.length && simCart.length === 0) {
        const firstVar = m.variants[0];
        setSimCart([
          {
            id: `sim-${firstVar.id}`,
            variant_id: firstVar.id,
            label: `${firstVar.sku} · ${firstVar.product_name} (${firstVar.variant_label})`,
            quantity: 1,
            unit_price: Number(firstVar.base_price || 150),
          },
        ]);
      }
    } catch (err) {
      setError(err.message);
    }
  };

  const loadDiscounts = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await discountService.getAll({
        search: search.trim(),
        discount_type: typeFilter,
        status: statusFilter,
        include_deleted: statusFilter === 'archived' ? '1' : '',
      });
      setDiscounts(res.data?.items || []);
      if (res.data?.stats) setStats(res.data.stats);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const loadCoupons = async () => {
    setLoading(true);
    setError('');
    try {
      const [cRes, dRes] = await Promise.all([
        discountService.getCoupons({
          search: search.trim(),
          discount_id: couponDiscountFilter,
          status: couponStatusFilter,
        }),
        discounts.length === 0 ? discountService.getAll() : Promise.resolve(null),
      ]);
      setCoupons(cRes.data?.items || []);
      if (cRes.data?.stats) setCouponStats(cRes.data.stats);
      if (dRes?.data?.items) setDiscounts(dRes.data.items);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const loadRedemptions = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await discountService.getRedemptions();
      setRedemptions(res.data?.items || []);
      if (res.data?.stats) setRedemptionStats(res.data.stats);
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
    if (activeTab === 'discounts') loadDiscounts();
    else if (activeTab === 'coupons') loadCoupons();
    else if (activeTab === 'redemptions') loadRedemptions();
  };

  useEffect(() => {
    refreshActiveTab();
  }, [activeTab, typeFilter, statusFilter, couponDiscountFilter, couponStatusFilter]);

  const handleToggleDiscountStatus = async (disc) => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await discountService.updateStatus(disc.id, !disc.is_active);
      loadDiscounts();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmArchive = async () => {
    if (!archiveTarget || saving) return;
    setSaving(true);
    setError('');
    try {
      await discountService.remove(archiveTarget.id);
      setArchiveTarget(null);
      loadDiscounts();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreDiscount = async (disc) => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await discountService.restore(disc.id);
      loadDiscounts();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleCoupon = async (coupon) => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await discountService.updateCoupon(coupon.id, { is_active: !coupon.is_active });
      loadCoupons();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCoupon = async (couponId) => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await discountService.deleteCoupon(couponId);
      loadCoupons();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleCopyCode = async (code) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(''), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleExportCouponsCsv = () => {
    if (coupons.length === 0) return;
    const headers = ['Codigo', 'Campana', 'Tipo', 'Valor', 'Usos', 'Limite', 'Estado'];
    const rows = coupons.map((c) => [
      c.code,
      c.discount_name || '',
      c.discount_type || '',
      c.discount_value,
      c.times_used,
      c.usage_limit ?? 'Ilimitado',
      c.is_active ? 'Activo' : 'Inactivo',
    ]);
    const csv = [headers, ...rows]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'safmoda-cupones.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  // Simulador
  const handleAddSimItem = () => {
    const qty = Math.max(1, Number(simQty || 1));
    const v = (meta.variants || []).find((x) => String(x.id) === String(simVariantId));
    const price = v ? Number(v.base_price) : Math.max(0, Number(simPrice || 0));
    const label = v ? `${v.sku} · ${v.product_name} (${v.variant_label})` : 'Prenda personalizada';

    setSimCart((prev) => [
      ...prev,
      {
        id: `sim-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        variant_id: v ? v.id : null,
        label,
        quantity: qty,
        unit_price: price,
      },
    ]);
  };

  const handleRunSimulation = async () => {
    if (simCart.length === 0 || simLoading) return;
    setSimLoading(true);
    setError('');
    try {
      const res = await discountService.simulate({
        branch_id: simBranchId ? Number(simBranchId) : null,
        customer_id: simCustomerId ? Number(simCustomerId) : null,
        customer_tier: simCustomerId ? null : simTier,
        coupon_code: simCouponCode.trim() || null,
        items: simCart.map((it) => ({
          variant_id: it.variant_id,
          quantity: Number(it.quantity),
          unit_price: Number(it.unit_price),
        })),
      });
      setSimResult(res.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setSimLoading(false);
    }
  };

  return (
    <>
      <header className="admin-header">
        <div>
          <h1>Descuentos y Cupones</h1>
          <p>Motor de promociones automáticas, cupones individuales o masivos, simulador y auditoría de canjes.</p>
        </div>
        <div className="admin-actions-row">
          {activeTab === 'coupons' && (
            <>
              <button
                type="button"
                className="admin-btn"
                disabled={coupons.length === 0}
                onClick={handleExportCouponsCsv}
              >
                Exportar Cupones
              </button>
              <button type="button" className="admin-btn" onClick={() => setBatchModalOpen(true)}>
                Generar Lote Masivo
              </button>
              <button
                type="button"
                className="admin-btn admin-btn-primary"
                onClick={() => setCouponModalOpen(true)}
              >
                + Nuevo Cupón
              </button>
            </>
          )}

          {activeTab !== 'simulator' && activeTab !== 'redemptions' && (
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
          )}

          {activeTab !== 'coupons' && (
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              onClick={() => {
                setEditingDiscount(null);
                setDiscountModalOpen(true);
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 5v14M5 12h14" strokeLinecap="round" />
              </svg>
              Nuevo Descuento
            </button>
          )}
        </div>
      </header>

      {/* Pestañas */}
      <div className="admin-tabs">
        <button
          type="button"
          className={`admin-tab ${activeTab === 'discounts' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('discounts')}
        >
          Campañas y Reglas
        </button>
        <button
          type="button"
          className={`admin-tab ${activeTab === 'coupons' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('coupons')}
        >
          Cupones Promocionales
        </button>
        <button
          type="button"
          className={`admin-tab ${activeTab === 'simulator' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('simulator')}
        >
          Simulador en Vivo
        </button>
        <button
          type="button"
          className={`admin-tab ${activeTab === 'redemptions' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('redemptions')}
        >
          Historial de Canjes
        </button>
      </div>

      {/* KPIs */}
      {activeTab === 'discounts' && (
        <section className="admin-kpi-grid">
          {loading ? (
            <>
              <div className="ds-skeleton-kpi" />
              <div className="ds-skeleton-kpi" />
              <div className="ds-skeleton-kpi" />
              <div className="ds-skeleton-kpi" />
            </>
          ) : (
            <>
              <article className="admin-kpi-card">
                <span className="admin-kpi-label">Campañas Vigentes</span>
                <strong className="admin-kpi-value">{stats.live_discounts}</strong>
                <span className="admin-subtext">Total registradas: {stats.total_discounts}</span>
              </article>
              <article className="admin-kpi-card">
                <span className="admin-kpi-label">Programadas / Archivadas</span>
                <strong className="admin-kpi-value">
                  {stats.scheduled_discounts} / {stats.archived_discounts}
                </strong>
              </article>
              <article className="admin-kpi-card">
                <span className="admin-kpi-label">Cupones Activos</span>
                <strong className="admin-kpi-value">{stats.active_coupons}</strong>
                <span className="admin-subtext">Total cupones: {stats.total_coupons}</span>
              </article>
              <article className="admin-kpi-card">
                <span className="admin-kpi-label">Ahorro Aplicado en Ventas</span>
                <strong className="admin-kpi-value">Bs. {Number(stats.total_saved).toFixed(2)}</strong>
                <span className="admin-subtext">{stats.total_redemptions} aplicación(es)</span>
              </article>
            </>
          )}
        </section>
      )}

      {activeTab === 'coupons' && (
        <section className="admin-kpi-grid">
          <article className="admin-kpi-card">
            <span className="admin-kpi-label">Cupones Listados</span>
            <strong className="admin-kpi-value">{couponStats.total}</strong>
          </article>
          <article className="admin-kpi-card">
            <span className="admin-kpi-label">Cupones Activos</span>
            <strong className="admin-kpi-value">{couponStats.active}</strong>
          </article>
          <article className="admin-kpi-card">
            <span className="admin-kpi-label">Agotados</span>
            <strong className="admin-kpi-value">{couponStats.exhausted}</strong>
          </article>
          <article className="admin-kpi-card">
            <span className="admin-kpi-label">Canjes Totales</span>
            <strong className="admin-kpi-value">{couponStats.total_uses}</strong>
          </article>
        </section>
      )}

      {activeTab === 'redemptions' && (
        <section className="admin-kpi-grid">
          <article className="admin-kpi-card">
            <span className="admin-kpi-label">Aplicaciones Registradas</span>
            <strong className="admin-kpi-value">{redemptionStats.total_count}</strong>
          </article>
          <article className="admin-kpi-card">
            <span className="admin-kpi-label">Total Descontado</span>
            <strong className="admin-kpi-value">
              Bs. {Number(redemptionStats.total_saved).toFixed(2)}
            </strong>
          </article>
          <article className="admin-kpi-card">
            <span className="admin-kpi-label">Canjes con Cupón</span>
            <strong className="admin-kpi-value">{redemptionStats.with_coupon}</strong>
          </article>
          <article className="admin-kpi-card">
            <span className="admin-kpi-label">Descuentos Automáticos</span>
            <strong className="admin-kpi-value">
              {Math.max(0, redemptionStats.total_count - redemptionStats.with_coupon)}
            </strong>
          </article>
        </section>
      )}

      {error && <div className="admin-alert">{error}</div>}

      {/* Filtros */}
      {filtersOpen && (activeTab === 'discounts' || activeTab === 'coupons') && (
        <div className="admin-toolbar">
          <input
            className="admin-input"
            placeholder={
              activeTab === 'discounts'
                ? 'Buscar por nombre, código o descripción...'
                : 'Buscar por código de cupón o campaña...'
            }
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') refreshActiveTab();
            }}
          />

          {activeTab === 'discounts' ? (
            <>
              <CustomSelect
                value={typeFilter}
                onChange={setTypeFilter}
                options={[
                  { value: '', label: 'Todos los tipos' },
                  ...(meta.discount_types || []),
                ]}
              />
              <CustomSelect
                value={statusFilter}
                onChange={setStatusFilter}
                options={[
                  { value: '', label: 'Todos los estados' },
                  { value: 'active', label: 'Vigentes ahora' },
                  { value: 'scheduled', label: 'Programadas' },
                  { value: 'expired', label: 'Vencidas' },
                  { value: 'inactive', label: 'Pausadas' },
                  { value: 'archived', label: 'Archivadas' },
                ]}
              />
            </>
          ) : (
            <>
              <CustomSelect
                value={couponDiscountFilter}
                onChange={setCouponDiscountFilter}
                options={[
                  { value: '', label: 'Todas las campañas' },
                  ...discounts.map((d) => ({ value: String(d.id), label: d.name })),
                ]}
              />
              <CustomSelect
                value={couponStatusFilter}
                onChange={setCouponStatusFilter}
                options={[
                  { value: '', label: 'Todos los estados' },
                  { value: 'active', label: 'Activos' },
                  { value: 'inactive', label: 'Inactivos' },
                  { value: 'exhausted', label: 'Agotados' },
                ]}
              />
            </>
          )}

          <button type="button" className="admin-btn admin-btn-primary" onClick={refreshActiveTab}>
            Buscar
          </button>
        </div>
      )}

      {/* TAB 1: CAMPAÑAS */}
      {activeTab === 'discounts' && (
        <section className="admin-panel">
          <div className="admin-table-wrap">
            {loading ? (
              <div>
                <div className="ds-skeleton-row" />
                <div className="ds-skeleton-row" />
                <div className="ds-skeleton-row" />
              </div>
            ) : discounts.length === 0 ? (
              <p className="admin-empty">
                No hay campañas de descuento registradas. Crea una nueva para promociones automáticas o por cupón.
              </p>
            ) : (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Campaña</th>
                    <th>Beneficio</th>
                    <th>Alcance / Sucursales</th>
                    <th>Vigencia</th>
                    <th>Usos / Ahorro</th>
                    <th>Estado</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {discounts.map((d) => {
                    const lc = LIFECYCLE_META[d.lifecycle] || { label: d.lifecycle, cls: '' };
                    const isArchived = !!d.deleted_at;
                    return (
                      <tr key={d.id}>
                        <td>
                          <span className="admin-code-tag">{d.code}</span>
                          <div>
                            <strong>{d.name}</strong>
                          </div>
                          <div className="ds-meta-chips">
                            <span className="ds-meta-chip">
                              {d.requires_coupon ? `Cupón (${d.coupons_count})` : 'Automático'}
                            </span>
                            {d.is_stackable && <span className="ds-meta-chip">Acumulable</span>}
                            <span className="ds-meta-chip">Prioridad {d.priority}</span>
                          </div>
                        </td>
                        <td>
                          <span className="ds-benefit-tag">{formatBenefit(d)}</span>
                          {d.min_purchase_amount > 0 && (
                            <span className="admin-subtext">
                              Mín: Bs. {Number(d.min_purchase_amount).toFixed(2)}
                            </span>
                          )}
                        </td>
                        <td>
                          <strong>{APPLIES_TO_LABELS[d.applies_to] || d.applies_to}</strong>
                          {d.target_labels?.length > 0 && (
                            <span className="admin-subtext">
                              {d.target_labels.slice(0, 3).join(', ')}
                              {d.target_labels.length > 3 ? ` +${d.target_labels.length - 3}` : ''}
                            </span>
                          )}
                          <span className="admin-subtext">
                            {d.branch_names?.length > 0
                              ? `Suc: ${d.branch_names.join(', ')}`
                              : 'Todas las sucursales'}
                          </span>
                          {d.customer_tiers?.length > 0 && (
                            <span className="admin-subtext">
                              Tiers: {d.customer_tiers.join(', ').toUpperCase()}
                            </span>
                          )}
                        </td>
                        <td>
                          <span>{formatDateTime(d.starts_at)}</span>
                          <span className="admin-subtext">{formatDateTime(d.ends_at)}</span>
                        </td>
                        <td>
                          <strong>
                            {d.times_used}
                            {d.max_uses ? ` / ${d.max_uses}` : ' usos'}
                          </strong>
                          <span className="admin-subtext">
                            Ahorro: Bs. {Number(d.total_saved || 0).toFixed(2)}
                          </span>
                        </td>
                        <td>
                          <span className={`admin-badge ${lc.cls}`}>{lc.label}</span>
                        </td>
                        <td>
                          <div className="admin-actions-row">
                            {isArchived ? (
                              <button
                                type="button"
                                className="admin-btn admin-btn-sm admin-btn-ghost"
                                disabled={saving}
                                onClick={() => handleRestoreDiscount(d)}
                              >
                                Restaurar
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className="admin-btn admin-btn-sm admin-btn-ghost"
                                  onClick={() => {
                                    setEditingDiscount(d);
                                    setDiscountModalOpen(true);
                                  }}
                                >
                                  Editar
                                </button>
                                <button
                                  type="button"
                                  className="admin-btn admin-btn-sm admin-btn-ghost"
                                  disabled={saving}
                                  onClick={() => handleToggleDiscountStatus(d)}
                                >
                                  {d.is_active ? 'Pausar' : 'Activar'}
                                </button>
                                <button
                                  type="button"
                                  className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                                  onClick={() => setArchiveTarget(d)}
                                >
                                  Archivar
                                </button>
                              </>
                            )}
                          </div>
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

      {/* TAB 2: CUPONES */}
      {activeTab === 'coupons' && (
        <section className="admin-panel">
          <div className="admin-table-wrap">
            {loading ? (
              <div className="ds-skeleton-row" />
            ) : coupons.length === 0 ? (
              <p className="admin-empty">
                Aún no hay cupones generados. Usa &quot;+ Nuevo Cupón&quot; o &quot;Generar Lote Masivo&quot;.
              </p>
            ) : (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Código (Clic para copiar)</th>
                    <th>Campaña</th>
                    <th>Cliente Exclusivo</th>
                    <th>Canjes / Límite</th>
                    <th>Vigencia</th>
                    <th>Estado</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {coupons.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <button
                          type="button"
                          className="ds-code-copy"
                          onClick={() => handleCopyCode(c.code)}
                          title="Copiar código"
                        >
                          {c.code}
                        </button>
                        {copiedCode === c.code && (
                          <span className="ds-code-copied"> ¡Copiado!</span>
                        )}
                      </td>
                      <td>
                        <strong>{c.discount_name || '—'}</strong>
                        <span className="admin-subtext">
                          {c.discount_type === 'percentage'
                            ? `${c.discount_value}% OFF`
                            : c.discount_type === 'fixed_amount'
                            ? `Bs. ${c.discount_value}`
                            : c.discount_type}
                        </span>
                      </td>
                      <td>{c.customer_name || 'Público / Cualquiera'}</td>
                      <td>
                        <strong>
                          {c.times_used} / {c.usage_limit ?? '∞'}
                        </strong>
                        <span className="admin-subtext">
                          Máx. {c.usage_limit_per_customer} por cliente
                        </span>
                      </td>
                      <td>
                        <span>{c.starts_at ? formatDateTime(c.starts_at) : 'Inmediato'}</span>
                        <span className="admin-subtext">{formatDateTime(c.ends_at)}</span>
                      </td>
                      <td>
                        <span
                          className={`admin-badge ${
                            c.is_exhausted || c.is_expired
                              ? 'ds-badge-expired'
                              : c.is_active
                              ? 'ds-badge-live'
                              : 'admin-badge-muted'
                          }`}
                        >
                          {c.is_exhausted
                            ? 'Agotado'
                            : c.is_expired
                            ? 'Vencido'
                            : c.is_active
                            ? 'Activo'
                            : 'Inactivo'}
                        </span>
                      </td>
                      <td>
                        <div className="admin-actions-row">
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-ghost"
                            disabled={saving}
                            onClick={() => handleToggleCoupon(c)}
                          >
                            {c.is_active ? 'Desactivar' : 'Activar'}
                          </button>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                            disabled={saving || c.times_used > 0}
                            onClick={() => handleDeleteCoupon(c.id)}
                          >
                            Eliminar
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {/* TAB 3: SIMULADOR EN VIVO */}
      {activeTab === 'simulator' && (
        <div className="ds-sim-grid">
          <section className="ds-sim-panel">
            <h3 className="ds-section-title">Contexto y Carrito de Prueba</h3>
            <div className="admin-form-grid">
              <div className="admin-field">
                <label>Sucursal</label>
                <CustomSelect
                  value={simBranchId}
                  onChange={setSimBranchId}
                  options={(meta.branches || []).map((b) => ({
                    value: String(b.id),
                    label: `${b.name} (${b.code})`,
                  }))}
                />
              </div>
              <div className="admin-field">
                <label>Cliente Registrado (opcional)</label>
                <CustomSelect
                  value={simCustomerId}
                  onChange={setSimCustomerId}
                  options={[
                    { value: '', label: 'Probar por Nivel (Tier) manual' },
                    ...(meta.customers || []).map((c) => ({
                      value: String(c.id),
                      label: `${c.full_name} (${c.customer_tier})`,
                    })),
                  ]}
                />
              </div>
              {!simCustomerId && (
                <div className="admin-field">
                  <label>Nivel (Tier) Simulado</label>
                  <CustomSelect
                    value={simTier}
                    onChange={setSimTier}
                    options={
                      meta.customer_tiers?.length > 0
                        ? meta.customer_tiers
                        : [
                            { value: 'regular', label: 'Regular' },
                            { value: 'silver', label: 'Silver' },
                            { value: 'gold', label: 'Gold' },
                            { value: 'vip', label: 'VIP' },
                            { value: 'wholesale', label: 'Mayorista' },
                          ]
                    }
                  />
                </div>
              )}
              <div className="admin-field">
                <label>Código de Cupón a Probar</label>
                <input
                  className="admin-input"
                  value={simCouponCode}
                  onChange={(e) => setSimCouponCode(e.target.value.toUpperCase())}
                  placeholder="Ej. VIP-ABCD"
                />
              </div>
            </div>

            <div className="ds-sim-add-row">
              <div className="admin-field">
                <label>Prenda del Catálogo</label>
                <CustomSelect
                  value={simVariantId}
                  onChange={(val) => {
                    setSimVariantId(val);
                    const v = (meta.variants || []).find((x) => String(x.id) === String(val));
                    if (v) setSimPrice(String(v.base_price));
                  }}
                  options={[
                    { value: '', label: 'Prenda manual (sin SKU)' },
                    ...(meta.variants || []).map((v) => ({
                      value: String(v.id),
                      label: `${v.sku} · ${v.product_name} (${v.variant_label}) · Bs. ${v.base_price}`,
                    })),
                  ]}
                />
              </div>
              <div className="admin-field">
                <label>Cant.</label>
                <input
                  type="number"
                  min="1"
                  className="admin-input"
                  value={simQty}
                  onChange={(e) => setSimQty(e.target.value)}
                />
              </div>
              <div className="admin-field">
                <label>Precio (Bs.)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className="admin-input"
                  value={simPrice}
                  onChange={(e) => setSimPrice(e.target.value)}
                />
              </div>
              <button type="button" className="admin-btn" onClick={handleAddSimItem}>
                + Añadir
              </button>
            </div>

            {simCart.length > 0 && (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Prenda</th>
                      <th>Cant.</th>
                      <th>Precio Unit.</th>
                      <th>Subtotal</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {simCart.map((it) => (
                      <tr key={it.id}>
                        <td>{it.label}</td>
                        <td>{it.quantity}</td>
                        <td>Bs. {Number(it.unit_price).toFixed(2)}</td>
                        <td className="admin-price-cell">
                          Bs. {(it.quantity * it.unit_price).toFixed(2)}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                            onClick={() =>
                              setSimCart((prev) => prev.filter((x) => x.id !== it.id))
                            }
                          >
                            Quitar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <button
              type="button"
              className="admin-btn admin-btn-primary"
              disabled={simCart.length === 0 || simLoading}
              onClick={handleRunSimulation}
            >
              {simLoading ? 'Evaluando reglas...' : 'Simular Descuentos y Cupón'}
            </button>
          </section>

          <section className="ds-sim-panel">
            <h3 className="ds-section-title">Resultado de Evaluación</h3>
            {!simResult ? (
              <p className="admin-empty">
                Arma un carrito de prueba a la izquierda y haz clic en &quot;Simular Descuentos y Cupón&quot; para validar qué reglas aplican y cuánto ahorra el cliente.
              </p>
            ) : (
              <>
                {simResult.coupon && (
                  <div
                    className={`ds-rule-card ${
                      simResult.coupon.valid ? 'is-applied' : 'is-rejected'
                    }`}
                  >
                    <div>
                      <strong>
                        Cupón {simResult.coupon.code}:{' '}
                        {simResult.coupon.valid ? 'Válido' : 'Rechazado'}
                      </strong>
                      <span className="admin-subtext">
                        {simResult.coupon.valid
                          ? simResult.coupon.discount_name
                          : simResult.coupon.reason}
                      </span>
                    </div>
                    {simResult.coupon.valid && (
                      <span className="ds-rule-amount">
                        - Bs. {Number(simResult.coupon.amount).toFixed(2)}
                      </span>
                    )}
                  </div>
                )}

                <div className="ds-sim-summary">
                  <div className="ds-sim-line">
                    <span>Subtotal ({simResult.total_units} prendas)</span>
                    <span>Bs. {Number(simResult.subtotal).toFixed(2)}</span>
                  </div>
                  <div className="ds-sim-line is-discount">
                    <span>Total Descuentos Aplicados</span>
                    <span>- Bs. {Number(simResult.total_discount).toFixed(2)}</span>
                  </div>
                  <div className="ds-sim-line is-final">
                    <span>Total Final a Pagar</span>
                    <span>Bs. {Number(simResult.final_total).toFixed(2)}</span>
                  </div>
                </div>

                <div>
                  <h4 className="ds-section-title">Promociones Aplicadas ({simResult.applied.length})</h4>
                  <div className="ds-rule-list">
                    {simResult.applied.length === 0 ? (
                      <span className="admin-subtext">Ninguna promoción aplicada para este carrito.</span>
                    ) : (
                      simResult.applied.map((a) => (
                        <div key={`${a.discount_id}-${a.coupon_code || 'auto'}`} className="ds-rule-card is-applied">
                          <div>
                            <strong>{a.name}</strong>
                            <span className="admin-subtext">
                              {a.source === 'coupon' ? `Cupón ${a.coupon_code}` : 'Automático'} · Prioridad {a.priority}
                            </span>
                          </div>
                          <span className="ds-rule-amount">
                            - Bs. {Number(a.applied_amount).toFixed(2)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {simResult.rejected?.length > 0 && (
                  <div>
                    <h4 className="ds-section-title">Reglas No Aplicadas ({simResult.rejected.length})</h4>
                    <div className="ds-rule-list">
                      {simResult.rejected.map((r) => (
                        <div key={r.discount_id} className="ds-rule-card is-rejected">
                          <div>
                            <strong>{r.name}</strong>
                            <span className="admin-subtext">{r.reason}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {/* TAB 4: HISTORIAL DE CANJES */}
      {activeTab === 'redemptions' && (
        <section className="admin-panel">
          <div className="admin-table-wrap">
            {loading ? (
              <div className="ds-skeleton-row" />
            ) : redemptions.length === 0 ? (
              <p className="admin-empty">
                Aún no hay descuentos ni cupones aplicados en ventas registradas.
              </p>
            ) : (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Venta</th>
                    <th>Sucursal / Cliente</th>
                    <th>Descuento Aplicado</th>
                    <th>Cupón</th>
                    <th>Monto Ahorrado</th>
                  </tr>
                </thead>
                <tbody>
                  {redemptions.map((r) => (
                    <tr key={r.id}>
                      <td>{formatDateTime(r.redeemed_at)}</td>
                      <td>
                        <span className="admin-code-tag">{r.sale_number || `#${r.sale_id}`}</span>
                      </td>
                      <td>
                        <strong>{r.customer_name || 'Cliente'}</strong>
                        <span className="admin-subtext">{r.branch_name || '—'}</span>
                      </td>
                      <td>{r.discount_name}</td>
                      <td>
                        {r.coupon_code ? (
                          <span className="admin-code-tag">{r.coupon_code}</span>
                        ) : (
                          <span className="admin-subtext">Automático</span>
                        )}
                      </td>
                      <td className="admin-price-cell">
                        - Bs. {Number(r.applied_amount).toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      )}

      {/* Modales */}
      <DiscountFormModal
        isOpen={discountModalOpen}
        discount={editingDiscount}
        meta={meta}
        onClose={() => setDiscountModalOpen(false)}
        onSaved={() => refreshActiveTab()}
      />

      <CouponFormModal
        isOpen={couponModalOpen}
        discounts={discounts}
        customers={meta.customers}
        onClose={() => setCouponModalOpen(false)}
        onCreated={() => refreshActiveTab()}
      />

      <CouponBatchModal
        isOpen={batchModalOpen}
        discounts={discounts}
        onClose={() => setBatchModalOpen(false)}
        onCreated={() => refreshActiveTab()}
      />

      <ConfirmModal
        isOpen={!!archiveTarget}
        onClose={() => setArchiveTarget(null)}
        onConfirm={handleConfirmArchive}
        title="Archivar Descuento"
        message={`¿Seguro que deseas archivar la campaña "${archiveTarget?.name || ''}"? Podrás restaurarla más adelante desde los filtros.`}
        confirmText="Archivar"
        loading={saving}
      />
    </>
  );
}
