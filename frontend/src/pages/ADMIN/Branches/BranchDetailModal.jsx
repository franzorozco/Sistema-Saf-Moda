import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { branchService } from '../../../services/admin/branchService';

const WAREHOUSE_TYPE_LABELS = {
  sales_floor: 'Piso de Venta',
  backroom: 'Trastienda / Bodega',
  central_storage: 'Almacén Central',
  transit: 'Tránsito',
};

function cleanWhatsApp(number) {
  return String(number || '').replace(/[^\d]/g, '');
}

export default function BranchDetailModal({
  branch,
  warehouseTypes = [],
  onClose,
  onBranchRefresh,
  onOpenImages,
  onOpenEdit,
}) {
  const [tab, setTab] = useState('summary'); // 'summary' | 'warehouses' | 'registers'
  const [activePhoto, setActivePhoto] = useState('');
  const [lightboxUrl, setLightboxUrl] = useState('');

  // Form Almacén
  const [whCode, setWhCode] = useState('');
  const [whName, setWhName] = useState('');
  const [whType, setWhType] = useState('backroom');

  // Form Caja Registradora
  const [crCode, setCrCode] = useState('');
  const [crName, setCrName] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!branch) return;
    setTab('summary');
    setActivePhoto(branch.cover_image_url || branch.images?.[0]?.image_url || '');
    setLightboxUrl('');
    setWhCode('');
    setWhName('');
    setWhType('backroom');
    setCrCode('');
    setCrName('');
    setError('');
  }, [branch?.id, branch?.cover_image_url]);

  if (!branch) return null;

  const whOptions =
    warehouseTypes.length > 0
      ? warehouseTypes
      : [
          { value: 'sales_floor', label: 'Piso de Venta' },
          { value: 'backroom', label: 'Trastienda / Bodega' },
          { value: 'central_storage', label: 'Almacén Central' },
          { value: 'transit', label: 'Tránsito' },
        ];

  const handleAddWarehouse = async (e) => {
    e.preventDefault();
    if (!whName.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      await branchService.createWarehouse({
        branch_id: branch.id,
        code: whCode.trim() || null,
        name: whName.trim(),
        warehouse_type: whType,
        is_default: (branch.warehouses || []).length === 0,
        is_active: true,
      });
      setWhCode('');
      setWhName('');
      await onBranchRefresh(branch.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleWarehouse = async (w) => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await branchService.updateWarehouse(w.id, { is_active: !w.is_active });
      await onBranchRefresh(branch.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleAddCashRegister = async (e) => {
    e.preventDefault();
    if (!crName.trim() || saving) return;
    setSaving(true);
    setError('');
    try {
      await branchService.createCashRegister(branch.id, {
        code: crCode.trim() || null,
        name: crName.trim(),
        is_active: true,
      });
      setCrCode('');
      setCrName('');
      await onBranchRefresh(branch.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRegister = async (cr) => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await branchService.updateCashRegister(cr.id, { is_active: !cr.is_active });
      await onBranchRefresh(branch.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRegister = async (cr) => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await branchService.deleteCashRegister(cr.id);
      await onBranchRefresh(branch.id);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <BaseModal
        isOpen={!!branch}
        onClose={onClose}
        eyebrow={`${branch.code} · ${branch.city}`}
        title={branch.name}
        size="xl"
        footer={
          <>
            <button
              type="button"
              className="admin-btn"
              onClick={() => {
                onClose();
                onOpenImages(branch);
              }}
            >
              Gestionar Fotos ({branch.images_count || 0})
            </button>
            <button
              type="button"
              className="admin-btn"
              onClick={() => {
                onClose();
                onOpenEdit(branch);
              }}
            >
              Editar Sucursal
            </button>
            <button type="button" className="admin-btn admin-btn-primary" onClick={onClose}>
              Cerrar
            </button>
          </>
        }
      >
        <div className="admin-form">
          <div className="admin-tabs">
            <button
              type="button"
              className={`admin-tab ${tab === 'summary' ? 'is-active' : ''}`}
              onClick={() => setTab('summary')}
            >
              Resumen y Contacto
            </button>
            <button
              type="button"
              className={`admin-tab ${tab === 'warehouses' ? 'is-active' : ''}`}
              onClick={() => setTab('warehouses')}
            >
              Almacenes ({branch.warehouses?.length || 0})
            </button>
            <button
              type="button"
              className={`admin-tab ${tab === 'registers' ? 'is-active' : ''}`}
              onClick={() => setTab('registers')}
            >
              Cajas POS ({branch.cash_registers?.length || 0})
            </button>
          </div>

          {error && <div className="admin-alert">{error}</div>}

          {tab === 'summary' && (
            <>
              <div className="br-detail-hero">
                <div>
                  <div
                    className="br-detail-cover"
                    onClick={() => activePhoto && setLightboxUrl(activePhoto)}
                  >
                    {activePhoto ? (
                      <img src={activePhoto} alt={branch.name} />
                    ) : (
                      <div className="br-cover-placeholder">
                        <span>Sin fotografía</span>
                      </div>
                    )}
                  </div>
                  {(branch.images || []).length > 1 && (
                    <div className="br-detail-thumbs">
                      {branch.images.map((img) => (
                        <button
                          key={img.id}
                          type="button"
                          className="br-detail-thumb"
                          onClick={() => setActivePhoto(img.image_url)}
                        >
                          <img src={img.image_url} alt={img.caption || branch.name} />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="br-detail-grid">
                  <div className="br-detail-card">
                    <h4>Ubicación y Horario</h4>
                    <span>
                      <strong>{branch.address_line}</strong>
                    </span>
                    <span className="br-muted">
                      {[branch.city, branch.state_province, branch.country].filter(Boolean).join(', ')}
                    </span>
                    {branch.business_hours && (
                      <span>Horario: {branch.business_hours}</span>
                    )}
                    {branch.opened_at && (
                      <span className="br-muted">Apertura: {branch.opened_at}</span>
                    )}
                    {branch.maps_url && (
                      <a
                        href={branch.maps_url}
                        target="_blank"
                        rel="noreferrer"
                        className="br-phone-chip"
                      >
                        Abrir en Google Maps
                      </a>
                    )}
                  </div>

                  <div className="br-detail-card">
                    <h4>Teléfonos y Contacto</h4>
                    {branch.email && <span>Correo: {branch.email}</span>}
                    {(branch.phones || []).length === 0 ? (
                      <span className="br-muted">Sin teléfonos registrados.</span>
                    ) : (
                      <div className="br-phone-chips">
                        {branch.phones.map((ph, i) => (
                          <a
                            key={`${ph.number}-${i}`}
                            href={
                              ph.is_whatsapp
                                ? `https://wa.me/${cleanWhatsApp(ph.number)}`
                                : `tel:${ph.number}`
                            }
                            target={ph.is_whatsapp ? '_blank' : undefined}
                            rel={ph.is_whatsapp ? 'noreferrer' : undefined}
                            className={`br-phone-chip ${ph.is_whatsapp ? 'is-wa' : ''}`}
                          >
                            {ph.label}: {ph.number} {ph.is_whatsapp ? '· WhatsApp' : ''}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="br-detail-card">
                    <h4>Encargados Asignados</h4>
                    {(branch.managers || []).length === 0 ? (
                      <span className="br-muted">Sin encargados asignados todavía.</span>
                    ) : (
                      <div className="br-manager-chip-list">
                        {branch.managers.map((m) => (
                          <div key={m.id} className="br-manager-row">
                            <div>
                              <span className="br-manager-name">{m.name}</span>
                              {(m.phone || m.email) && (
                                <span className="admin-subtext">
                                  {[m.phone, m.email].filter(Boolean).join(' · ')}
                                </span>
                              )}
                            </div>
                            <span className="br-manager-role">{m.role_label}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="br-detail-card">
                    <h4>Operación y Notas</h4>
                    <span>
                      Stock actual: <strong>{branch.stock_units || 0} unidades</strong>
                    </span>
                    <span>
                      Personal vinculado: <strong>{branch.employees_count || 0} empleado(s)</strong>
                    </span>
                    {branch.notes && <span className="br-muted">{branch.notes}</span>}
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === 'warehouses' && (
            <>
              <form className="br-inline-form" onSubmit={handleAddWarehouse}>
                <div className="admin-field">
                  <label>Código</label>
                  <input
                    className="admin-input"
                    value={whCode}
                    onChange={(e) => setWhCode(e.target.value)}
                    placeholder="Auto"
                  />
                </div>
                <div className="admin-field">
                  <label>Nombre del Almacén *</label>
                  <input
                    className="admin-input"
                    value={whName}
                    onChange={(e) => setWhName(e.target.value)}
                    placeholder="Ej. Bodega Planta Alta"
                    required
                  />
                </div>
                <div className="admin-field">
                  <label>Tipo</label>
                  <CustomSelect value={whType} onChange={setWhType} options={whOptions} />
                </div>
                <button type="submit" className="admin-btn admin-btn-primary" disabled={saving}>
                  + Agregar
                </button>
              </form>

              <div className="admin-table-wrap">
                {(branch.warehouses || []).length === 0 ? (
                  <p className="admin-empty">Esta sucursal no tiene almacenes configurados.</p>
                ) : (
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Código</th>
                        <th>Almacén</th>
                        <th>Tipo</th>
                        <th>Stock</th>
                        <th>Estado</th>
                        <th>Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {branch.warehouses.map((w) => (
                        <tr key={w.id}>
                          <td>
                            <span className="admin-code-tag">{w.code}</span>
                          </td>
                          <td>
                            <strong>{w.name}</strong>
                            {w.is_default && <span className="admin-subtext">Predeterminado</span>}
                          </td>
                          <td>{WAREHOUSE_TYPE_LABELS[w.warehouse_type] || w.warehouse_type}</td>
                          <td>
                            <strong>{w.total_units}</strong> u. ({w.variant_rows} SKUs)
                          </td>
                          <td>
                            <span className={`admin-badge ${w.is_active ? '' : 'admin-badge-muted'}`}>
                              {w.is_active ? 'Activo' : 'Inactivo'}
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="admin-btn admin-btn-sm admin-btn-ghost"
                              disabled={saving}
                              onClick={() => handleToggleWarehouse(w)}
                            >
                              {w.is_active ? 'Desactivar' : 'Activar'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}

          {tab === 'registers' && (
            <>
              <form className="br-inline-form-cr" onSubmit={handleAddCashRegister}>
                <div className="admin-field">
                  <label>Código</label>
                  <input
                    className="admin-input"
                    value={crCode}
                    onChange={(e) => setCrCode(e.target.value)}
                    placeholder="Auto (CAJA-02)"
                  />
                </div>
                <div className="admin-field">
                  <label>Nombre de la Caja Registradora *</label>
                  <input
                    className="admin-input"
                    value={crName}
                    onChange={(e) => setCrName(e.target.value)}
                    placeholder="Ej. Caja Secundaria / Vitrina"
                    required
                  />
                </div>
                <button type="submit" className="admin-btn admin-btn-primary" disabled={saving}>
                  + Agregar Caja
                </button>
              </form>

              <div className="admin-table-wrap">
                {(branch.cash_registers || []).length === 0 ? (
                  <p className="admin-empty">Esta sucursal aún no tiene cajas registradoras.</p>
                ) : (
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Código</th>
                        <th>Caja POS</th>
                        <th>Turno</th>
                        <th>Estado</th>
                        <th>Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {branch.cash_registers.map((cr) => (
                        <tr key={cr.id}>
                          <td>
                            <span className="admin-code-tag">{cr.code}</span>
                          </td>
                          <td>
                            <strong>{cr.name}</strong>
                          </td>
                          <td>
                            {cr.open_session_id ? (
                              <span className="admin-badge">Turno Abierto</span>
                            ) : (
                              <span className="admin-subtext">Cerrada</span>
                            )}
                          </td>
                          <td>
                            <span className={`admin-badge ${cr.is_active ? '' : 'admin-badge-muted'}`}>
                              {cr.is_active ? 'Activa' : 'Inactiva'}
                            </span>
                          </td>
                          <td>
                            <div className="admin-actions-row">
                              <button
                                type="button"
                                className="admin-btn admin-btn-sm admin-btn-ghost"
                                disabled={saving}
                                onClick={() => handleToggleRegister(cr)}
                              >
                                {cr.is_active ? 'Desactivar' : 'Activar'}
                              </button>
                              <button
                                type="button"
                                className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                                disabled={saving || !!cr.open_session_id}
                                onClick={() => handleDeleteRegister(cr)}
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
            </>
          )}
        </div>
      </BaseModal>

      {lightboxUrl && (
        <div
          className="pimg-lightbox"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxUrl('')}
        >
          <img
            src={lightboxUrl}
            alt={branch.name}
            className="pimg-lightbox-img"
            onClick={(e) => e.stopPropagation()}
          />
          <div className="pimg-lightbox-bar" onClick={(e) => e.stopPropagation()}>
            <span>{branch.name}</span>
            <button
              type="button"
              className="pimg-lightbox-close"
              onClick={() => setLightboxUrl('')}
            >
              Cerrar vista previa
            </button>
          </div>
        </div>
      )}
    </>
  );
}
