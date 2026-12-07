import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { branchService } from '../../../services/admin/branchService';

const EMPTY_PHONE = () => ({
  id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  label: 'Tienda / Ventas',
  number: '',
  is_whatsapp: true,
});

const EMPTY_MANAGER = (isPrimary = false) => ({
  id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  employee_id: '',
  manager_name: '',
  role_label: isPrimary ? 'Encargado Principal' : 'Encargado de Turno',
  phone: '',
  email: '',
  is_primary: isPrimary,
});

const INITIAL_FORM = {
  code: '',
  name: '',
  branch_type: 'retail',
  country: 'Bolivia',
  state_province: '',
  city: '',
  address_line: '',
  business_hours: 'Lun - Sáb 09:30 - 20:30',
  maps_url: '',
  email: '',
  opened_at: '',
  notes: '',
  is_main: false,
  is_active: true,
  create_default_warehouse: true,
  create_default_cash_register: true,
};

export default function BranchFormModal({
  isOpen,
  branch,
  employees = [],
  branchTypes = [],
  onClose,
  onSaved,
}) {
  const [form, setForm] = useState(INITIAL_FORM);
  const [phones, setPhones] = useState([EMPTY_PHONE()]);
  const [managers, setManagers] = useState([EMPTY_MANAGER(true)]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');

    if (branch) {
      setForm({
        code: branch.code || '',
        name: branch.name || '',
        branch_type: branch.branch_type || 'retail',
        country: branch.country || 'Bolivia',
        state_province: branch.state_province || '',
        city: branch.city || '',
        address_line: branch.address_line || '',
        business_hours: branch.business_hours || '',
        maps_url: branch.maps_url || '',
        email: branch.email || '',
        opened_at: branch.opened_at || '',
        notes: branch.notes || '',
        is_main: !!branch.is_main,
        is_active: !!branch.is_active,
        create_default_warehouse: false,
        create_default_cash_register: false,
      });

      const existingPhones = (branch.phones || []).map((p, idx) => ({
        id: `ph-${idx}-${Date.now()}`,
        label: p.label || 'Principal',
        number: p.number || '',
        is_whatsapp: !!p.is_whatsapp,
      }));
      setPhones(existingPhones.length > 0 ? existingPhones : [EMPTY_PHONE()]);

      const existingManagers = (branch.managers || []).map((m, idx) => ({
        id: `mg-${m.id || idx}-${Date.now()}`,
        employee_id: m.employee_id ? String(m.employee_id) : '',
        manager_name: m.manager_name || (m.employee_id ? '' : m.name || ''),
        role_label: m.role_label || 'Encargado',
        phone: m.phone || '',
        email: m.email || '',
        is_primary: !!m.is_primary,
      }));
      setManagers(existingManagers.length > 0 ? existingManagers : [EMPTY_MANAGER(true)]);
    } else {
      setForm(INITIAL_FORM);
      setPhones([EMPTY_PHONE()]);
      setManagers([EMPTY_MANAGER(true)]);
    }
  }, [isOpen, branch]);

  const setField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  // Gestión de teléfonos múltiples
  const updatePhone = (id, key, value) => {
    setPhones((prev) => prev.map((p) => (p.id === id ? { ...p, [key]: value } : p)));
  };

  const addPhone = () => {
    setPhones((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: prev.length === 1 ? 'Caja / Atención' : 'Teléfono adicional',
        number: '',
        is_whatsapp: false,
      },
    ]);
  };

  const removePhone = (id) => {
    setPhones((prev) => (prev.length > 1 ? prev.filter((p) => p.id !== id) : prev));
  };

  // Gestión de encargados múltiples
  const updateManager = (id, key, value) => {
    setManagers((prev) =>
      prev.map((m) => {
        if (key === 'is_primary' && value === true) {
          return { ...m, is_primary: m.id === id };
        }
        if (m.id !== id) return m;

        // Si elige un empleado registrado, prellenar teléfono y correo si estaban vacíos
        if (key === 'employee_id') {
          const emp = employees.find((e) => String(e.id) === String(value));
          return {
            ...m,
            employee_id: value,
            manager_name: value ? '' : m.manager_name,
            phone: emp?.phone || m.phone,
            email: emp?.email || m.email,
          };
        }
        return { ...m, [key]: value };
      })
    );
  };

  const addManager = () => {
    setManagers((prev) => [...prev, EMPTY_MANAGER(prev.length === 0)]);
  };

  const removeManager = (id) => {
    setManagers((prev) => {
      const next = prev.filter((m) => m.id !== id);
      if (next.length > 0 && !next.some((m) => m.is_primary)) {
        next[0] = { ...next[0], is_primary: true };
      }
      return next;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;

    setSaving(true);
    setError('');

    try {
      const validPhones = phones
        .filter((p) => p.number.trim() !== '')
        .map((p) => ({
          label: p.label.trim() || 'Principal',
          number: p.number.trim(),
          is_whatsapp: !!p.is_whatsapp,
        }));

      const validManagers = managers
        .filter((m) => m.employee_id || m.manager_name.trim() !== '')
        .map((m) => ({
          employee_id: m.employee_id ? Number(m.employee_id) : null,
          manager_name: m.employee_id ? null : m.manager_name.trim(),
          role_label: m.role_label.trim() || 'Encargado',
          phone: m.phone.trim() || null,
          email: m.email.trim() || null,
          is_primary: !!m.is_primary,
        }));

      const payload = {
        code: form.code.trim() || null,
        name: form.name.trim(),
        branch_type: form.branch_type,
        country: form.country.trim() || 'Bolivia',
        state_province: form.state_province.trim() || null,
        city: form.city.trim(),
        address_line: form.address_line.trim(),
        business_hours: form.business_hours.trim() || null,
        maps_url: form.maps_url.trim() || null,
        email: form.email.trim() || null,
        opened_at: form.opened_at || null,
        notes: form.notes.trim() || null,
        is_main: !!form.is_main,
        is_active: !!form.is_active,
        phones: validPhones,
        managers: validManagers,
      };

      if (!branch) {
        payload.create_default_warehouse = !!form.create_default_warehouse;
        payload.create_default_cash_register = !!form.create_default_cash_register;
      }

      const res = branch
        ? await branchService.update(branch.id, payload)
        : await branchService.create(payload);

      onSaved(res.data, !branch);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const employeeOptions = [
    { value: '', label: 'Ingreso manual (sin vincular a empleado)' },
    ...employees.map((e) => ({
      value: String(e.id),
      label: `${e.full_name}${e.job_position ? ` · ${e.job_position}` : ''}`,
    })),
  ];

  const typeOptions =
    branchTypes.length > 0
      ? branchTypes
      : [
          { value: 'retail', label: 'Tienda / Punto de Venta' },
          { value: 'hybrid', label: 'Tienda + Almacén (Híbrida)' },
          { value: 'warehouse', label: 'Almacén Central' },
          { value: 'online_hub', label: 'Centro E-Commerce / Envíos' },
        ];

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      eyebrow={branch ? branch.code : 'Nueva sucursal'}
      title={branch ? `Editar — ${branch.name}` : 'Registrar Nueva Sucursal'}
      size="xl"
      footer={
        <>
          <button type="button" className="admin-btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button
            type="submit"
            form="branch-form"
            className="admin-btn admin-btn-primary"
            disabled={saving}
          >
            {saving ? 'Guardando...' : branch ? 'Guardar Cambios' : 'Crear Sucursal'}
          </button>
        </>
      }
    >
      <form id="branch-form" className="admin-form" onSubmit={handleSubmit}>
        {error && <div className="admin-alert">{error}</div>}

        {/* 1. Datos generales y ubicación */}
        <section className="br-form-section">
          <div className="br-form-section-head">
            <h3 className="br-form-section-title">Información General y Ubicación</h3>
          </div>

          <div className="admin-form-grid">
            <div className="admin-field">
              <label>Nombre de la Sucursal *</label>
              <input
                className="admin-input"
                value={form.name}
                onChange={(e) => setField('name', e.target.value)}
                placeholder="Ej. Sucursal Equipetrol"
                required
              />
            </div>
            <div className="admin-field">
              <label>Código (opcional, automático si se deja vacío)</label>
              <input
                className="admin-input"
                value={form.code}
                onChange={(e) => setField('code', e.target.value)}
                placeholder="Ej. SUC-02"
              />
            </div>
            <div className="admin-field">
              <label>Tipo de Sucursal *</label>
              <CustomSelect
                value={form.branch_type}
                onChange={(val) => setField('branch_type', val)}
                options={typeOptions}
              />
            </div>
            <div className="admin-field">
              <label>Fecha de Apertura</label>
              <input
                type="date"
                className="admin-input"
                value={form.opened_at}
                onChange={(e) => setField('opened_at', e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label>Ciudad *</label>
              <input
                className="admin-input"
                value={form.city}
                onChange={(e) => setField('city', e.target.value)}
                placeholder="Ej. Santa Cruz de la Sierra"
                required
              />
            </div>
            <div className="admin-field">
              <label>Departamento / Estado</label>
              <input
                className="admin-input"
                value={form.state_province}
                onChange={(e) => setField('state_province', e.target.value)}
                placeholder="Ej. Santa Cruz"
              />
            </div>
            <div className="admin-field admin-field-full">
              <label>Dirección Exacta *</label>
              <input
                className="admin-input"
                value={form.address_line}
                onChange={(e) => setField('address_line', e.target.value)}
                placeholder="Av. San Martín #450, entre calle 2 y 3"
                required
              />
            </div>
            <div className="admin-field">
              <label>Horario de Atención</label>
              <input
                className="admin-input"
                value={form.business_hours}
                onChange={(e) => setField('business_hours', e.target.value)}
                placeholder="Ej. Lun - Sáb 09:30 - 20:30"
              />
            </div>
            <div className="admin-field">
              <label>Correo Electrónico de Sucursal</label>
              <input
                type="email"
                className="admin-input"
                value={form.email}
                onChange={(e) => setField('email', e.target.value)}
                placeholder="sucursal@safmoda.com"
              />
            </div>
            <div className="admin-field admin-field-full">
              <label>Enlace de Google Maps (opcional)</label>
              <input
                className="admin-input"
                value={form.maps_url}
                onChange={(e) => setField('maps_url', e.target.value)}
                placeholder="https://maps.google.com/..."
              />
            </div>
          </div>

          <div className="admin-actions-row">
            <label className="admin-checkbox-row">
              <input
                type="checkbox"
                checked={form.is_main}
                onChange={(e) => setField('is_main', e.target.checked)}
              />
              Marcar como Casa Matriz (Principal)
            </label>
            <label className="admin-checkbox-row">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => setField('is_active', e.target.checked)}
              />
              Sucursal Activa
            </label>
          </div>
        </section>

        {/* 2. Números de teléfono y WhatsApp */}
        <section className="br-form-section">
          <div className="br-form-section-head">
            <h3 className="br-form-section-title">Números de Teléfono y WhatsApp</h3>
            <button type="button" className="admin-btn admin-btn-sm" onClick={addPhone}>
              + Agregar Teléfono
            </button>
          </div>

          <div className="br-dynamic-list">
            {phones.map((ph) => (
              <div key={ph.id} className="br-dynamic-row">
                <input
                  className="admin-input"
                  value={ph.label}
                  onChange={(e) => updatePhone(ph.id, 'label', e.target.value)}
                  placeholder="Etiqueta (ej. Tienda, Caja)"
                />
                <input
                  className="admin-input"
                  value={ph.number}
                  onChange={(e) => updatePhone(ph.id, 'number', e.target.value)}
                  placeholder="+591 70000000"
                />
                <label className="admin-checkbox-row">
                  <input
                    type="checkbox"
                    checked={ph.is_whatsapp}
                    onChange={(e) => updatePhone(ph.id, 'is_whatsapp', e.target.checked)}
                  />
                  WhatsApp
                </label>
                <button
                  type="button"
                  className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                  disabled={phones.length === 1}
                  onClick={() => removePhone(ph.id)}
                >
                  Quitar
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* 3. Encargados de la Sucursal */}
        <section className="br-form-section">
          <div className="br-form-section-head">
            <h3 className="br-form-section-title">Encargados de la Sucursal</h3>
            <button type="button" className="admin-btn admin-btn-sm" onClick={addManager}>
              + Agregar Encargado
            </button>
          </div>

          {managers.length === 0 ? (
            <p className="admin-subtext">
              Sin encargados asignados todavía. Puedes añadir uno o varios responsables.
            </p>
          ) : (
            <div className="br-dynamic-list">
              {managers.map((mg, idx) => (
                <div key={mg.id} className="br-manager-card-form">
                  <div className="br-manager-card-top">
                    <label className="admin-checkbox-row">
                      <input
                        type="radio"
                        name="primary_manager"
                        checked={mg.is_primary}
                        onChange={() => updateManager(mg.id, 'is_primary', true)}
                      />
                      <strong>
                        {mg.is_primary ? 'Encargado Principal' : `Encargado #${idx + 1}`}
                      </strong>
                    </label>
                    <button
                      type="button"
                      className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                      onClick={() => removeManager(mg.id)}
                    >
                      Eliminar
                    </button>
                  </div>

                  <div className="br-manager-grid">
                    <div className="admin-field">
                      <label>Empleado registrado (opcional)</label>
                      <CustomSelect
                        value={mg.employee_id}
                        onChange={(val) => updateManager(mg.id, 'employee_id', val)}
                        options={employeeOptions}
                      />
                    </div>
                    <div className="admin-field">
                      <label>Rol / Cargo en la Sucursal</label>
                      <input
                        className="admin-input"
                        value={mg.role_label}
                        onChange={(e) => updateManager(mg.id, 'role_label', e.target.value)}
                        placeholder="Ej. Encargado Principal, Turno Tarde"
                      />
                    </div>
                    {!mg.employee_id && (
                      <div className="admin-field">
                        <label>Nombre completo del Encargado</label>
                        <input
                          className="admin-input"
                          value={mg.manager_name}
                          onChange={(e) => updateManager(mg.id, 'manager_name', e.target.value)}
                          placeholder="Ej. María Fernanda López"
                        />
                      </div>
                    )}
                    <div className="admin-field">
                      <label>Teléfono del Encargado</label>
                      <input
                        className="admin-input"
                        value={mg.phone}
                        onChange={(e) => updateManager(mg.id, 'phone', e.target.value)}
                        placeholder="+591 71234567"
                      />
                    </div>
                    <div className="admin-field">
                      <label>Correo del Encargado</label>
                      <input
                        type="email"
                        className="admin-input"
                        value={mg.email}
                        onChange={(e) => updateManager(mg.id, 'email', e.target.value)}
                        placeholder="encargado@safmoda.com"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 4. Notas y configuración inicial */}
        <section className="br-form-section">
          <div className="admin-field">
            <label>Notas / Referencias Internas</label>
            <textarea
              className="admin-textarea"
              rows="2"
              value={form.notes}
              onChange={(e) => setField('notes', e.target.value)}
              placeholder="Indicaciones de acceso, referencias de ubicación, detalles de contrato..."
            />
          </div>

          {!branch && (
            <div className="admin-actions-row">
              <label className="admin-checkbox-row">
                <input
                  type="checkbox"
                  checked={form.create_default_warehouse}
                  onChange={(e) => setField('create_default_warehouse', e.target.checked)}
                />
                Crear almacén predeterminado (ALM-01)
              </label>
              <label className="admin-checkbox-row">
                <input
                  type="checkbox"
                  checked={form.create_default_cash_register}
                  onChange={(e) => setField('create_default_cash_register', e.target.checked)}
                />
                Crear caja registradora POS (CAJA-01)
              </label>
            </div>
          )}
        </section>
      </form>
    </BaseModal>
  );
}
