import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { branchService } from '../../../services/admin/branchService';
import { BRANCH_TYPE_LABELS } from './branchHelpers';

const EMPTY_FORM = {
  code: '',
  name: '',
  branch_type: 'retail',
  country: 'Bolivia',
  state_province: '',
  city: '',
  address_line: '',
  phone: '',
  email: '',
  opened_at: '',
  is_main: false,
  is_active: true,
  create_default_warehouse: true,
  create_default_register: false,
};

export default function BranchFormModal({ isOpen, onClose, branch, branchTypes = [], onSaved }) {
  const isEdit = Boolean(branch?.id);
  const [form, setForm] = useState(EMPTY_FORM);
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
        phone: branch.phone || '',
        email: branch.email || '',
        opened_at: branch.opened_at ? String(branch.opened_at).slice(0, 10) : '',
        is_main: Boolean(branch.is_main),
        is_active: Boolean(branch.is_active),
        create_default_warehouse: false,
        create_default_register: false,
      });
    } else {
      setForm(EMPTY_FORM);
    }
  }, [isOpen, branch]);

  const typeOptions = (branchTypes.length > 0
    ? branchTypes
    : Object.entries(BRANCH_TYPE_LABELS).map(([value, label]) => ({ value, label })));

  const handleChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!form.name.trim()) {
      setError('El nombre de la sucursal es obligatorio.');
      return;
    }
    if (!form.city.trim()) {
      setError('La ciudad es obligatoria.');
      return;
    }
    if (!form.address_line.trim()) {
      setError('La dirección física es obligatoria.');
      return;
    }

    const payload = {
      code: form.code.trim() ? form.code.trim().toUpperCase() : null,
      name: form.name.trim(),
      branch_type: form.branch_type,
      country: form.country.trim() || 'Bolivia',
      state_province: form.state_province.trim() || null,
      city: form.city.trim(),
      address_line: form.address_line.trim(),
      phone: form.phone.trim() || null,
      email: form.email.trim() || null,
      opened_at: form.opened_at || null,
      is_main: Boolean(form.is_main),
      is_active: Boolean(form.is_active),
    };

    if (!isEdit) {
      payload.create_default_warehouse = Boolean(form.create_default_warehouse);
      payload.create_default_register = Boolean(form.create_default_register);
    }

    setSaving(true);
    try {
      const res = isEdit
        ? await branchService.update(branch.id, payload)
        : await branchService.create(payload);
      onSaved?.(res?.message || (isEdit ? 'Sucursal actualizada.' : 'Sucursal creada.'));
      onClose();
    } catch (err) {
      setError(err?.message || 'No se pudo guardar la sucursal.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      eyebrow={isEdit ? `Editar ${branch.code}` : 'Nueva Sucursal'}
      title={isEdit ? `Editar — ${branch.name}` : 'Registrar sucursal'}
      wide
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
            {saving ? 'Guardando...' : isEdit ? 'Guardar cambios' : 'Crear sucursal'}
          </button>
        </>
      }
    >
      <form id="branch-form" onSubmit={handleSubmit} className="admin-form-stack">
        {error && <div className="admin-alert admin-alert-error">{error}</div>}

        <div className="br-section-box">
          <h4 className="br-section-title">Identificación</h4>
          <div className="br-form-grid">
            <label className="admin-field">
              <span>Código (opcional)</span>
              <input
                type="text"
                className="admin-input"
                placeholder="Auto: SUC-XX"
                maxLength={30}
                value={form.code}
                onChange={(e) => handleChange('code', e.target.value)}
              />
            </label>

            <div className="admin-field">
              <span>Tipo de sucursal *</span>
              <CustomSelect
                value={form.branch_type}
                onChange={(val) => handleChange('branch_type', val)}
                options={typeOptions}
                placeholder="Seleccionar tipo..."
              />
            </div>

            <label className="admin-field br-form-full">
              <span>Nombre comercial *</span>
              <input
                type="text"
                className="admin-input"
                placeholder="Ej: SafModa Equipetrol"
                maxLength={150}
                required
                value={form.name}
                onChange={(e) => handleChange('name', e.target.value)}
              />
            </label>
          </div>
        </div>

        <div className="br-section-box">
          <h4 className="br-section-title">Ubicación y contacto</h4>
          <div className="br-form-grid">
            <label className="admin-field">
              <span>País</span>
              <input
                type="text"
                className="admin-input"
                placeholder="Bolivia"
                maxLength={100}
                value={form.country}
                onChange={(e) => handleChange('country', e.target.value)}
              />
            </label>

            <label className="admin-field">
              <span>Departamento / Estado</span>
              <input
                type="text"
                className="admin-input"
                placeholder="Ej: Santa Cruz"
                maxLength={100}
                value={form.state_province}
                onChange={(e) => handleChange('state_province', e.target.value)}
              />
            </label>

            <label className="admin-field">
              <span>Ciudad *</span>
              <input
                type="text"
                className="admin-input"
                placeholder="Ej: Santa Cruz de la Sierra"
                maxLength={100}
                required
                value={form.city}
                onChange={(e) => handleChange('city', e.target.value)}
              />
            </label>

            <label className="admin-field">
              <span>Fecha de apertura</span>
              <input
                type="date"
                className="admin-input"
                value={form.opened_at}
                onChange={(e) => handleChange('opened_at', e.target.value)}
              />
            </label>

            <label className="admin-field br-form-full">
              <span>Dirección física *</span>
              <input
                type="text"
                className="admin-input"
                placeholder="Av. / Calle, número, zona o local"
                maxLength={255}
                required
                value={form.address_line}
                onChange={(e) => handleChange('address_line', e.target.value)}
              />
            </label>

            <label className="admin-field">
              <span>Teléfono / WhatsApp</span>
              <input
                type="text"
                className="admin-input"
                placeholder="Ej: +591 70000000"
                maxLength={30}
                value={form.phone}
                onChange={(e) => handleChange('phone', e.target.value)}
              />
            </label>

            <label className="admin-field">
              <span>Correo electrónico</span>
              <input
                type="email"
                className="admin-input"
                placeholder="sucursal@safmoda.com"
                maxLength={150}
                value={form.email}
                onChange={(e) => handleChange('email', e.target.value)}
              />
            </label>
          </div>
        </div>

        <div className="br-section-box">
          <h4 className="br-section-title">Configuración operativa</h4>
          <div className="br-check-row">
            <label className="br-check">
              <input
                type="checkbox"
                checked={form.is_main}
                onChange={(e) => handleChange('is_main', e.target.checked)}
              />
              <span>Marcar como sucursal principal</span>
            </label>

            <label className="br-check">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => handleChange('is_active', e.target.checked)}
              />
              <span>Sucursal activa</span>
            </label>
          </div>

          {!isEdit && (
            <div className="br-check-row">
              <label className="br-check">
                <input
                  type="checkbox"
                  checked={form.create_default_warehouse}
                  onChange={(e) => handleChange('create_default_warehouse', e.target.checked)}
                />
                <span>Crear almacén por defecto (ALM-01)</span>
              </label>

              <label className="br-check">
                <input
                  type="checkbox"
                  checked={form.create_default_register}
                  onChange={(e) => handleChange('create_default_register', e.target.checked)}
                />
                <span>Crear caja registradora principal</span>
              </label>
            </div>
          )}
        </div>
      </form>
    </BaseModal>
  );
}
