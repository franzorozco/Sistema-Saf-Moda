import { useEffect, useMemo, useState } from 'react';
import ConfirmModal from '../../../components/ConfirmModal';
import CustomSelect from '../../../components/CustomSelect';
import { branchService } from '../../../services/admin/branchService';
import BranchFormModal from './BranchFormModal';
import BranchImagesModal from './BranchImagesModal';
import BranchDetailModal from './BranchDetailModal';
import './branches.css';

const BRANCH_TYPE_LABELS = {
  retail: 'Tienda / POS',
  hybrid: 'Tienda + Almacén',
  warehouse: 'Almacén Central',
  online_hub: 'Centro E-Commerce',
};

function cleanWhatsApp(number) {
  return String(number || '').replace(/[^\d]/g, '');
}

export default function BranchesPage() {
  const [branches, setBranches] = useState([]);
  const [stats, setStats] = useState({
    total: 0,
    active: 0,
    inactive: 0,
    archived: 0,
    warehouses_total: 0,
    cash_registers_total: 0,
    total_stock_units: 0,
  });
  const [meta, setMeta] = useState({
    employees: [],
    branch_types: [],
    warehouse_types: [],
  });

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Filtros y vista
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [viewMode, setViewMode] = useState('cards'); // 'cards' | 'table'

  // Modales
  const [formOpen, setFormOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState(null);
  const [imagesBranch, setImagesBranch] = useState(null);
  const [detailBranch, setDetailBranch] = useState(null);
  const [archiveTarget, setArchiveTarget] = useState(null);

  const loadData = async (includeDeleted = showArchived) => {
    setLoading(true);
    setError('');
    try {
      const [brRes, metaRes] = await Promise.all([
        branchService.getAll({ include_deleted: includeDeleted ? '1' : '' }),
        branchService.getMeta(),
      ]);
      const brData = brRes.data || {};
      setBranches(brData.items || []);
      setStats(
        brData.stats || {
          total: 0,
          active: 0,
          inactive: 0,
          archived: 0,
          warehouses_total: 0,
          cash_registers_total: 0,
          total_stock_units: 0,
        }
      );
      setMeta(metaRes.data || { employees: [], branch_types: [], warehouse_types: [] });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(showArchived);
  }, [showArchived]);

  const filteredBranches = useMemo(() => {
    const term = search.trim().toLowerCase();
    return branches.filter((b) => {
      const matchSearch =
        !term ||
        b.name.toLowerCase().includes(term) ||
        b.code.toLowerCase().includes(term) ||
        (b.city || '').toLowerCase().includes(term) ||
        (b.address_line || '').toLowerCase().includes(term) ||
        (b.managers || []).some((m) => (m.name || '').toLowerCase().includes(term)) ||
        (b.phones || []).some((p) => (p.number || '').toLowerCase().includes(term));

      const matchType = !filterType || b.branch_type === filterType;
      const matchStatus =
        filterStatus === '' ||
        (filterStatus === 'active' && b.is_active && !b.deleted_at) ||
        (filterStatus === 'inactive' && !b.is_active && !b.deleted_at) ||
        (filterStatus === 'archived' && !!b.deleted_at);

      return matchSearch && matchType && matchStatus;
    });
  }, [branches, search, filterType, filterStatus]);

  const refreshSingleBranch = async (branchId) => {
    try {
      const [singleRes, allRes] = await Promise.all([
        branchService.getById(branchId),
        branchService.getAll({ include_deleted: showArchived ? '1' : '' }),
      ]);
      const updated = singleRes.data;
      setBranches(allRes.data?.items || []);
      if (allRes.data?.stats) setStats(allRes.data.stats);
      if (detailBranch && detailBranch.id === branchId) {
        setDetailBranch(updated);
      }
      if (imagesBranch && imagesBranch.id === branchId) {
        setImagesBranch(updated);
      }
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSaved = () => {
    loadData(showArchived);
  };

  const handleImagesUpdated = (branchId, updatedImages) => {
    const cover =
      updatedImages.find((img) => img.is_primary)?.image_url ||
      updatedImages[0]?.image_url ||
      null;

    setBranches((prev) =>
      prev.map((b) =>
        b.id === branchId
          ? { ...b, images: updatedImages, images_count: updatedImages.length, cover_image_url: cover }
          : b
      )
    );
    if (imagesBranch?.id === branchId) {
      setImagesBranch((prev) =>
        prev ? { ...prev, images: updatedImages, images_count: updatedImages.length, cover_image_url: cover } : prev
      );
    }
    if (detailBranch?.id === branchId) {
      setDetailBranch((prev) =>
        prev ? { ...prev, images: updatedImages, images_count: updatedImages.length, cover_image_url: cover } : prev
      );
    }
  };

  const handleToggleStatus = async (branch) => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await branchService.updateStatus(branch.id, !branch.is_active);
      await loadData(showArchived);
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
      await branchService.remove(archiveTarget.id);
      setArchiveTarget(null);
      await loadData(showArchived);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleRestore = async (branch) => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await branchService.restore(branch.id);
      await loadData(showArchived);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const openCreate = () => {
    setEditingBranch(null);
    setFormOpen(true);
  };

  const openEdit = (branch) => {
    setEditingBranch(branch);
    setFormOpen(true);
  };

  return (
    <>
      <header className="admin-header">
        <div>
          <h1>Sucursales</h1>
          <p>Gestiona tiendas, almacenes, cajas registradoras, encargados, teléfonos y fotografías.</p>
        </div>
        <div className="admin-actions-row">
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
          <button type="button" className="admin-btn admin-btn-primary" onClick={openCreate}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 5v14M5 12h14" strokeLinecap="round" />
            </svg>
            Nueva Sucursal
          </button>
        </div>
      </header>

      {/* KPIs */}
      <section className="admin-kpi-grid">
        {loading ? (
          <>
            <div className="br-skeleton-kpi" />
            <div className="br-skeleton-kpi" />
            <div className="br-skeleton-kpi" />
            <div className="br-skeleton-kpi" />
          </>
        ) : (
          <>
            <article className="admin-kpi-card">
              <span className="admin-kpi-label">Total Sucursales</span>
              <strong className="admin-kpi-value">{stats.total}</strong>
            </article>
            <article className="admin-kpi-card">
              <span className="admin-kpi-label">Sucursales Activas</span>
              <strong className="admin-kpi-value">{stats.active}</strong>
            </article>
            <article className="admin-kpi-card">
              <span className="admin-kpi-label">Almacenes / Cajas POS</span>
              <strong className="admin-kpi-value">
                {stats.warehouses_total} / {stats.cash_registers_total}
              </strong>
            </article>
            <article className="admin-kpi-card">
              <span className="admin-kpi-label">Unidades en Stock</span>
              <strong className="admin-kpi-value">{stats.total_stock_units}</strong>
            </article>
          </>
        )}
      </section>

      {error && <div className="admin-alert">{error}</div>}

      {/* Barra de filtros */}
      {filtersOpen && (
        <div className="admin-toolbar">
          <input
            className="admin-input"
            placeholder="Buscar por nombre, código, ciudad, encargado o teléfono..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <CustomSelect
            value={filterType}
            onChange={setFilterType}
            options={[
              { value: '', label: 'Todos los tipos' },
              ...(meta.branch_types.length > 0
                ? meta.branch_types
                : [
                    { value: 'retail', label: 'Tienda / Punto de Venta' },
                    { value: 'hybrid', label: 'Tienda + Almacén (Híbrida)' },
                    { value: 'warehouse', label: 'Almacén Central' },
                    { value: 'online_hub', label: 'Centro E-Commerce / Envíos' },
                  ]),
            ]}
          />
          <CustomSelect
            value={filterStatus}
            onChange={setFilterStatus}
            options={[
              { value: '', label: 'Todos los estados' },
              { value: 'active', label: 'Activas' },
              { value: 'inactive', label: 'Inactivas' },
              ...(showArchived ? [{ value: 'archived', label: 'Archivadas' }] : []),
            ]}
          />
          <label className="admin-checkbox-row">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />
            Mostrar archivadas ({stats.archived})
          </label>
        </div>
      )}

      {/* Selector de vista Tarjetas vs Tabla */}
      <div className="br-view-bar">
        <span className="admin-subtext">
          Mostrando {filteredBranches.length} sucursal{filteredBranches.length === 1 ? '' : 'es'}
        </span>
        <div className="br-view-toggle">
          <button
            type="button"
            className={`br-view-btn ${viewMode === 'cards' ? 'is-active' : ''}`}
            onClick={() => setViewMode('cards')}
          >
            Tarjetas
          </button>
          <button
            type="button"
            className={`br-view-btn ${viewMode === 'table' ? 'is-active' : ''}`}
            onClick={() => setViewMode('table')}
          >
            Tabla
          </button>
        </div>
      </div>

      {/* Contenido */}
      {loading ? (
        <div className="br-grid">
          <div className="br-skeleton-card" />
          <div className="br-skeleton-card" />
          <div className="br-skeleton-card" />
        </div>
      ) : filteredBranches.length === 0 ? (
        <section className="admin-panel">
          <p className="admin-empty">
            No se encontraron sucursales con los filtros actuales.
          </p>
        </section>
      ) : viewMode === 'cards' ? (
        <section className="br-grid">
          {filteredBranches.map((b) => {
            const isArchived = !!b.deleted_at;
            return (
              <article key={b.id} className={`br-card ${isArchived ? 'is-archived' : ''}`}>
                <div className="br-card-cover" onClick={() => setImagesBranch(b)}>
                  {b.cover_image_url ? (
                    <img src={b.cover_image_url} alt={b.name} />
                  ) : (
                    <div className="br-cover-placeholder">
                      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                        <path d="M3 21h18M5 21V7l7-4 7 4v14" strokeLinejoin="round" />
                        <path d="M9 21v-6h6v6" strokeLinejoin="round" />
                      </svg>
                      <span>Haz clic para subir fotos</span>
                    </div>
                  )}

                  <div className="br-cover-top-badges">
                    <div className="br-cover-badge-group">
                      {b.is_main && <span className="br-pill-main">Casa Matriz</span>}
                      <span className="br-pill-type">
                        {BRANCH_TYPE_LABELS[b.branch_type] || b.branch_type}
                      </span>
                    </div>
                    <span className={`admin-badge ${b.is_active && !isArchived ? '' : 'admin-badge-muted'}`}>
                      {isArchived ? 'Archivada' : b.is_active ? 'Activa' : 'Inactiva'}
                    </span>
                  </div>

                  <span className="br-pill-photos">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <rect x="3" y="3" width="18" height="18" rx="2" />
                      <circle cx="8.5" cy="8.5" r="1.5" />
                      <path d="M21 15l-5-5L5 21" />
                    </svg>
                    {b.images_count || 0} foto(s)
                  </span>
                </div>

                <div className="br-card-body">
                  <div className="br-card-head">
                    <div>
                      <span className="admin-code-tag">{b.code}</span>
                      <h2 className="br-card-title">{b.name}</h2>
                    </div>
                  </div>

                  <div className="br-info-list">
                    <div className="br-info-row">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z" />
                        <circle cx="12" cy="10" r="3" />
                      </svg>
                      <span>
                        {b.address_line} · <strong>{b.city}</strong>
                      </span>
                    </div>
                    {b.business_hours && (
                      <div className="br-info-row">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                          <circle cx="12" cy="12" r="9" />
                          <path d="M12 7v5l3 2" strokeLinecap="round" />
                        </svg>
                        <span className="br-muted">{b.business_hours}</span>
                      </div>
                    )}
                  </div>

                  {/* Encargados */}
                  <div className="br-subblock">
                    <span className="br-subblock-label">Encargados</span>
                    {(b.managers || []).length === 0 ? (
                      <span className="admin-subtext">Sin encargado asignado</span>
                    ) : (
                      <div className="br-manager-chip-list">
                        {b.managers.slice(0, 2).map((m) => (
                          <div key={m.id} className="br-manager-row">
                            <span className="br-manager-name">{m.name}</span>
                            <span className="br-manager-role">{m.role_label}</span>
                          </div>
                        ))}
                        {b.managers.length > 2 && (
                          <span className="admin-subtext">
                            +{b.managers.length - 2} encargado(s) más
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Teléfonos y WhatsApp */}
                  <div className="br-subblock">
                    <span className="br-subblock-label">Teléfonos y WhatsApp</span>
                    {(b.phones || []).length === 0 ? (
                      <span className="admin-subtext">Sin teléfonos registrados</span>
                    ) : (
                      <div className="br-phone-chips">
                        {b.phones.map((ph, idx) => (
                          <a
                            key={`${ph.number}-${idx}`}
                            href={
                              ph.is_whatsapp
                                ? `https://wa.me/${cleanWhatsApp(ph.number)}`
                                : `tel:${ph.number}`
                            }
                            target={ph.is_whatsapp ? '_blank' : undefined}
                            rel={ph.is_whatsapp ? 'noreferrer' : undefined}
                            className={`br-phone-chip ${ph.is_whatsapp ? 'is-wa' : ''}`}
                          >
                            {ph.label}: {ph.number}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Mini KPIs */}
                  <div className="br-card-metrics">
                    <div className="br-metric-box">
                      <span className="br-metric-val">{b.warehouses?.length || 0}</span>
                      <span className="br-metric-lbl">Almacenes</span>
                    </div>
                    <div className="br-metric-box">
                      <span className="br-metric-val">{b.cash_registers?.length || 0}</span>
                      <span className="br-metric-lbl">Cajas</span>
                    </div>
                    <div className="br-metric-box">
                      <span className="br-metric-val">{b.employees_count || 0}</span>
                      <span className="br-metric-lbl">Personal</span>
                    </div>
                    <div className="br-metric-box">
                      <span className="br-metric-val">{b.stock_units || 0}</span>
                      <span className="br-metric-lbl">Stock</span>
                    </div>
                  </div>
                </div>

                <div className="br-card-footer">
                  <div className="br-card-footer-group">
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm admin-btn-primary"
                      onClick={() => setDetailBranch(b)}
                    >
                      Detalle y Cajas
                    </button>
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm"
                      onClick={() => setImagesBranch(b)}
                    >
                      Fotos ({b.images_count || 0})
                    </button>
                  </div>

                  <div className="br-card-footer-group">
                    {isArchived ? (
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm admin-btn-ghost"
                        disabled={saving}
                        onClick={() => handleRestore(b)}
                      >
                        Restaurar
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="admin-btn admin-btn-sm admin-btn-ghost"
                          onClick={() => openEdit(b)}
                        >
                          Editar
                        </button>
                        {!b.is_main && (
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                            disabled={saving}
                            onClick={() => setArchiveTarget(b)}
                          >
                            Archivar
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      ) : (
        <section className="admin-panel">
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Sucursal</th>
                  <th>Tipo</th>
                  <th>Ciudad / Dirección</th>
                  <th>Encargados</th>
                  <th>Teléfonos</th>
                  <th>Stock / Cajas</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filteredBranches.map((b) => {
                  const isArchived = !!b.deleted_at;
                  return (
                    <tr key={b.id}>
                      <td>
                        <div className="br-table-branch-cell">
                          {b.cover_image_url ? (
                            <img
                              src={b.cover_image_url}
                              alt={b.name}
                              className="br-table-thumb"
                            />
                          ) : (
                            <span className="admin-code-tag">{b.code}</span>
                          )}
                          <div>
                            <strong>{b.name}</strong>
                            <span className="admin-subtext">
                              {b.code} {b.is_main ? '· Casa Matriz' : ''}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td>{BRANCH_TYPE_LABELS[b.branch_type] || b.branch_type}</td>
                      <td>
                        <strong>{b.city}</strong>
                        <span className="admin-subtext">{b.address_line}</span>
                      </td>
                      <td>
                        {(b.managers || []).length === 0 ? (
                          <span className="admin-subtext">—</span>
                        ) : (
                          b.managers.map((m) => (
                            <div key={m.id}>
                              <strong>{m.name}</strong>
                              <span className="admin-subtext">{m.role_label}</span>
                            </div>
                          ))
                        )}
                      </td>
                      <td>
                        {(b.phones || []).length === 0 ? (
                          <span className="admin-subtext">—</span>
                        ) : (
                          b.phones.map((ph, i) => (
                            <div key={`${ph.number}-${i}`}>
                              <span>{ph.number}</span>
                              <span className="admin-subtext">
                                {ph.label} {ph.is_whatsapp ? '· WA' : ''}
                              </span>
                            </div>
                          ))
                        )}
                      </td>
                      <td>
                        <strong>{b.stock_units || 0}</strong> u.
                        <span className="admin-subtext">
                          {b.warehouses?.length || 0} alm. · {b.cash_registers?.length || 0} cajas
                        </span>
                      </td>
                      <td>
                        <span className={`admin-badge ${b.is_active && !isArchived ? '' : 'admin-badge-muted'}`}>
                          {isArchived ? 'Archivada' : b.is_active ? 'Activa' : 'Inactiva'}
                        </span>
                      </td>
                      <td>
                        <div className="admin-actions-row">
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-ghost"
                            onClick={() => setDetailBranch(b)}
                          >
                            Detalle
                          </button>
                          <button
                            type="button"
                            className="admin-btn admin-btn-sm admin-btn-ghost"
                            onClick={() => setImagesBranch(b)}
                          >
                            Fotos ({b.images_count || 0})
                          </button>
                          {!isArchived ? (
                            <>
                              <button
                                type="button"
                                className="admin-btn admin-btn-sm admin-btn-ghost"
                                onClick={() => openEdit(b)}
                              >
                                Editar
                              </button>
                              {!b.is_main && (
                                <button
                                  type="button"
                                  className="admin-btn admin-btn-sm admin-btn-ghost"
                                  disabled={saving}
                                  onClick={() => handleToggleStatus(b)}
                                >
                                  {b.is_active ? 'Desactivar' : 'Activar'}
                                </button>
                              )}
                            </>
                          ) : (
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm admin-btn-ghost"
                              disabled={saving}
                              onClick={() => handleRestore(b)}
                            >
                              Restaurar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Modales */}
      <BranchFormModal
        isOpen={formOpen}
        branch={editingBranch}
        employees={meta.employees}
        branchTypes={meta.branch_types}
        onClose={() => setFormOpen(false)}
        onSaved={handleSaved}
      />

      <BranchImagesModal
        branch={imagesBranch}
        onClose={() => setImagesBranch(null)}
        onImagesUpdated={handleImagesUpdated}
      />

      <BranchDetailModal
        branch={detailBranch}
        warehouseTypes={meta.warehouse_types}
        onClose={() => setDetailBranch(null)}
        onBranchRefresh={refreshSingleBranch}
        onOpenImages={(b) => setImagesBranch(b)}
        onOpenEdit={(b) => openEdit(b)}
      />

      <ConfirmModal
        isOpen={!!archiveTarget}
        onClose={() => setArchiveTarget(null)}
        onConfirm={handleConfirmArchive}
        title="Archivar Sucursal"
        message={`¿Seguro que deseas archivar la sucursal "${archiveTarget?.name || ''}"? Podrás restaurarla más adelante desde los filtros.`}
        confirmText="Archivar"
        loading={saving}
      />
    </>
  );
}
