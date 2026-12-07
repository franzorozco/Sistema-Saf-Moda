import { useEffect, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { discountService } from '../../../services/admin/discountService';

export default function CouponBatchModal({ isOpen, discounts = [], onClose, onCreated }) {
  const [discountId, setDiscountId] = useState('');
  const [prefix, setPrefix] = useState('VIP');
  const [quantity, setQuantity] = useState('10');
  const [usageLimit, setUsageLimit] = useState('1');
  const [usageLimitPerCustomer, setUsageLimitPerCustomer] = useState('1');
  const [endsAt, setEndsAt] = useState('');
  const [generatedCodes, setGeneratedCodes] = useState([]);
  const [copiedAll, setCopiedAll] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setPrefix('VIP');
    setQuantity('10');
    setUsageLimit('1');
    setUsageLimitPerCustomer('1');
    setEndsAt('');
    setGeneratedCodes([]);
    setCopiedAll(false);

    const preferred = discounts.find((d) => d.requires_coupon && !d.deleted_at) || discounts[0];
    setDiscountId(preferred ? String(preferred.id) : '');
  }, [isOpen, discounts]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!discountId || saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await discountService.createCouponsBatch({
        discount_id: Number(discountId),
        prefix: prefix.trim() || 'SAF',
        quantity: Number(quantity || 10),
        usage_limit: usageLimit !== '' ? Number(usageLimit) : 1,
        usage_limit_per_customer: Number(usageLimitPerCustomer || 1),
        ends_at: endsAt || null,
      });
      setGeneratedCodes(res.data || []);
      if (onCreated) onCreated();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleCopyAll = async () => {
    const text = generatedCodes.map((c) => c.code).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      eyebrow="Generación masiva"
      title="Generar Lote de Cupones Únicos"
      size="md"
      footer={
        <>
          <button type="button" className="admin-btn" onClick={onClose}>
            {generatedCodes.length > 0 ? 'Cerrar' : 'Cancelar'}
          </button>
          {generatedCodes.length === 0 && (
            <button
              type="submit"
              form="coupon-batch-form"
              className="admin-btn admin-btn-primary"
              disabled={saving || !discountId}
            >
              {saving ? 'Generando...' : `Generar ${quantity || 0} Cupones`}
            </button>
          )}
        </>
      }
    >
      <div className="admin-form">
        {error && <div className="admin-alert">{error}</div>}

        {generatedCodes.length > 0 ? (
          <div className="ds-batch-result">
            <div className="ds-section-head">
              <strong>Se crearon {generatedCodes.length} cupones únicos</strong>
              <button type="button" className="admin-btn admin-btn-sm admin-btn-primary" onClick={handleCopyAll}>
                {copiedAll ? '¡Copiados!' : 'Copiar Todos'}
              </button>
            </div>
            <div className="ds-batch-codes">
              {generatedCodes.map((c) => (
                <span key={c.id} className="ds-code-copy">
                  {c.code}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <form id="coupon-batch-form" className="admin-form" onSubmit={handleSubmit}>
            <div className="admin-form-grid">
              <div className="admin-field admin-field-full">
                <label>Campaña de Descuento *</label>
                <CustomSelect
                  value={discountId}
                  onChange={setDiscountId}
                  options={discounts
                    .filter((d) => !d.deleted_at)
                    .map((d) => ({
                      value: String(d.id),
                      label: `${d.name} (${d.code})`,
                    }))}
                />
              </div>
              <div className="admin-field">
                <label>Prefijo *</label>
                <input
                  className="admin-input"
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value.toUpperCase())}
                  placeholder="VIP"
                  required
                />
              </div>
              <div className="admin-field">
                <label>Cantidad (1 - 100) *</label>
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
              <div className="admin-field">
                <label>Usos Máx. por Cada Cupón</label>
                <input
                  type="number"
                  min="1"
                  className="admin-input"
                  value={usageLimit}
                  onChange={(e) => setUsageLimit(e.target.value)}
                />
              </div>
              <div className="admin-field">
                <label>Usos por Cliente</label>
                <input
                  type="number"
                  min="1"
                  className="admin-input"
                  value={usageLimitPerCustomer}
                  onChange={(e) => setUsageLimitPerCustomer(e.target.value)}
                />
              </div>
              <div className="admin-field admin-field-full">
                <label>Fecha de Vencimiento (opcional)</label>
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
      </div>
    </BaseModal>
  );
}
