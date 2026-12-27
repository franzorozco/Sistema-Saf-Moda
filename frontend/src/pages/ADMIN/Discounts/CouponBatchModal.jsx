import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { discountService } from '../../../services/admin/discountService';

export default function CouponBatchModal({
  isOpen,
  onClose,
  discounts = [],
  defaultDiscountId = '',
  onGenerated,
}) {
  const [discountId, setDiscountId] = useState('');
  const [prefix, setPrefix] = useState('SAF');
  const [quantity, setQuantity] = useState('10');
  const [usageLimit, setUsageLimit] = useState('1');
  const [usageLimitPerCustomer, setUsageLimitPerCustomer] = useState('1');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [createdCodes, setCreatedCodes] = useState([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setCreatedCodes([]);
    setCopied(false);
    setDiscountId(defaultDiscountId ? String(defaultDiscountId) : discounts[0]?.id ? String(discounts[0].id) : '');
    setPrefix('SAF');
    setQuantity('10');
    setUsageLimit('1');
    setUsageLimitPerCustomer('1');
    setStartsAt('');
    setEndsAt('');
  }, [isOpen, defaultDiscountId, discounts]);

  const handleGenerate = async (e) => {
    e.preventDefault();
    if (!discountId) {
      setError('Selecciona una campaña de descuento.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await discountService.createCouponBatch({
        discount_id: Number(discountId),
        prefix: prefix.trim().toUpperCase() || 'SAF',
        quantity: Number(quantity || 10),
        usage_limit: usageLimit !== '' ? Number(usageLimit) : 1,
        usage_limit_per_customer: Number(usageLimitPerCustomer || 1),
        starts_at: startsAt || null,
        ends_at: endsAt || null,
      });
      const items = res.data?.items || [];
      setCreatedCodes(items);
      onGenerated?.(items);
    } catch (err) {
      setError(err.message || 'No se pudo generar el lote de cupones.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyAll = async () => {
    const text = createdCodes.map((c) => c.code).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('No se pudo copiar al portapapeles.');
    }
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      eyebrow="Generación Masiva"
      title="Generar lote de cupones únicos"
      wide
      footer={
        createdCodes.length > 0 ? (
          <>
            <button type="button" className="admin-btn" onClick={handleCopyAll}>
              {copied ? '¡Copiados!' : 'Copiar Todos'}
            </button>
            <button type="button" className="admin-btn admin-btn-primary" onClick={onClose}>
              Finalizar
            </button>
          </>
        ) : (
          <>
            <button type="button" className="admin-btn" onClick={onClose} disabled={saving}>
              Cancelar
            </button>
            <button
              type="submit"
              form="coupon-batch-form"
              className="admin-btn admin-btn-primary"
              disabled={saving}
            >
              {saving ? 'Generando...' : `Generar ${quantity || 0} Cupones`}
            </button>
          </>
        )
      }
    >
      {createdCodes.length > 0 ? (
        <div className="admin-form">
          <div className="disc-alert-success">
            Se generaron <strong>{createdCodes.length}</strong> cupones únicos listos para distribuir.
          </div>
          <div className="disc-batch-codes-box">
            {createdCodes.map((c) => (
              <span key={c.id} className="disc-coupon-code">
                {c.code}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <form id="coupon-batch-form" className="admin-form" onSubmit={handleGenerate}>
          {error && <div className="admin-alert">{error}</div>}

          <div className="admin-field">
            <label>Campaña de descuento *</label>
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
              <label>Prefijo (ej. VIP26, MAMA)</label>
              <input
                className="admin-input"
                value={prefix}
                onChange={(e) => setPrefix(e.target.value.toUpperCase())}
                maxLength={15}
                placeholder="SAF"
              />
            </div>
            <div className="admin-field">
              <label>Cantidad de cupones (1 - 100) *</label>
              <input
                type="number"
                min="1"
                max="100"
                className="admin-input"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="admin-form-grid">
            <div className="admin-field">
              <label>Usos máximos por cupón</label>
              <input
                type="number"
                min="1"
                className="admin-input"
                value={usageLimit}
                onChange={(e) => setUsageLimit(e.target.value)}
                placeholder="1"
              />
            </div>
            <div className="admin-field">
              <label>Usos por cliente</label>
              <input
                type="number"
                min="1"
                className="admin-input"
                value={usageLimitPerCustomer}
                onChange={(e) => setUsageLimitPerCustomer(e.target.value)}
                placeholder="1"
              />
            </div>
          </div>

          <div className="admin-form-grid">
            <div className="admin-field">
              <label>Inicio vigencia (opcional)</label>
              <input
                type="datetime-local"
                className="admin-input"
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label>Fin vigencia (opcional)</label>
              <input
                type="datetime-local"
                className="admin-input"
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
              />
            </div>
          </div>
        </form>
      )}
    </BaseModal>
  );
}
