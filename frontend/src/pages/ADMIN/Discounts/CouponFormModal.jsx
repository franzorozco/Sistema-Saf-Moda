import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { discountService } from '../../../services/admin/discountService';

export default function CouponFormModal({ isOpen, discounts = [], customers = [], onClose, onCreated }) {
  const [discountId, setDiscountId] = useState('');
  const [code, setCode] = useState('');
  const [usageLimit, setUsageLimit] = useState('');
  const [usageLimitPerCustomer, setUsageLimitPerCustomer] = useState('1');
  const [customerId, setCustomerId] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setCode('');
    setUsageLimit('');
    setUsageLimitPerCustomer('1');
    setCustomerId('');
    setStartsAt('');
    setEndsAt('');

    const preferred = discounts.find((d) => d.requires_coupon && !d.deleted_at) || discounts[0];
    setDiscountId(preferred ? String(preferred.id) : '');
  }, [isOpen, discounts]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!discountId || saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await discountService.createCoupon({
        discount_id: Number(discountId),
        code: code.trim() || null,
        usage_limit: usageLimit !== '' ? Number(usageLimit) : null,
        usage_limit_per_customer: Number(usageLimitPerCustomer || 1),
        customer_id: customerId ? Number(customerId) : null,
        starts_at: startsAt || null,
        ends_at: endsAt || null,
        is_active: true,
      });
      onCreated(res.data);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      eyebrow="Nuevo cupón"
      title="Crear Cupón Promocional"
      size="md"
      footer={
        <>
          <button type="button" className="admin-btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button
            type="submit"
            form="coupon-form"
            className="admin-btn admin-btn-primary"
            disabled={saving || !discountId}
          >
            {saving ? 'Creando...' : 'Crear Cupón'}
          </button>
        </>
      }
    >
      <form id="coupon-form" className="admin-form" onSubmit={handleSubmit}>
        {error && <div className="admin-alert">{error}</div>}

        <div className="admin-form-grid">
          <div className="admin-field admin-field-full">
            <label>Campaña de Descuento Asociada *</label>
            <CustomSelect
              value={discountId}
              onChange={setDiscountId}
              placeholder="Selecciona una campaña..."
              options={discounts
                .filter((d) => !d.deleted_at)
                .map((d) => ({
                  value: String(d.id),
                  label: `${d.name} (${d.code})`,
                }))}
            />
          </div>
          <div className="admin-field">
            <label>Código del Cupón (vacío = aleatorio)</label>
            <input
              className="admin-input"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Ej. BIENVENIDA10"
            />
          </div>
          <div className="admin-field">
            <label>Límite Total de Canjes</label>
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
            <label>Usos Máx. por Cliente *</label>
            <input
              type="number"
              min="1"
              className="admin-input"
              value={usageLimitPerCustomer}
              onChange={(e) => setUsageLimitPerCustomer(e.target.value)}
              required
            />
          </div>
          <div className="admin-field">
            <label>Exclusivo para un Cliente (opcional)</label>
            <CustomSelect
              value={customerId}
              onChange={setCustomerId}
              options={[
                { value: '', label: 'Cualquier cliente' },
                ...customers.map((c) => ({
                  value: String(c.id),
                  label: `${c.full_name} (${c.customer_tier})`,
                })),
              ]}
            />
          </div>
          <div className="admin-field">
            <label>Válido Desde (opcional)</label>
            <input
              type="datetime-local"
              className="admin-input"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
            />
          </div>
          <div className="admin-field">
            <label>Válido Hasta (opcional)</label>
            <input
              type="datetime-local"
              className="admin-input"
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
            />
          </div>
        </div>
      </form>
    </BaseModal>
  );
}
