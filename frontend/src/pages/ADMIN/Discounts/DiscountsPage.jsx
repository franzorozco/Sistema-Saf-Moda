import { useEffect, useMemo, useState } from 'react';
import ConfirmModal from '../../../components/ConfirmModal';
import CustomSelect from '../../../components/CustomSelect';
import { discountService } from '../../../services/admin/discountService';
import CouponBatchModal from './CouponBatchModal';
import CouponFormModal from './CouponFormModal';
import DiscountDetailModal from './DiscountDetailModal';
import DiscountFormModal from './DiscountFormModal';
import DiscountHistoryTab from './DiscountHistoryTab';
import DiscountSimulatorTab from './DiscountSimulatorTab';
import {
  APPLIES_TO_OPTIONS,
  DISCOUNT_TYPE_OPTIONS,
  formatBenefitBadge,
  formatDateTime,
  formatMoney,
  LIFECYCLE_LABELS,
  summarizeAudience,
  summarizeBranches,
  summarizeTargets,
} from './discountHelpers';
import './discounts.css';

export default function DiscountsPage() {
  const [activeTab, setActiveTab] = useState('campaigns'); // 'campaigns' | 'coupons' | 'simulator' | 'history'
  const [scopeTab, setScopeTab] = useState('active'); // 'active' | 'trashed'

  const [meta, setMeta] = useState({
    branches: [],
    departments: [],
    categories: [],
    products: [],
    variants: [],
    customers: [],
    employees: [],
    customer_tiers: [],
  });

  const [discounts, setDiscounts] = useState([]);
  const [stats, setStats] = useState({
    total_campaigns: 0,
    live_now: 0,
    scheduled_count: 0,
    active_coupons: 0,
    total_applications: 0,
    total_savings_amount: 0,
    trashed_count: 0,
  });

  const [coupons, setCoupons] = useState([]);
  const [loading, setLoading] = useState(false);
  const [couponsLoading, setCouponsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [copiedCode, setCopiedCode] = useState('');

  // Filtros Campañas
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filterAppliesTo, setFilterAppliesTo] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterBranchId, setFilterBranchId] = useState('');

  // Filtros Cupones
  const [couponSearch, setCouponSearch] = useState('');
  const [couponFilterDiscountId, setCouponFilterDiscountId] = useState('');
  const [couponFilterStatus, setCouponFilterStatus] = useState('');

  // Modales
  const [formOpen, setFormOpen] = useState(false);
  const [editingDiscount, setEditingDiscount] = useState(null);
  const [detailDiscountId, setDetailDiscountId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [forceTarget, setForceTarget] = useState(null);

  const [couponFormOpen, setCouponFormOpen] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState(null);
  const [couponDefaultDiscountId, setCouponDefaultDiscountId] = useState('');
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [deleteCouponTarget, setDeleteCouponTarget] = useState(null);

  const loadMeta = async () => {
    try {
      const res = await discountService.getMeta();
      if (res.data) setMeta(res.data);
    } catch (err) {
      setError(err.message || 'No se pudieron cargar los catálogos.');
    }
  };

  const loadDiscounts = async (scope = scopeTab) => {
    setLoading(true);
    setError('');
    try {
      const res = await discountService.getAll({ scope });
      setDiscounts(res.data?.items || []);
      if (res.data?.stats) setStats(res.data.stats);
    } catch (err) {
      setError(err.message || 'No se pudieron cargar los descuentos.');
    } finally {
      setLoading(false);
    }
  };

  const loadCoupons = async () => {
    setCouponsLoading(true);
    setError('');
    try {
      const res = await discountService.getCoupons();
      setCoupons(res.data?.items || []);
    } catch (err) {
      setError(err.message || 'No se pudieron cargar los cupones.');
    } finally {
      setCouponsLoading(false);
    }
  };

  useEffect(() => {
    loadMeta();
  }, []);

  useEffect(() => {
    loadDiscounts(scopeTab);
  }, [scopeTab]);

  useEffect(() => {
    if (activeTab === 'coupons') {
      loadCoupons();
    }
  }, [activeTab]);

  const activeCampaignOptions = useMemo(
    () => (scopeTab === 'active' ? discounts : discounts.filter((d) => !d.is_deleted)),
    [discounts, scopeTab]
  );

  const filteredDiscounts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return discounts.filter((d) => {
      const matchSearch =
        !term ||
        (d.name || '').toLowerCase().includes(term) ||
        (d.code || '').toLowerCase().includes(term) ||
        (d.description || '').toLowerCase().includes(term);
      const matchType = !filterType || d.discount_type === filterType;
      const matchApplies = !filterAppliesTo || d.applies_to === filterAppliesTo;
      const matchStatus = !filterStatus || d.lifecycle_status === filterStatus;
      const matchBranch =
        !filterBranchId ||
        (d.branch_ids?.length || 0) === 0 ||
        d.branch_ids.includes(Number(filterBranchId));

      return matchSearch && matchType && matchApplies && matchStatus && matchBranch;
    });
  }, [discounts, search, filterType, filterAppliesTo, filterStatus, filterBranchId]);

  const filteredCoupons = useMemo(() => {
    const term = couponSearch.trim().toLowerCase();
    return coupons.filter((c) => {
      const matchSearch =
        !term ||
        (c.code || '').toLowerCase().includes(term) ||
        (c.discount_name || '').toLowerCase().includes(term) ||
        (c.customer_name || '').toLowerCase().includes(term);
      const matchDiscount =
        !couponFilterDiscountId || String(c.discount_id) === String(couponFilterDiscountId);
      const matchStatus = !couponFilterStatus || c.lifecycle_status === couponFilterStatus;
      return matchSearch && matchDiscount && matchStatus;
    });
  }, [coupons, couponSearch, couponFilterDiscountId, couponFilterStatus]);

  const handleSavedDiscount = (data, isEdit) => {
    if (!data?.discount) return;
    if (data.stats) setStats(data.stats);
    if (isEdit) {
      setDiscounts((prev) =>
        prev.map((item) => (item.id === data.discount.id ? data.discount : item))
      );
    } else if (scopeTab === 'active') {
      setDiscounts((prev) => [data.discount, ...prev]);
    }
    if (activeTab === 'coupons') loadCoupons();
  };

  const handleToggleDiscount = async (d) => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await discountService.toggleActive(d.id);
      if (res.data?.discount) {
        setDiscounts((prev) =>
          prev.map((item) => (item.id === d.id ? res.data.discount : item))
        );
      }
      if (res.data?.stats) setStats(res.data.stats);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async (d) => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await discountService.duplicate(d.id);
      if (res.data?.discount && scopeTab === 'active') {
        setDiscounts((prev) => [res.data.discount, ...prev]);
      }
      if (res.data?.stats) setStats(res.data.stats);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSoftDelete = async (d) => {
    if (!d || saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await discountService.softDelete(d.id);
      setDiscounts((prev) => prev.filter((item) => item.id !== d.id));
      if (res.data?.stats) setStats(res.data.stats);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleRestore = async (d) => {
    if (!d || saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await discountService.restore(d.id);
      setDiscounts((prev) => prev.filter((item) => item.id !== d.id));
      if (res.data?.stats) setStats(res.data.stats);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleForceDelete = async (d) => {
    if (!d || saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await discountService.forceDelete(d.id);
      setDiscounts((prev) => prev.filter((item) => item.id !== d.id));
      if (res.data?.stats) setStats(res.data.stats);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSavedCoupon = (coupon, isEdit) => {
    if (!coupon) return;
    if (isEdit) {
      setCoupons((prev) => prev.map((c) => (c.id === coupon.id ? coupon : c)));
    } else {
      setCoupons((prev) => [coupon, ...prev]);
    }
    loadDiscounts(scopeTab);
  };

  const handleBatchGenerated = (newItems) => {
    if (Array.isArray(newItems) && newItems.length > 0) {
      setCoupons((prev) => [...newItems, ...prev]);
      loadDiscounts(scopeTab);
    }
  };

  const handleToggleCoupon = async (coupon) => {
    try {
      const res = await discountService.toggleCoupon(coupon.id);
      if (res.data) {
        setCoupons((prev) => prev.map((c) => (c.id === coupon.id ? res.data : c)));
      }
      loadDiscounts(scopeTab);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteCoupon = async (coupon) => {
    if (!coupon) return;
    setError('');
    try {
      await discountService.deleteCoupon(coupon.id);
      setCoupons((prev) => prev.filter((c) => c.id !== coupon.id));
      loadDiscounts(scopeTab);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCopyCode = async (code) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(''), 1500);
    } catch {
      // ignore
    }
  };

  const openCreateCouponFor = (discId = '') => {
    setEditingCoupon(null);
    setCouponDefaultDiscountId(discId ? String(discId) : '');
    setCouponFormOpen(true);
  };

  const openBatchFor = (discId = '') => {
    setCouponDefaultDiscountId(discId ? String(discId) : '');
    setBatchModalOpen(true);
  };

  return (
    <section className="admin-panel">
      <header className="admin-header">
        <div>
          <h1>Descuentos y Cupones</h1>
          <p>
            Campañas porcentuales, monto fijo, 2x1 y precio fijo por sucursal, catálogo, variantes, clientes y empleados.
          </p>
        </div>
        <div className="admin-actions-row">
          <button
            type="button"
            className="admin-btn"
            onClick={() => openCreateCouponFor('')}
            disabled={activeCampaignOptions.length === 0}
          >
            + Nuevo Cupón
          </button>
          <button
            type="button"
            className="admin-btn"
            onClick={() => openBatchFor('')}
            disabled={activeCampaignOptions.length === 0}
          >
            Lote Cupones
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-primary"
            onClick={() => {
              setEditingDiscount(null);
              setFormOpen(true);
            }}
          >
            + Nuevo Descuento
          </button>
        </div>
      </header>

      {/* KPIs */}
      <div className="admin-kpi-grid">
        <div className="admin-kpi-card">
          <span className="admin-kpi-label">Campañas Vigentes Hoy</span>
          <strong className="admin-kpi-value">{stats.live_now}</strong>
          <span className="admin-subtext">de {stats.total_campaigns} registradas</span>
        </div>
        <div className="admin-kpi-card">
          <span className="admin-kpi-label">Programadas</span>
          <strong className="admin-kpi-value">{stats.scheduled_count}</strong>
          <span className="admin-subtext">Próximas a iniciar</span>
        </div>
        <div className="admin-kpi-card">
          <span className="admin-kpi-label">Cupones Activos</span>
          <strong className="admin-kpi-value">{stats.active_coupons}</strong>
          <span className="admin-subtext">Vigentes y con cupo</span>
        </div>
        <div className="admin-kpi-card">
          <span className="admin-kpi-label">Ahorro Histórico</span>
          <strong className="admin-kpi-value">{formatMoney(stats.total_savings_amount)}</strong>
          <span className="admin-subtext">{stats.total_applications} aplicaciones en ventas</span>
        </div>
      </div>

      {error && <div className="admin-alert">{error}</div>}

      {/* PESTAÑAS PRINCIPALES */}
      <div className="admin-tabs">
        <button
          type="button"
          className={`admin-tab ${activeTab === 'campaigns' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('campaigns')}
        >
          Campañas ({stats.total_campaigns})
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
          Simulador de Reglas
        </button>
        <button
          type="button"
          className={`admin-tab ${activeTab === 'history' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('history')}
        >
          Historial Inmutable
        </button>
      </div>

      {/* TAB 1: CAMPAÑAS */}
      {activeTab === 'campaigns' && (
        <div className="admin-panel">
          <div className="disc-scope-bar">
            <div className="disc-pill-toggle">
              <button
                type="button"
                className={scopeTab === 'active' ? 'is-active' : ''}
                onClick={() => setScopeTab('active')}
              >
                Activas / Registradas ({stats.total_campaigns})
              </button>
              <button
                type="button"
                className={scopeTab === 'trashed' ? 'is-active' : ''}
                onClick={() => setScopeTab('trashed')}
              >
                Papelera ({stats.trashed_count})
              </button>
            </div>

            <div className="admin-actions-row">
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                onClick={() => setFiltersOpen((prev) => !prev)}
              >
                {filtersOpen ? 'Ocultar Filtros' : 'Filtros'}
              </button>
              <button
                type="button"
                className="admin-btn admin-btn-sm"
                onClick={() => loadDiscounts(scopeTab)}
                disabled={loading}
              >
                Actualizar
              </button>
            </div>
          </div>

          {filtersOpen && (
            <div className="disc-section">
              <div className="disc-toolbar-5">
                <div className="admin-field">
                  <label>Buscar</label>
                  <input
                    className="admin-input"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Nombre, código o descripción..."
                  />
                </div>
                <div className="admin-field">
                  <label>Tipo</label>
                  <CustomSelect
                    value={filterType}
                    onChange={setFilterType}
                    placeholder="Todos"
                    options={[{ value: '', label: 'Todos los tipos' }, ...DISCOUNT_TYPE_OPTIONS]}
                  />
                </div>
                <div className="admin-field">
                  <label>Alcance</label>
                  <CustomSelect
                    value={filterAppliesTo}
                    onChange={setFilterAppliesTo}
                    placeholder="Todos"
                    options={[{ value: '', label: 'Todos los alcances' }, ...APPLIES_TO_OPTIONS]}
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
                      { value: '', label: 'Todos' },
                      { value: 'live', label: 'Vigente' },
                      { value: 'scheduled', label: 'Programado' },
                      { value: 'expired', label: 'Vencido' },
                      { value: 'exhausted', label: 'Agotado' },
                      { value: 'inactive', label: 'Inactivo' },
                    ]}
                  />
                </div>
              </div>
            </div>
          )}

          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Campaña</th>
                  <th>Beneficio</th>
                  <th>Alcance y Sucursales</th>
                  <th>Audiencia</th>
                  <th>Vigencia / Usos</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={7} className="admin-empty">
                      Cargando descuentos...
                    </td>
                  </tr>
                ) : filteredDiscounts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="admin-empty">
                      {scopeTab === 'trashed'
                        ? 'La papelera de descuentos está vacía.'
                        : 'Aún no hay descuentos que coincidan. Crea tu primera campaña con "+ Nuevo Descuento".'}
                    </td>
                  </tr>
                ) : (
                  filteredDiscounts.map((d) => (
                    <tr key={d.id}>
                      <td>
                        <div className="disc-title-cell">
                          <span className="disc-title-main">
                            {d.name}
                            {d.requires_coupon && (
                              <span className="disc-mini-tag is-accent">Cupón</span>
                            )}
                            {d.is_stackable && <span className="disc-mini-tag">Acumulable</span>}
                          </span>
                          <span className="disc-title-sub">
                            <span className="admin-code-tag">{d.code || 'SIN-COD'}</span>
                            <span>· P#{d.priority}</span>
                            {d.coupons_count > 0 && <span>· {d.coupons_count} cupón(es)</span>}
                          </span>
                        </div>
                      </td>

                      <td>
                        <span className="disc-benefit-pill">{formatBenefitBadge(d)}</span>
                        {d.max_discount_amount != null && (
                          <span className="admin-subtext">
                            Tope {formatMoney(d.max_discount_amount)}
                          </span>
                        )}
                      </td>

                      <td>
                        <strong>{summarizeTargets(d)}</strong>
                        <span className="admin-subtext">{summarizeBranches(d)}</span>
                      </td>

                      <td>
                        <span>{summarizeAudience(d)}</span>
                        {d.min_purchase_amount > 0 && (
                          <span className="admin-subtext">
                            Mín. {formatMoney(d.min_purchase_amount)}
                          </span>
                        )}
                      </td>

                      <td>
                        <span>{formatDateTime(d.starts_at)}</span>
                        <span className="admin-subtext">
                          {d.ends_at ? `Hasta ${formatDateTime(d.ends_at)}` : 'Sin vencimiento'} ·{' '}
                          Usos: {d.times_used}
                          {d.max_uses ? `/${d.max_uses}` : ''}
                        </span>
                      </td>

                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <span className={`disc-status-pill is-${d.lifecycle_status}`}>
                            {LIFECYCLE_LABELS[d.lifecycle_status] || d.lifecycle_status}
                          </span>
                          {scopeTab === 'active' && (
                            <label className="admin-switch" title="Activar / Desactivar">
                              <input
                                type="checkbox"
                                checked={d.is_active}
                                disabled={saving}
                                onChange={() => handleToggleDiscount(d)}
                              />
                              <span className="admin-switch-slider" />
                            </label>
                          )}
                        </div>
                      </td>

                      <td>
                        <div className="admin-actions-row">
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-ghost"
                            onClick={() => setDetailDiscountId(d.id)}
                          >
                            Ver
                          </button>

                          {scopeTab === 'active' ? (
                            <>
                              <button
                                type="button"
                                className="admin-btn admin-btn-sm admin-btn-ghost"
                                onClick={() => {
                                  setEditingDiscount(d);
                                  setFormOpen(true);
                                }}
                              >
                                Editar
                              </button>
                              <button
                                type="button"
                                className="admin-btn admin-btn-sm admin-btn-ghost"
                                onClick={() => handleDuplicate(d)}
                                disabled={saving}
                                title="Duplicar campaña"
                              >
                                Clonar
                              </button>
                              <button
                                type="button"
                                className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                                onClick={() => setDeleteTarget(d)}
                              >
                                Papelera
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="admin-btn admin-btn-sm"
                                onClick={() => handleRestore(d)}
                                disabled={saving}
                              >
                                Restaurar
                              </button>
                              <button
                                type="button"
                                className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                                onClick={() => setForceTarget(d)}
                              >
                                Eliminar
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: CUPONES */}
      {activeTab === 'coupons' && (
        <div className="admin-panel">
          <div className="disc-section">
            <div className="disc-toolbar-3">
              <div className="admin-field">
                <label>Buscar cupón</label>
                <input
                  className="admin-input"
                  value={couponSearch}
                  onChange={(e) => setCouponSearch(e.target.value)}
                  placeholder="Código, campaña o cliente..."
                />
              </div>
              <div className="admin-field">
                <label>Campaña</label>
                <CustomSelect
                  value={couponFilterDiscountId}
                  onChange={setCouponFilterDiscountId}
                  placeholder="Todas"
                  options={[
                    { value: '', label: 'Todas las campañas' },
                    ...activeCampaignOptions.map((d) => ({
                      value: String(d.id),
                      label: `${d.code || 'SIN-COD'} — ${d.name}`,
                    })),
                  ]}
                />
              </div>
              <div className="admin-field">
                <label>Estado</label>
                <CustomSelect
                  value={couponFilterStatus}
                  onChange={setCouponFilterStatus}
                  placeholder="Todos"
                  options={[
                    { value: '', label: 'Todos' },
                    { value: 'active', label: 'Activo' },
                    { value: 'scheduled', label: 'Programado' },
                    { value: 'expired', label: 'Vencido' },
                    { value: 'exhausted', label: 'Agotado' },
                    { value: 'inactive', label: 'Inactivo' },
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
                  <th>Campaña Asociada</th>
                  <th>Cliente Exclusivo</th>
                  <th>Usos / Límite</th>
                  <th>Vigencia</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {couponsLoading ? (
                  <tr>
                    <td colSpan={7} className="admin-empty">
                      Cargando cupones...
                    </td>
                  </tr>
                ) : filteredCoupons.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="admin-empty">
                      No hay cupones registrados. Crea uno individual o genera un lote masivo.
                    </td>
                  </tr>
                ) : (
                  filteredCoupons.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <div className="disc-coupon-code-wrap">
                          <span className="disc-coupon-code">{c.code}</span>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-ghost"
                            onClick={() => handleCopyCode(c.code)}
                          >
                            {copiedCode === c.code ? 'Copiado' : 'Copiar'}
                          </button>
                        </div>
                      </td>
                      <td>
                        <strong>{c.discount_name || '—'}</strong>
                        <span className="admin-subtext">
                          {c.discount_code} ·{' '}
                          {c.discount_type === 'percentage'
                            ? `${c.discount_value}% OFF`
                            : c.discount_value != null
                              ? formatMoney(c.discount_value)
                              : ''}
                        </span>
                      </td>
                      <td>{c.customer_name || <span className="admin-subtext">Público</span>}</td>
                      <td>
                        <strong>
                          {c.times_used} / {c.usage_limit ?? '∞'}
                        </strong>
                        <span className="admin-subtext">
                          Máx {c.usage_limit_per_customer}/cliente
                        </span>
                      </td>
                      <td>
                        <span>{c.starts_at ? formatDateTime(c.starts_at) : 'Inmediato'}</span>
                        <span className="admin-subtext">
                          {c.ends_at ? `Hasta ${formatDateTime(c.ends_at)}` : 'Sin vencimiento'}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <span className={`disc-status-pill is-${c.lifecycle_status}`}>
                            {LIFECYCLE_LABELS[c.lifecycle_status] || c.lifecycle_status}
                          </span>
                          <label className="admin-switch" title="Activar / Desactivar">
                            <input
                              type="checkbox"
                              checked={c.is_active}
                              onChange={() => handleToggleCoupon(c)}
                            />
                            <span className="admin-switch-slider" />
                          </label>
                        </div>
                      </td>
                      <td>
                        <div className="admin-actions-row">
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-ghost"
                            onClick={() => {
                              setEditingCoupon(c);
                              setCouponFormOpen(true);
                            }}
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                            onClick={() => setDeleteCouponTarget(c)}
                          >
                            Eliminar
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: SIMULADOR */}
      {activeTab === 'simulator' && <DiscountSimulatorTab meta={meta} />}

      {/* TAB 4: HISTORIAL INMUTABLE */}
      {activeTab === 'history' && <DiscountHistoryTab branches={meta.branches || []} />}

      {/* MODALES */}
      <DiscountFormModal
        isOpen={formOpen}
        onClose={() => {
          setFormOpen(false);
          setEditingDiscount(null);
        }}
        discount={editingDiscount}
        meta={meta}
        onSaved={handleSavedDiscount}
      />

      <DiscountDetailModal
        discountId={detailDiscountId}
        onClose={() => setDetailDiscountId(null)}
        onEdit={(d) => {
          setEditingDiscount(d);
          setFormOpen(true);
        }}
        onCreateCouponForDiscount={(discId) => openCreateCouponFor(discId)}
        onCreateBatchForDiscount={(discId) => openBatchFor(discId)}
      />

      <CouponFormModal
        isOpen={couponFormOpen}
        onClose={() => {
          setCouponFormOpen(false);
          setEditingCoupon(null);
        }}
        coupon={editingCoupon}
        discounts={activeCampaignOptions}
        customers={meta.customers || []}
        defaultDiscountId={couponDefaultDiscountId}
        onSaved={handleSavedCoupon}
      />

      <CouponBatchModal
        isOpen={batchModalOpen}
        onClose={() => setBatchModalOpen(false)}
        discounts={activeCampaignOptions}
        defaultDiscountId={couponDefaultDiscountId}
        onGenerated={handleBatchGenerated}
      />

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        eyebrow="Eliminación Lógica"
        title="¿Enviar descuento a papelera?"
        message={`La campaña "${deleteTarget?.name || ''}" se desactivará y pasará a papelera. Todas las ventas y reportes históricos que la usaron permanecerán intactos.`}
        confirmLabel="Enviar a Papelera"
        variant="danger"
        onConfirm={() => handleSoftDelete(deleteTarget)}
      />

      <ConfirmModal
        isOpen={Boolean(forceTarget)}
        onClose={() => setForceTarget(null)}
        eyebrow="Eliminación Definitiva"
        title="¿Eliminar definitivamente?"
        message={`Se borrará permanentemente "${forceTarget?.name || ''}". Los snapshots en ventas históricas seguirán conservando el monto y nombre descontado.`}
        confirmLabel="Eliminar Definitivo"
        variant="danger"
        onConfirm={() => handleForceDelete(forceTarget)}
      />

      <ConfirmModal
        isOpen={Boolean(deleteCouponTarget)}
        onClose={() => setDeleteCouponTarget(null)}
        eyebrow="Cupones"
        title="¿Eliminar cupón?"
        message={`¿Seguro que deseas eliminar el cupón "${deleteCouponTarget?.code || ''}"? Si ya fue canjeado en alguna venta, solo podrás desactivarlo.`}
        confirmLabel="Eliminar Cupón"
        variant="danger"
        onConfirm={() => handleDeleteCoupon(deleteCouponTarget)}
      />
    </section>
  );
}
