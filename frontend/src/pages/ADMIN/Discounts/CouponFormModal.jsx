import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { discountService } from '../../../services/admin/discountService';
import { toDatetimeLocalValue } from './discountHelpers';

export default function CouponFormModal({
  isOpen,
  onClose,
  coupon = null,
  discounts = [],
  customers = [],
  defaultDiscountId = '',
  onSaved,
}) {
  const isEdit = Boolean(coupon?.id);

  const [discountId, setDiscountId] = useState('');
  const [code, setCode] = useState('');
  const [usageLimit, setUsageLimit] = useState('');
  const [usageLimitPerCustomer, setUsageLimitPerCustomer] = useState('1');
  const [customerId, setCustomerId] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    if (coupon) {
      setDiscountId(String(coupon.discount_id || ''));
      setCode(coupon.code || '');
      setUsageLimit(coupon.usage_limit != null ? String(coupon.usage_limit) : '');
      setUsageLimitPerCustomer(String(coupon.usage_limit_per_customer || 1));
      setCustomerId(coupon.customer_id ? String(coupon.customer_id) : '');
      setStartsAt(toDatetimeLocalValue(coupon.starts_at));
      setEndsAt(toDatetimeLocalValue(coupon.ends_at));
      setIsActive(Boolean(coupon.is_active));
    } else {
      setDiscountId(defaultDiscountId ? String(defaultDiscountId) : discounts[0]?.id ? String(discounts[0].id) : '');
      setCode('');
      setUsageLimit('');
      setUsageLimitPerCustomer('1');
      setCustomerId('');
      setStartsAt('');
      setEndsAt('');
      setIsActive(true);
    }
  }, [isOpen, coupon, defaultDiscountId, discounts]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!discountId) {
      setError('Selecciona la campaña de descuento asociada.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {
        discount_id: Number(discountId),
        code: code.trim() ? code.trim().toUpperCase() : null,
        usage_limit: usageLimit !== '' ? Number(usageLimit) : null,
        usage_limit_per_customer: Number(usageLimitPerCustomer || 1),
        customer_id: customerId ? Number(customerId) : null,
        starts_at: startsAt || null,
        ends_at: endsAt || null,
        is_active: isActive,
      };

      const res = isEdit
        ? await discountService.updateCoupon(coupon.id, payload)
        : await discountService.createCoupon(payload);

      onSaved?.(res.data, isEdit);
      onClose();
    } catch (err) {
      setError(err.message || 'No se pudo guardar el cupón.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      eyebrow="Cupones Promocionales"
      title={isEdit ? `Editar cupón ${coupon.code}` : 'Nuevo cupón promocional'}
      wide
      footer={
        <>
          <button type="button" className="admin-btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button type="submit" form="coupon-form" className="admin-btn admin-btn-primary" disabled={saving}>
            {saving ? 'Guardando...' : isEdit ? 'Guardar Cambios' : 'Crear Cupón'}
          </button>
        </>
      }
    >
      <form id="coupon-form" className="admin-form" onSubmit={handleSubmit}>
        {error && <div className="admin-alert">{error}</div>}

        <div className="admin-field">
          <label>Campaña de descuento asociada *</label>
          <CustomSelect
            value={discountId}
            onChange={setDiscountId}
            placeholder="Seleccionar campaña..."
            options={discounts.map((d) => ({
              value: String(d.id),
              label: `${d.code || 'SIN-COD'} — ${d.name}`,
            }))}
          />
        </div>

        <div className="admin-form-grid">
          <div className="admin-field">
            <label>Código del cupón</label>
            <input
              className="admin-input"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Ej. VERANO20 (vacío = autogenerado)"
              maxLength={40}
            />
          </div>
          <div className="admin-field">
            <label>Cliente exclusivo (opcional)</label>
            <CustomSelect
              value={customerId}
              onChange={setCustomerId}
              placeholder="Cualquier cliente"
              options={[
                { value: '', label: 'Cualquier cliente (público)' },
                ...customers.map((c) => ({
                  value: String(c.id),
                  label: `${c.full_name} (${c.customer_code})`,
                })),
              ]}
            />
          </div>
        </div>

        <div className="admin-form-grid">
          <div className="admin-field">
            <label>Límite global de usos</label>
            <input
              type="number"
              min="1"
              className="admin-input"
              value={usageLimit}
              onChange={(e) => setUsageLimit(e.target.value)}
              placeholder="Ilimitado"
            />
          </div>
          <div className="admin-field">
            <label>Límite por cliente *</label>
            <input
              type="number"
              min="1"
              className="admin-input"
              value={usageLimitPerCustomer}
              onChange={(e) => setUsageLimitPerCustomer(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="admin-form-grid">
          <div className="admin-field">
            <label>Vigencia desde (opcional)</label>
            <input
              type="datetime-local"
              className="admin-input"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label>Vigencia hasta (opcional)</label>
            <input
              type="datetime-local"
              className="admin-input"
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
            />
          </div>
        </div>

        <div className="disc-switch-card">
          <div>
            <strong>Cupón activo</strong>
            <span>Permite que pueda canjearse en caja POS y simulaciones.</span>
          </div>
          <label className="admin-switch">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            <span className="admin-switch-slider" />
          </label>
        </div>
      </form>
    </BaseModal>
  );
}
