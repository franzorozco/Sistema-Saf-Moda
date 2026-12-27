import { useCallback, useEffect, useState } from 'react';
import ConfirmModal from '../../../components/ConfirmModal';
import CustomSelect from '../../../components/CustomSelect';
import { branchService } from '../../../services/admin/branchService';
import BranchDetailModal from './BranchDetailModal';
import BranchFormModal from './BranchFormModal';
import {
  BRANCH_TYPE_BADGE_CLASS,
  BRANCH_TYPE_LABELS,
  formatMoney,
} from './branchHelpers';
import './branches.css';

export default function BranchesPage() {
  const [scope, setScope] = useState('active'); // 'active' | 'trashed'
  const [items, setItems] = useState([]);
  const [stats, setStats] = useState({
    total_branches: 0,
    total_active: 0,
    retail_count: 0,
    warehouse_count: 0,
    total_warehouses: 0,
    total_registers: 0,
    open_sessions: 0,
    trashed_count: 0,
  });
  const [meta, setMeta] = useState({
    branch_types: [],
    cities: [],
    variants: [],
    currency_symbol: 'Bs.',
  });

  const [search, setSearch] = useState('');
  const [branchType, setBranchType] = useState('');
  const [city, setCity] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  // Modales
  const [formOpen, setFormOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState(null);
  const [detailBranchId, setDetailBranchId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [mainTarget, setMainTarget] = useState(null);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  };

  const loadMeta = useCallback(async () => {
    try {
      const res = await branchService.getMeta();
      if (res?.data) {
        setMeta(res.data);
      }
    } catch {
      // Silencioso si falla metadata secundaria
    }
  }, []);

  const loadBranches = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = { scope };
      if (search.trim()) params.search = search.trim();
      if (branchType) params.branch_type = branchType;
      if (city) params.city = city;
      if (scope === 'active' && statusFilter !== '') params.is_active = statusFilter;

      const res = await branchService.list(params);
      setItems(res?.data?.items || []);
      if (res?.data?.stats) {
        setStats(res.data.stats);
      }
    } catch (err) {
      setError(err?.message || 'No se pudieron cargar las sucursales.');
    } finally {
      setLoading(false);
    }
  }, [scope, search, branchType, city, statusFilter]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadBranches();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadBranches]);

  const handleToggleActive = async (branch) => {
    setError('');
    try {
      const res = await branchService.toggleActive(branch.id);
      showToast(res?.message || 'Estado actualizado.');
      loadBranches();
    } catch (err) {
      setError(err?.message || 'No se pudo cambiar el estado de la sucursal.');
    }
  };

  const handleConfirmSetMain = async () => {
    if (!mainTarget) return;
    setError('');
    try {
      const res = await branchService.setMain(mainTarget.id);
      showToast(res?.message || 'Sucursal marcada como principal.');
      loadBranches();
    } catch (err) {
      setError(err?.message || 'No se pudo marcar como principal.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setError('');
    try {
      const res = await branchService.remove(deleteTarget.id);
      showToast(res?.message || 'Sucursal enviada a papelera.');
      loadBranches();
    } catch (err) {
      setError(err?.message || 'No se pudo eliminar la sucursal.');
    }
  };

  const handleRestore = async (branch) => {
    setError('');
    try {
      const res = await branchService.restore(branch.id);
      showToast(res?.message || 'Sucursal restaurada.');
      loadBranches();
    } catch (err) {
      setError(err?.message || 'No se pudo restaurar la sucursal.');
    }
  };

  const typeOptions = [
    { value: '', label: 'Todos los tipos' },
    ...(meta.branch_types.length > 0
      ? meta.branch_types
      : Object.entries(BRANCH_TYPE_LABELS).map(([value, label]) => ({ value, label }))),
  ];

  const cityOptions = [
    { value: '', label: 'Todas las ciudades' },
    ...(meta.cities || []).map((c) => ({ value: c, label: c })),
  ];

  const statusOptions = [
    { value: '', label: 'Todos los estados' },
    { value: '1', label: 'Solo activas' },
    { value: '0', label: 'Solo inactivas' },
  ];

  const currencySymbol = meta.currency_symbol || 'Bs.';

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <div>
          <h1>Sucursales</h1>
          <p>
            Gestión de tiendas, almacenes centrales, cajas registradoras, personal asignado y precios
            diferenciados por ubicación.
          </p>
        </div>
        <div className="admin-header-actions">
          <button type="button" className="admin-btn" onClick={() => { loadMeta(); loadBranches(); }}>
            Actualizar
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-primary"
            onClick={() => {
              setEditingBranch(null);
              setFormOpen(true);
            }}
          >
            + Nueva Sucursal
          </button>
        </div>
      </div>

      {toast && <div className="admin-alert admin-alert-success">{toast}</div>}
      {error && <div className="admin-alert admin-alert-error">{error}</div>}

      <section className="admin-kpi-grid">
        <article className="admin-kpi-card">
          <span className="admin-kpi-label">Sucursales Activas</span>
          <strong className="admin-kpi-value">{stats.total_active}</strong>
          <span className="admin-kpi-sub">{stats.total_branches} registradas en total</span>
        </article>
        <article className="admin-kpi-card">
          <span className="admin-kpi-label">Almacenes Totales</span>
          <strong className="admin-kpi-value">{stats.total_warehouses}</strong>
          <span className="admin-kpi-sub">Pisos de venta y depósitos</span>
        </article>
        <article className="admin-kpi-card">
          <span className="admin-kpi-label">Cajas Registradoras</span>
          <strong className="admin-kpi-value">{stats.total_registers}</strong>
          <span className="admin-kpi-sub">
            {stats.open_sessions > 0
              ? `${stats.open_sessions} sesión(es) abierta(s)`
              : 'Sin sesiones abiertas'}
          </span>
        </article>
        <article className="admin-kpi-card">
          <span className="admin-kpi-label">En Papelera</span>
          <strong className="admin-kpi-value">{stats.trashed_count}</strong>
          <span className="admin-kpi-sub">Eliminación lógica reversible</span>
        </article>
      </section>

      <section className="admin-panel">
        <div className="br-tabs">
          <button
            type="button"
            className={`br-tab-btn ${scope === 'active' ? 'is-active' : ''}`}
            onClick={() => setScope('active')}
          >
            Activas / Registradas
            <span className="br-tab-count">{stats.total_branches}</span>
          </button>
          <button
            type="button"
            className={`br-tab-btn ${scope === 'trashed' ? 'is-active' : ''}`}
            onClick={() => setScope('trashed')}
          >
            Papelera
            <span className="br-tab-count">{stats.trashed_count}</span>
          </button>
        </div>

        <div className="br-toolbar">
          <input
            type="text"
            className="admin-input"
            placeholder="Buscar por código, nombre, ciudad, dirección o teléfono..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <CustomSelect
            value={branchType}
            onChange={setBranchType}
            options={typeOptions}
            placeholder="Tipo de sucursal"
          />
          <CustomSelect
            value={city}
            onChange={setCity}
            options={cityOptions}
            placeholder="Ciudad"
          />
          <CustomSelect
            value={statusFilter}
            onChange={setStatusFilter}
            options={statusOptions}
            placeholder="Estado"
            disabled={scope === 'trashed'}
          />
        </div>

        {loading && items.length === 0 ? (
          <div className="br-empty">Cargando sucursales...</div>
        ) : items.length === 0 ? (
          <div className="br-empty">
            {scope === 'trashed'
              ? 'La papelera de sucursales está vacía.'
              : 'No se encontraron sucursales con los filtros aplicados.'}
          </div>
        ) : (
          <>
            {/* Tabla Desktop */}
            <div className="br-desktop-table br-table-scroll">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Sucursal / Ubicación</th>
                    <th>Tipo</th>
                    <th>Operación</th>
                    <th>Ventas mes / Stock</th>
                    <th>Estado</th>
                    <th style={{ textAlign: 'right' }}>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((b) => (
                    <tr key={b.id}>
                      <td>
                        <span className="br-code">{b.code}</span>
                      </td>
                      <td>
                        <div className="br-cell-title">
                          <span>{b.name}</span>
                          {b.is_main && <span className="br-badge br-badge-main">Principal</span>}
                          {b.open_sessions_count > 0 && (
                            <span className="br-badge br-badge-open">
                              {b.open_sessions_count} caja abierta
                            </span>
                          )}
                        </div>
                        <div className="br-cell-sub">
                          {b.city}
                          {b.address_line ? ` — ${b.address_line}` : ''}
                        </div>
                        {(b.phone || b.email) && (
                          <div className="br-cell-sub">
                            {[b.phone, b.email].filter(Boolean).join(' · ')}
                          </div>
                        )}
                      </td>
                      <td>
                        <span className={`br-badge ${BRANCH_TYPE_BADGE_CLASS[b.branch_type] || 'br-badge-retail'}`}>
                          {b.branch_type_label || BRANCH_TYPE_LABELS[b.branch_type] || b.branch_type}
                        </span>
                      </td>
                      <td>
                        <div className="br-metrics-inline">
                          <span>{b.warehouses_count} almacén(es)</span>
                          <span>{b.cash_registers_count} caja(s) · {b.employees_count} emp.</span>
                          {b.custom_prices_count > 0 && (
                            <span className="br-cell-sub">
                              {b.custom_prices_count} precio(s) especial(es)
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <div className="br-metrics-inline">
                          <strong>{formatMoney(b.month_sales_total, currencySymbol)}</strong>
                          <span className="br-cell-sub">
                            {Number(b.stock_units_total || 0).toLocaleString('es-BO')} uds. en stock
                          </span>
                        </div>
                      </td>
                      <td>
                        {scope === 'trashed' ? (
                          <span className="br-badge br-badge-inactive">Eliminada</span>
                        ) : b.is_active ? (
                          <span className="br-badge br-badge-active">Activa</span>
                        ) : (
                          <span className="br-badge br-badge-inactive">Inactiva</span>
                        )}
                      </td>
                      <td>
                        <div className="br-actions">
                          <button
                            type="button"
                            className="admin-btn br-btn-xs"
                            onClick={() => setDetailBranchId(b.id)}
                          >
                            Ver
                          </button>

                          {scope === 'active' ? (
                            <>
                              <button
                                type="button"
                                className="admin-btn br-btn-xs"
                                onClick={() => {
                                  setEditingBranch(b);
                                  setFormOpen(true);
                                }}
                              >
                                Editar
                              </button>

                              {!b.is_main && b.is_active && (
                                <button
                                  type="button"
                                  className="admin-btn br-btn-xs"
                                  onClick={() => setMainTarget(b)}
                                >
                                  Principal
                                </button>
                              )}

                              {!b.is_main && (
                                <button
                                  type="button"
                                  className="admin-btn br-btn-xs"
                                  onClick={() => handleToggleActive(b)}
                                >
                                  {b.is_active ? 'Desactivar' : 'Activar'}
                                </button>
                              )}

                              {!b.is_main && (
                                <button
                                  type="button"
                                  className="admin-btn admin-btn-danger br-btn-xs"
                                  onClick={() => setDeleteTarget(b)}
                                >
                                  Papelera
                                </button>
                              )}
                            </>
                          ) : (
                            <button
                              type="button"
                              className="admin-btn admin-btn-primary br-btn-xs"
                              onClick={() => handleRestore(b)}
                            >
                              Restaurar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Tarjetas Móvil */}
            <div className="br-mobile-list">
              {items.map((b) => (
                <article key={b.id} className="br-mobile-card">
                  <div className="br-mobile-head">
                    <div>
                      <span className="br-code">{b.code}</span>
                      <div className="br-cell-title" style={{ marginTop: '0.35rem' }}>
                        <span>{b.name}</span>
                        {b.is_main && <span className="br-badge br-badge-main">Principal</span>}
                      </div>
                      <div className="br-cell-sub">
                        {b.city} — {b.address_line}
                      </div>
                    </div>
                    {scope === 'trashed' ? (
                      <span className="br-badge br-badge-inactive">Eliminada</span>
                    ) : b.is_active ? (
                      <span className="br-badge br-badge-active">Activa</span>
                    ) : (
                      <span className="br-badge br-badge-inactive">Inactiva</span>
                    )}
                  </div>

                  <div className="br-mobile-meta">
                    <div>
                      <span className="br-mobile-meta-label">Tipo</span>
                      <span>{b.branch_type_label || BRANCH_TYPE_LABELS[b.branch_type]}</span>
                    </div>
                    <div>
                      <span className="br-mobile-meta-label">Ventas mes</span>
                      <strong>{formatMoney(b.month_sales_total, currencySymbol)}</strong>
                    </div>
                    <div>
                      <span className="br-mobile-meta-label">Infraestructura</span>
                      <span>{b.warehouses_count} alm. · {b.cash_registers_count} cajas · {b.employees_count} emp.</span>
                    </div>
                    <div>
                      <span className="br-mobile-meta-label">Stock físico</span>
                      <span>{Number(b.stock_units_total || 0).toLocaleString('es-BO')} uds.</span>
                    </div>
                  </div>

                  <div className="br-mobile-actions">
                    <button
                      type="button"
                      className="admin-btn br-btn-xs"
                      onClick={() => setDetailBranchId(b.id)}
                    >
                      Ver detalle
                    </button>
                    {scope === 'active' ? (
                      <>
                        <button
                          type="button"
                          className="admin-btn br-btn-xs"
                          onClick={() => {
                            setEditingBranch(b);
                            setFormOpen(true);
                          }}
                        >
                          Editar
                        </button>
                        {!b.is_main && b.is_active && (
                          <button
                            type="button"
                            className="admin-btn br-btn-xs"
                            onClick={() => setMainTarget(b)}
                          >
                            Principal
                          </button>
                        )}
                        {!b.is_main && (
                          <button
                            type="button"
                            className="admin-btn br-btn-xs"
                            onClick={() => handleToggleActive(b)}
                          >
                            {b.is_active ? 'Desactivar' : 'Activar'}
                          </button>
                        )}
                        {!b.is_main && (
                          <button
                            type="button"
                            className="admin-btn admin-btn-danger br-btn-xs"
                            onClick={() => setDeleteTarget(b)}
                          >
                            Papelera
                          </button>
                        )}
                      </>
                    ) : (
                      <button
                        type="button"
                        className="admin-btn admin-btn-primary br-btn-xs"
                        onClick={() => handleRestore(b)}
                      >
                        Restaurar
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
      </section>

      <BranchFormModal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        branch={editingBranch}
        branchTypes={meta.branch_types}
        onSaved={(msg) => {
          showToast(msg);
          loadMeta();
          loadBranches();
        }}
      />

      <BranchDetailModal
        isOpen={Boolean(detailBranchId)}
        onClose={() => setDetailBranchId(null)}
        branchId={detailBranchId}
        variants={meta.variants}
        currencySymbol={currencySymbol}
        onChanged={loadBranches}
      />

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        eyebrow="Papelera"
        title="Enviar sucursal a papelera"
        message={
          deleteTarget
            ? `¿Seguro que deseas desactivar y enviar "${deleteTarget.name}" (${deleteTarget.code}) a la papelera? Podrás restaurarla después.`
            : ''
        }
        confirmLabel="Enviar a papelera"
        variant="danger"
        onConfirm={handleConfirmDelete}
      />

      <ConfirmModal
        isOpen={Boolean(mainTarget)}
        onClose={() => setMainTarget(null)}
        eyebrow="Sucursal Principal"
        title="Cambiar sucursal principal"
        message={
          mainTarget
            ? `¿Deseas marcar "${mainTarget.name}" (${mainTarget.code}) como la nueva sucursal principal de la tienda?`
            : ''
        }
        confirmLabel="Marcar principal"
        variant="primary"
        onConfirm={handleConfirmSetMain}
      />
    </div>
  );
}
