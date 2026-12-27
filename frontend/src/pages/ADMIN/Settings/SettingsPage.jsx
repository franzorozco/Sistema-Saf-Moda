import { useEffect, useMemo, useState } from 'react';
import CustomSelect from '../../../components/CustomSelect';
import { useSettings } from '../../../context/SettingsContext';
import { settingsService } from '../../../services/admin/settingsService';
import './settings.css';

const TAB_GROUPS = {
  general: ['general'],
  pos: ['pos'],
  loyalty_layaway: ['loyalty', 'layaway'],
  operations: ['inventory', 'sales'],
};

const METHOD_TYPE_OPTIONS = [
  { value: 'cash', label: 'Efectivo' },
  { value: 'qr_transfer', label: 'QR / Transferencia' },
  { value: 'card', label: 'Tarjeta Débito/Crédito' },
  { value: 'store_credit', label: 'Crédito en Tienda' },
  { value: 'gift_card', label: 'Gift Card' },
  { value: 'other', label: 'Otro' },
];

export default function SettingsPage() {
  const { refreshSettings } = useSettings();

  const [activeTab, setActiveTab] = useState('general');
  const [branchId, setBranchId] = useState('');
  const [branches, setBranches] = useState([]);
  const [groups, setGroups] = useState([]);
  const [paymentMethods, setPaymentMethods] = useState([]);
  const [draftValues, setDraftValues] = useState({});
  const [initialValues, setInitialValues] = useState({});

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Nuevo método de pago
  const [pmCode, setPmCode] = useState('');
  const [pmName, setPmName] = useState('');
  const [pmType, setPmType] = useState('qr_transfer');
  const [pmSaving, setPmSaving] = useState(false);

  const hydrateValues = (loadedGroups) => {
    const map = {};
    (loadedGroups || []).forEach((g) => {
      (g.items || []).forEach((item) => {
        map[item.key] = item.effective_value;
      });
    });
    setDraftValues(map);
    setInitialValues(map);
  };

  const loadSettings = async (targetBranchId = branchId) => {
    setLoading(true);
    setError('');
    try {
      const res = await settingsService.getAll(targetBranchId);
      const data = res.data || {};
      setGroups(data.groups || []);
      setBranches(data.branches || []);
      setPaymentMethods(data.payment_methods || []);
      hydrateValues(data.groups || []);
    } catch (err) {
      setError(err.message || 'No se pudo cargar la configuración.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings(branchId);
  }, [branchId]);

  const dirtyKeys = useMemo(() => {
    return Object.keys(draftValues).filter(
      (key) => String(draftValues[key] ?? '') !== String(initialValues[key] ?? '')
    );
  }, [draftValues, initialValues]);

  const visibleGroups = useMemo(() => {
    const allowed = TAB_GROUPS[activeTab] || [];
    return groups.filter((g) => allowed.includes(g.group_name));
  }, [groups, activeTab]);

  const handleFieldChange = (key, value) => {
    setDraftValues((prev) => ({ ...prev, [key]: value }));
  };

  const showToast = (msg) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(''), 4000);
  };

  const handleSave = async () => {
    if (dirtyKeys.length === 0 || saving) return;
    setSaving(true);
    setError('');
    try {
      const payload = {
        branch_id: branchId ? Number(branchId) : null,
        settings: dirtyKeys.map((key) => ({
          key,
          value: draftValues[key],
        })),
      };
      const res = await settingsService.update(payload);
      const updatedGroups = res.data?.groups || [];
      setGroups(updatedGroups);
      hydrateValues(updatedGroups);
      await refreshSettings();
      showToast('Configuración guardada y aplicada en todo el sistema.');
    } catch (err) {
      setError(err.message || 'No se pudo guardar la configuración.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetOverride = async (key) => {
    if (!branchId) return;
    setSaving(true);
    setError('');
    try {
      const res = await settingsService.resetOverride(key, Number(branchId));
      const updatedGroups = res.data?.groups || [];
      setGroups(updatedGroups);
      hydrateValues(updatedGroups);
      await refreshSettings();
      showToast('Se restauró el valor global para esta sucursal.');
    } catch (err) {
      setError(err.message || 'No se pudo restaurar el valor global.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddPaymentMethod = async (e) => {
    e.preventDefault();
    if (!pmCode.trim() || !pmName.trim() || pmSaving) return;
    setPmSaving(true);
    setError('');
    try {
      const res = await settingsService.createPaymentMethod({
        code: pmCode.trim().toUpperCase(),
        name: pmName.trim(),
        method_type: pmType,
        is_active: true,
      });
      setPaymentMethods((prev) => [...prev, res.data]);
      setPmCode('');
      setPmName('');
      showToast(`Método de pago "${res.data?.name}" agregado.`);
    } catch (err) {
      setError(err.message || 'No se pudo crear el método de pago.');
    } finally {
      setPmSaving(false);
    }
  };

  const handleTogglePaymentMethod = async (pm) => {
    setError('');
    try {
      const res = await settingsService.togglePaymentMethod(pm.id);
      setPaymentMethods((prev) => prev.map((m) => (m.id === pm.id ? res.data : m)));
      showToast(res.message || 'Método de pago actualizado.');
    } catch (err) {
      setError(err.message || 'No se pudo cambiar el estado del método.');
    }
  };

  const selectedBranchObj = branches.find((b) => String(b.id) === String(branchId));

  const renderControl = (item) => {
    const val = draftValues[item.key];

    if (item.value_type === 'boolean') {
      return (
        <label className="admin-switch" title={item.label}>
          <input
            type="checkbox"
            checked={Boolean(val)}
            onChange={(e) => handleFieldChange(item.key, e.target.checked)}
          />
          <span className="admin-switch-slider" />
        </label>
      );
    }

    if (item.options && Array.isArray(item.options)) {
      return (
        <div style={{ width: '100%' }}>
          <CustomSelect
            value={String(val ?? '')}
            onChange={(nextVal) => handleFieldChange(item.key, nextVal)}
            options={item.options}
          />
        </div>
      );
    }

    if (item.value_type === 'integer' || item.value_type === 'decimal') {
      return (
        <input
          type="number"
          step={item.value_type === 'decimal' ? '0.01' : '1'}
          min="0"
          className="admin-input"
          value={val ?? ''}
          onChange={(e) => handleFieldChange(item.key, e.target.value)}
        />
      );
    }

    return (
      <input
        type="text"
        className="admin-input"
        value={val ?? ''}
        onChange={(e) => handleFieldChange(item.key, e.target.value)}
      />
    );
  };

  return (
    <section className="admin-panel">
      <header className="admin-header">
        <div>
          <h1>Configuración del Sistema</h1>
          <p>
            Parámetros globales o por sucursal con efecto real en POS, facturación, apartados, fidelización y devoluciones.
          </p>
        </div>
        <div className="admin-actions-row">
          <button
            type="button"
            className="admin-btn"
            onClick={() => loadSettings(branchId)}
            disabled={loading || saving}
          >
            Recargar
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-primary"
            onClick={handleSave}
            disabled={dirtyKeys.length === 0 || saving}
          >
            {saving
              ? 'Guardando...'
              : dirtyKeys.length > 0
                ? `Guardar Cambios (${dirtyKeys.length})`
                : 'Sin cambios'}
          </button>
        </div>
      </header>

      {/* SELECTOR DE ÁMBITO (GLOBAL VS SUCURSAL) */}
      <div className="cfg-scope-banner">
        <div className="cfg-scope-info">
          <strong>
            Ámbito activo:{' '}
            {selectedBranchObj
              ? `Sucursal ${selectedBranchObj.name} (${selectedBranchObj.code})`
              : 'Global — Toda la tienda'}
          </strong>
          <span>
            {selectedBranchObj
              ? 'Los valores modificados aplicarán solo a esta sucursal; los demás heredan la configuración global.'
              : 'Los cambios globales se aplican a todas las sucursales que no tengan un valor personalizado.'}
          </span>
        </div>
        <div className="cfg-scope-select">
          <CustomSelect
            value={branchId}
            onChange={setBranchId}
            options={[
              { value: '', label: 'Global (Toda la tienda)' },
              ...branches.map((b) => ({
                value: String(b.id),
                label: `Sucursal: ${b.code} · ${b.name}`,
              })),
            ]}
          />
        </div>
      </div>

      {error && <div className="admin-alert">{error}</div>}
      {successMsg && <div className="cfg-alert-success">{successMsg}</div>}

      {dirtyKeys.length > 0 && (
        <div className="cfg-sticky-save">
          <span>
            Tienes <strong>{dirtyKeys.length}</strong> parámetro(s) modificado(s) sin guardar.
          </span>
          <div className="admin-actions-row">
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              style={{ background: 'transparent', color: '#fff', borderColor: 'rgba(255,255,255,0.4)' }}
              onClick={() => setDraftValues(initialValues)}
              disabled={saving}
            >
              Descartar
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-sm"
              style={{ background: '#ffffff', color: 'var(--admin-espresso)' }}
              onClick={handleSave}
              disabled={saving}
            >
              {saving ? 'Guardando...' : 'Guardar Ahora'}
            </button>
          </div>
        </div>
      )}

      {/* TABS */}
      <div className="admin-tabs">
        <button
          type="button"
          className={`admin-tab ${activeTab === 'general' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('general')}
        >
          Tienda e Identidad
        </button>
        <button
          type="button"
          className={`admin-tab ${activeTab === 'pos' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('pos')}
        >
          POS, Comprobantes y Pagos
        </button>
        <button
          type="button"
          className={`admin-tab ${activeTab === 'loyalty_layaway' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('loyalty_layaway')}
        >
          Fidelización y Apartados
        </button>
        <button
          type="button"
          className={`admin-tab ${activeTab === 'operations' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('operations')}
        >
          Inventario, Devoluciones y Comisiones
        </button>
      </div>

      {loading ? (
        <p className="admin-empty">Cargando configuraciones...</p>
      ) : (
        <div className={activeTab === 'general' ? 'cfg-layout' : 'admin-form'}>
          <div className="admin-form">
            {visibleGroups.map((group) => (
              <section key={group.group_name} className="cfg-group-card">
                <div className="cfg-group-head">
                  <h2>{group.label}</h2>
                  <span className="admin-subtext">{group.items.length} parámetro(s)</span>
                </div>

                <div className="cfg-rows">
                  {group.items.map((item) => {
                    const isDirty = dirtyKeys.includes(item.key);
                    return (
                      <div
                        key={item.key}
                        className={`cfg-row ${item.is_overridden ? 'is-overridden' : ''} ${
                          isDirty ? 'is-dirty' : ''
                        }`}
                      >
                        <div className="cfg-row-meta">
                          <div className="cfg-row-label">
                            <span>{item.label}</span>
                            {item.is_overridden && (
                              <span className="cfg-override-tag">Personalizado en sucursal</span>
                            )}
                          </div>
                          <span className="cfg-row-desc">{item.description}</span>
                          {item.is_overridden && (
                            <div className="cfg-row-inherit">
                              Valor global: <strong>{String(item.global_value)}</strong> ·{' '}
                              <button
                                type="button"
                                className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                                style={{ padding: '0.1rem 0.35rem' }}
                                onClick={() => handleResetOverride(item.key)}
                                disabled={saving}
                              >
                                Restaurar global
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="cfg-row-control">{renderControl(item)}</div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}

            {/* GESTIÓN DE MÉTODOS DE PAGO EN LA PESTAÑA POS */}
            {activeTab === 'pos' && (
              <section className="cfg-group-card">
                <div className="cfg-group-head">
                  <h2>Métodos de Pago Activos (POS, Ventas y Apartados)</h2>
                  <span className="admin-subtext">{paymentMethods.length} registrado(s)</span>
                </div>

                <form className="cfg-pm-form" onSubmit={handleAddPaymentMethod}>
                  <div className="admin-field">
                    <label>Código *</label>
                    <input
                      className="admin-input"
                      value={pmCode}
                      onChange={(e) => setPmCode(e.target.value.toUpperCase())}
                      placeholder="YAPE"
                      maxLength={30}
                      required
                    />
                  </div>
                  <div className="admin-field">
                    <label>Nombre visible *</label>
                    <input
                      className="admin-input"
                      value={pmName}
                      onChange={(e) => setPmName(e.target.value)}
                      placeholder="Ej. QR Banco Unión / Yape"
                      maxLength={80}
                      required
                    />
                  </div>
                  <div className="admin-field">
                    <label>Tipo interno</label>
                    <CustomSelect
                      value={pmType}
                      onChange={setPmType}
                      options={METHOD_TYPE_OPTIONS}
                    />
                  </div>
                  <button
                    type="submit"
                    className="admin-btn admin-btn-primary"
                    disabled={pmSaving}
                  >
                    {pmSaving ? 'Creando...' : '+ Agregar'}
                  </button>
                </form>

                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Código</th>
                        <th>Nombre</th>
                        <th>Tipo</th>
                        <th>Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paymentMethods.map((pm) => (
                        <tr key={pm.id}>
                          <td>
                            <span className="admin-code-tag">{pm.code}</span>
                          </td>
                          <td>
                            <strong>{pm.name}</strong>
                          </td>
                          <td>
                            {METHOD_TYPE_OPTIONS.find((o) => o.value === pm.method_type)?.label ||
                              pm.method_type}
                          </td>
                          <td>
                            <label className="admin-switch" title="Activar / Desactivar método">
                              <input
                                type="checkbox"
                                checked={Boolean(pm.is_active)}
                                onChange={() => handleTogglePaymentMethod(pm)}
                              />
                              <span className="admin-switch-slider" />
                            </label>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>

          {/* VISTA PREVIA EN VIVO DEL COMPROBANTE (solo en Tienda e Identidad) */}
          {activeTab === 'general' && (
            <aside className="cfg-preview-card">
              <div>
                <h3 className="cfg-row-label" style={{ margin: 0 }}>
                  Vista previa en vivo del comprobante
                </h3>
                <span className="cfg-row-desc">
                  Así se verá el encabezado y pie al imprimir recibos en Ventas y POS.
                </span>
              </div>

              <div className="cfg-receipt-preview">
                <h3>{draftValues.store_name || 'SAF MODA'}</h3>
                {draftValues.store_tax_id && <span>NIT: {draftValues.store_tax_id}</span>}
                <span>{selectedBranchObj?.name || 'Sucursal Principal'}</span>
                {draftValues.store_phone && <span>Tel: {draftValues.store_phone}</span>}
                <hr />
                <span>
                  {draftValues.default_receipt_series || 'REC'}-000001
                </span>
                <span>Cliente: {draftValues.default_customer_name || 'SIN NOMBRE'}</span>
                <hr />
                <strong>
                  TOTAL: {draftValues.currency_symbol || 'Bs.'} 280.00 (
                  {draftValues.default_currency || 'BOB'})
                </strong>
                <hr />
                <span style={{ color: 'var(--admin-muted)', fontSize: '0.76rem' }}>
                  {draftValues.receipt_footer_message || '¡Gracias por su compra en SafModa!'}
                </span>
              </div>
            </aside>
          )}
        </div>
      )}
    </section>
  );
}
