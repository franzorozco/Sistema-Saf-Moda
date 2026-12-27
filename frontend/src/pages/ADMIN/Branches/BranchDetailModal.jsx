import { useCallback, useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { branchService } from '../../../services/admin/branchService';
import {
  BRANCH_TYPE_BADGE_CLASS,
  BRANCH_TYPE_LABELS,
  EMPLOYMENT_STATUS_LABELS,
  formatDate,
  formatDateTime,
  formatMoney,
  WAREHOUSE_TYPE_LABELS,
} from './branchHelpers';

export default function BranchDetailModal({
  isOpen,
  onClose,
  branchId,
  variants = [],
  currencySymbol = 'Bs.',
  onChanged,
}) {
  const [activeTab, setActiveTab] = useState('summary'); // 'summary' | 'registers' | 'prices'
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [data, setData] = useState(null);

  // Formulario de precio diferenciado
  const [priceForm, setPriceForm] = useState({
    variant_id: '',
    sale_price: '',
    starts_at: '',
    ends_at: '',
    is_active: true,
  });
  const [savingPrice, setSavingPrice] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!branchId) return;
    setLoading(true);
    setError('');
    try {
      const res = await branchService.show(branchId);
      setData(res?.data || null);
    } catch (err) {
      setError(err?.message || 'No se pudo cargar el detalle de la sucursal.');
    } finally {
      setLoading(false);
    }
  }, [branchId]);

  useEffect(() => {
    if (!isOpen || !branchId) return;
    setActiveTab('summary');
    setFeedback('');
    setPriceForm({ variant_id: '', sale_price: '', starts_at: '', ends_at: '', is_active: true });
    loadDetail();
  }, [isOpen, branchId, loadDetail]);

  const branch = data?.branch;
  const warehouses = data?.warehouses || [];
  const cashRegisters = data?.cash_registers || [];
  const employees = data?.employees || [];
  const variantPrices = data?.variant_prices || [];
  const summary = data?.summary || {};

  const variantOptions = variants.map((v) => ({
    value: String(v.id),
    label: `${v.label} — Base: ${formatMoney(v.sale_price, currencySymbol)}`,
  }));

  const selectedVariantObj = variants.find((v) => String(v.id) === String(priceForm.variant_id));

  const handleSelectVariant = (val) => {
    const found = variants.find((v) => String(v.id) === String(val));
    setPriceForm((prev) => ({
      ...prev,
      variant_id: val,
      sale_price: prev.sale_price || (found ? String(found.sale_price) : ''),
    }));
  };

  const handleSavePrice = async (e) => {
    e.preventDefault();
    if (!branch || branch.deleted_at) return;
    setError('');
    setFeedback('');

    if (!priceForm.variant_id) {
      setError('Selecciona una variante de producto.');
      return;
    }
    const priceNum = Number(priceForm.sale_price);
    if (!priceNum || priceNum <= 0) {
      setError('Ingresa un precio especial válido mayor a 0.');
      return;
    }

    setSavingPrice(true);
    try {
      await branchService.saveVariantPrice(branch.id, {
        variant_id: Number(priceForm.variant_id),
        sale_price: priceNum,
        starts_at: priceForm.starts_at || null,
        ends_at: priceForm.ends_at || null,
        is_active: Boolean(priceForm.is_active),
      });
      setPriceForm({ variant_id: '', sale_price: '', starts_at: '', ends_at: '', is_active: true });
      setFeedback('Precio diferenciado guardado correctamente.');
      await loadDetail();
      onChanged?.();
    } catch (err) {
      setError(err?.message || 'No se pudo guardar el precio diferenciado.');
    } finally {
      setSavingPrice(false);
    }
  };

  const handleRemovePrice = async (variantId) => {
    if (!branch) return;
    setError('');
    setFeedback('');
    try {
      await branchService.removeVariantPrice(branch.id, variantId);
      setFeedback('Precio diferenciado eliminado.');
      await loadDetail();
      onChanged?.();
    } catch (err) {
      setError(err?.message || 'No se pudo eliminar el precio diferenciado.');
    }
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      eyebrow={branch ? `${branch.code} · Detalle operativo` : 'Detalle de sucursal'}
      title={branch ? branch.name : 'Cargando sucursal...'}
      size="xl"
      footer={
        <button type="button" className="admin-btn admin-btn-primary" onClick={onClose}>
          Cerrar
        </button>
      }
    >
      {error && <div className="admin-alert admin-alert-error">{error}</div>}
      {feedback && <div className="admin-alert admin-alert-success">{feedback}</div>}

      {loading && !branch ? (
        <div className="br-empty">Cargando información de la sucursal...</div>
      ) : branch ? (
        <div>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginBottom: '0.9rem' }}>
            <span className={`br-badge ${BRANCH_TYPE_BADGE_CLASS[branch.branch_type] || 'br-badge-retail'}`}>
              {branch.branch_type_label || BRANCH_TYPE_LABELS[branch.branch_type] || branch.branch_type}
            </span>
            {branch.is_main && <span className="br-badge br-badge-main">Principal</span>}
            {branch.deleted_at ? (
              <span className="br-badge br-badge-inactive">En papelera</span>
            ) : branch.is_active ? (
              <span className="br-badge br-badge-active">Activa</span>
            ) : (
              <span className="br-badge br-badge-inactive">Inactiva</span>
            )}
          </div>

          <div className="br-detail-stats">
            <div className="br-stat-mini">
              <span>Ventas del mes</span>
              <strong>{formatMoney(summary.month_sales_total, currencySymbol)}</strong>
            </div>
            <div className="br-stat-mini">
              <span>Unidades en stock</span>
              <strong>{Number(summary.stock_units_total || 0).toLocaleString('es-BO')}</strong>
            </div>
            <div className="br-stat-mini">
              <span>Tickets del mes</span>
              <strong>{Number(summary.month_sales_count || 0)}</strong>
            </div>
            <div className="br-stat-mini">
              <span>Ajustes propios</span>
              <strong>{Number(summary.settings_overrides_count || 0)}</strong>
            </div>
          </div>

          <div className="br-tabs">
            <button
              type="button"
              className={`br-tab-btn ${activeTab === 'summary' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('summary')}
            >
              Resumen y Almacenes
              <span className="br-tab-count">{warehouses.length}</span>
            </button>
            <button
              type="button"
              className={`br-tab-btn ${activeTab === 'registers' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('registers')}
            >
              Cajas y Personal
              <span className="br-tab-count">{cashRegisters.length + employees.length}</span>
            </button>
            <button
              type="button"
              className={`br-tab-btn ${activeTab === 'prices' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('prices')}
            >
              Precios Diferenciados
              <span className="br-tab-count">{variantPrices.length}</span>
            </button>
          </div>

          {activeTab === 'summary' && (
            <div className="admin-form-stack">
              <div className="br-section-box">
                <h4 className="br-section-title">Datos de ubicación y contacto</h4>
                <div className="br-info-grid">
                  <div>
                    <span className="br-info-label">Ciudad / Departamento</span>
                    <span>
                      {branch.city || '—'}
                      {branch.state_province ? `, ${branch.state_province}` : ''}
                    </span>
                  </div>
                  <div>
                    <span className="br-info-label">País</span>
                    <span>{branch.country || 'Bolivia'}</span>
                  </div>
                  <div>
                    <span className="br-info-label">Fecha de apertura</span>
                    <span>{formatDate(branch.opened_at)}</span>
                  </div>
                  <div style={{ gridColumn: 'span 2' }}>
                    <span className="br-info-label">Dirección</span>
                    <span>{branch.address_line || '—'}</span>
                  </div>
                  <div>
                    <span className="br-info-label">Teléfono</span>
                    <span>{branch.phone || '—'}</span>
                  </div>
                  <div>
                    <span className="br-info-label">Correo</span>
                    <span>{branch.email || '—'}</span>
                  </div>
                </div>
              </div>

              <div className="br-section-box">
                <h4 className="br-section-title">Almacenes vinculados</h4>
                {warehouses.length === 0 ? (
                  <div className="br-empty">Esta sucursal aún no tiene almacenes registrados.</div>
                ) : (
                  <div className="br-table-scroll">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Código</th>
                          <th>Nombre</th>
                          <th>Tipo</th>
                          <th>SKUs</th>
                          <th>Stock físico</th>
                          <th>Reservado</th>
                          <th>Estado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {warehouses.map((w) => (
                          <tr key={w.id}>
                            <td>
                              <span className="br-code">{w.code}</span>
                            </td>
                            <td>
                              <strong>{w.name}</strong>{' '}
                              {w.is_default && <span className="br-badge br-badge-main">Default</span>}
                            </td>
                            <td>{WAREHOUSE_TYPE_LABELS[w.warehouse_type] || w.warehouse_type}</td>
                            <td>{w.sku_count}</td>
                            <td>{Number(w.stock_units || 0).toLocaleString('es-BO')}</td>
                            <td>{Number(w.reserved_units || 0).toLocaleString('es-BO')}</td>
                            <td>
                              {w.is_active ? (
                                <span className="br-badge br-badge-active">Activo</span>
                              ) : (
                                <span className="br-badge br-badge-inactive">Inactivo</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'registers' && (
            <div className="admin-form-stack">
              <div className="br-section-box">
                <h4 className="br-section-title">Cajas registradoras</h4>
                {cashRegisters.length === 0 ? (
                  <div className="br-empty">No hay cajas registradoras asignadas a esta sucursal.</div>
                ) : (
                  <div className="br-table-scroll">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Código</th>
                          <th>Nombre</th>
                          <th>Estado</th>
                          <th>Sesión actual</th>
                        </tr>
                      </thead>
                      <tbody>
                        {cashRegisters.map((r) => (
                          <tr key={r.id}>
                            <td>
                              <span className="br-code">{r.code}</span>
                            </td>
                            <td>
                              <strong>{r.name}</strong>
                            </td>
                            <td>
                              {r.is_active ? (
                                <span className="br-badge br-badge-active">Activa</span>
                              ) : (
                                <span className="br-badge br-badge-inactive">Inactiva</span>
                              )}
                            </td>
                            <td>
                              {r.open_session ? (
                                <div>
                                  <span className="br-badge br-badge-open">Abierta</span>
                                  <div className="br-cell-sub">
                                    Por {r.open_session.opened_by || '—'} · {formatDateTime(r.open_session.opened_at)} · Apertura{' '}
                                    {formatMoney(r.open_session.opening_amount, currencySymbol)}
                                  </div>
                                </div>
                              ) : (
                                <span className="br-cell-sub">Cerrada</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="br-section-box">
                <h4 className="br-section-title">Personal asignado</h4>
                {employees.length === 0 ? (
                  <div className="br-empty">No hay empleados asignados a esta sucursal.</div>
                ) : (
                  <div className="br-table-scroll">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Código</th>
                          <th>Colaborador</th>
                          <th>Cargo</th>
                          <th>Asignación</th>
                          <th>Estado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {employees.map((emp) => (
                          <tr key={emp.id}>
                            <td>
                              <span className="br-code">{emp.employee_code}</span>
                            </td>
                            <td>
                              <strong>{emp.full_name}</strong>
                            </td>
                            <td>{emp.job_position}</td>
                            <td>
                              {emp.is_primary ? (
                                <span className="br-badge br-badge-main">Principal</span>
                              ) : (
                                <span className="br-cell-sub">Secundaria</span>
                              )}
                            </td>
                            <td>
                              <span
                                className={`br-badge ${
                                  emp.employment_status === 'active' ? 'br-badge-active' : 'br-badge-inactive'
                                }`}
                              >
                                {EMPLOYMENT_STATUS_LABELS[emp.employment_status] || emp.employment_status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'prices' && (
            <div className="admin-form-stack">
              {!branch.deleted_at && (
                <form className="br-section-box" onSubmit={handleSavePrice}>
                  <h4 className="br-section-title">Asignar o actualizar precio especial por sucursal</h4>
                  <div className="br-price-form">
                    <div className="admin-field">
                      <span>Variante de producto *</span>
                      <CustomSelect
                        value={priceForm.variant_id}
                        onChange={handleSelectVariant}
                        options={variantOptions}
                        placeholder="Seleccionar variante..."
                        emptyText="Sin variantes activas"
                      />
                    </div>

                    <label className="admin-field">
                      <span>
                        Precio ({currencySymbol}) *
                        {selectedVariantObj ? ` (base ${selectedVariantObj.sale_price})` : ''}
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        className="admin-input"
                        placeholder="0.00"
                        value={priceForm.sale_price}
                        onChange={(e) => setPriceForm((p) => ({ ...p, sale_price: e.target.value }))}
                      />
                    </label>

                    <label className="admin-field">
                      <span>Desde</span>
                      <input
                        type="date"
                        className="admin-input"
                        value={priceForm.starts_at}
                        onChange={(e) => setPriceForm((p) => ({ ...p, starts_at: e.target.value }))}
                      />
                    </label>

                    <label className="admin-field">
                      <span>Hasta</span>
                      <input
                        type="date"
                        className="admin-input"
                        value={priceForm.ends_at}
                        onChange={(e) => setPriceForm((p) => ({ ...p, ends_at: e.target.value }))}
                      />
                    </label>

                    <button
                      type="submit"
                      className="admin-btn admin-btn-primary"
                      disabled={savingPrice}
                    >
                      {savingPrice ? 'Guardando...' : 'Guardar'}
                    </button>
                  </div>
                </form>
              )}

              <div className="br-section-box">
                <h4 className="br-section-title">Precios diferenciados vigentes</h4>
                {variantPrices.length === 0 ? (
                  <div className="br-empty">
                    Esta sucursal usa el precio base global para todas las variantes.
                  </div>
                ) : (
                  <div className="br-table-scroll">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>SKU</th>
                          <th>Producto / Variante</th>
                          <th>Precio base</th>
                          <th>Precio sucursal</th>
                          <th>Vigencia</th>
                          <th>Estado</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {variantPrices.map((vp) => {
                          const diff = Number(vp.sale_price) - Number(vp.base_sale_price);
                          return (
                            <tr key={`${vp.branch_id}-${vp.variant_id}`}>
                              <td>
                                <span className="br-code">{vp.sku}</span>
                              </td>
                              <td>
                                <strong>{vp.product_name}</strong>
                                {vp.variant_label && (
                                  <div className="br-cell-sub">{vp.variant_label}</div>
                                )}
                              </td>
                              <td>{formatMoney(vp.base_sale_price, currencySymbol)}</td>
                              <td>
                                <strong>{formatMoney(vp.sale_price, currencySymbol)}</strong>
                                {diff !== 0 && (
                                  <div className={diff > 0 ? 'br-diff-up' : 'br-diff-down'}>
                                    {diff > 0 ? '+' : ''}
                                    {formatMoney(diff, currencySymbol)}
                                  </div>
                                )}
                              </td>
                              <td>
                                {vp.starts_at || vp.ends_at
                                  ? `${vp.starts_at ? formatDate(vp.starts_at) : '∞'} → ${
                                      vp.ends_at ? formatDate(vp.ends_at) : '∞'
                                    }`
                                  : 'Permanente'}
                              </td>
                              <td>
                                {vp.is_active ? (
                                  <span className="br-badge br-badge-active">Activo</span>
                                ) : (
                                  <span className="br-badge br-badge-inactive">Inactivo</span>
                                )}
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <button
                                  type="button"
                                  className="admin-btn admin-btn-danger br-btn-xs"
                                  onClick={() => handleRemovePrice(vp.variant_id)}
                                >
                                  Quitar
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      ) : null}
    </BaseModal>
  );
}
