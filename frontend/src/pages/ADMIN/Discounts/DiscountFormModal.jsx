import { useEffect, useMemo, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { discountService } from '../../../services/admin/discountService';

function nowLocalInput(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const INITIAL_FORM = {
  code: '',
  name: '',
  description: '',
  discount_type: 'percentage',
  discount_value: '15',
  max_discount_amount: '',
  buy_quantity: '2',
  get_quantity: '1',
  applies_to: 'entire_order',
  min_purchase_amount: '0',
  max_purchase_amount: '',
  min_items_quantity: '0',
  max_uses: '',
  max_uses_per_customer: '',
  requires_coupon: false,
  is_stackable: false,
  priority: '100',
  starts_at: '',
  ends_at: '',
  is_active: true,
  initial_coupon_code: '',
};

export default function DiscountFormModal({ isOpen, discount, meta, onClose, onSaved }) {
  const [form, setForm] = useState(INITIAL_FORM);
  const [branchIds, setBranchIds] = useState([]);
  const [targetIds, setTargetIds] = useState([]);
  const [customerTiers, setCustomerTiers] = useState([]);
  const [customerIds, setCustomerIds] = useState([]);
  const [targetSearch, setTargetSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setTargetSearch('');

    if (discount) {
      setForm({
        code: discount.code || '',
        name: discount.name || '',
        description: discount.description || '',
        discount_type: discount.discount_type || 'percentage',
        discount_value: String(discount.discount_value ?? ''),
        max_discount_amount:
          discount.max_discount_amount !== null && discount.max_discount_amount !== undefined
            ? String(discount.max_discount_amount)
            : '',
        buy_quantity: String(discount.buy_quantity ?? 2),
        get_quantity: String(discount.get_quantity ?? 1),
        applies_to: discount.applies_to || 'entire_order',
        min_purchase_amount: String(discount.min_purchase_amount ?? 0),
        max_purchase_amount:
          discount.max_purchase_amount !== null && discount.max_purchase_amount !== undefined
            ? String(discount.max_purchase_amount)
            : '',
        min_items_quantity: String(discount.min_items_quantity ?? 0),
        max_uses: discount.max_uses !== null && discount.max_uses !== undefined ? String(discount.max_uses) : '',
        max_uses_per_customer:
          discount.max_uses_per_customer !== null && discount.max_uses_per_customer !== undefined
            ? String(discount.max_uses_per_customer)
            : '',
        requires_coupon: !!discount.requires_coupon,
        is_stackable: !!discount.is_stackable,
        priority: String(discount.priority ?? 100),
        starts_at: discount.starts_at || nowLocalInput(0),
        ends_at: discount.ends_at || '',
        is_active: !!discount.is_active,
        initial_coupon_code: '',
      });
      setBranchIds((discount.branch_ids || []).map(Number));
      setTargetIds((discount.target_ids || []).map(Number));
      setCustomerTiers(discount.customer_tiers || []);
      setCustomerIds((discount.customer_ids || []).map(Number));
    } else {
      setForm({ ...INITIAL_FORM, starts_at: nowLocalInput(0) });
      setBranchIds([]);
      setTargetIds([]);
      setCustomerTiers([]);
      setCustomerIds([]);
    }
  }, [isOpen, discount]);

  const setField = (key, val) => setForm((prev) => ({ ...prev, [key]: val }));

  const toggleInArray = (setter, value) => {
    setter((prev) => (prev.includes(value) ? prev.filter((x) => x !== value) : [...prev, value]));
  };

  // Lista de elementos disponibles según applies_to
  const availableTargets = useMemo(() => {
    const term = targetSearch.trim().toLowerCase();
    let list = [];
    if (form.applies_to === 'departments') {
      list = (meta.departments || []).map((d) => ({ id: d.id, label: d.name }));
    } else if (form.applies_to === 'categories') {
      list = (meta.categories || []).map((c) => ({ id: c.id, label: c.name }));
    } else if (form.applies_to === 'products') {
      list = (meta.products || []).map((p) => ({
        id: p.id,
        label: `${p.sku_prefix} · ${p.name}`,
      }));
    } else if (form.applies_to === 'variants') {
      list = (meta.variants || []).map((v) => ({
        id: v.id,
        label: `${v.sku} · ${v.product_name} (${v.variant_label})`,
      }));
    }
    if (!term) return list;
    return list.filter((it) => it.label.toLowerCase().includes(term));
  }, [form.applies_to, meta, targetSearch]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');

    try {
      const payload = {
        code: form.code.trim() || null,
        name: form.name.trim(),
        description: form.description.trim() || null,
        discount_type: form.discount_type,
        discount_value:
          form.discount_type === 'buy_x_get_y' ? 0 : Number(form.discount_value || 0),
        max_discount_amount:
          form.max_discount_amount !== '' ? Number(form.max_discount_amount) : null,
        buy_quantity: form.discount_type === 'buy_x_get_y' ? Number(form.buy_quantity || 2) : null,
        get_quantity: form.discount_type === 'buy_x_get_y' ? Number(form.get_quantity || 1) : null,
        applies_to: form.applies_to,
        min_purchase_amount: Number(form.min_purchase_amount || 0),
        max_purchase_amount:
          form.max_purchase_amount !== '' ? Number(form.max_purchase_amount) : null,
        min_items_quantity: Number(form.min_items_quantity || 0),
        max_uses: form.max_uses !== '' ? Number(form.max_uses) : null,
        max_uses_per_customer:
          form.max_uses_per_customer !== '' ? Number(form.max_uses_per_customer) : null,
        requires_coupon: !!form.requires_coupon,
        is_stackable: !!form.is_stackable,
        priority: Number(form.priority || 100),
        starts_at: form.starts_at,
        ends_at: form.ends_at || null,
        is_active: !!form.is_active,
        branch_ids: branchIds,
        target_ids: form.applies_to === 'entire_order' ? [] : targetIds,
        customer_tiers: customerTiers,
        customer_ids: customerIds,
      };

      if (!discount && form.requires_coupon && form.initial_coupon_code.trim()) {
        payload.initial_coupon_code = form.initial_coupon_code.trim();
      }

      const res = discount
        ? await discountService.update(discount.id, payload)
        : await discountService.create(payload);

      onSaved(res.data);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const discountTypeOptions =
    meta.discount_types?.length > 0
      ? meta.discount_types
      : [
          { value: 'percentage', label: 'Porcentaje (%)' },
          { value: 'fixed_amount', label: 'Monto Fijo (Bs.)' },
          { value: 'buy_x_get_y', label: 'Lleva X, Gratis Y (2x1 / 3x2)' },
          { value: 'fixed_price', label: 'Precio Promocional Fijo' },
        ];

  const appliesToOptions =
    meta.applies_to_options?.length > 0
      ? meta.applies_to_options
      : [
          { value: 'entire_order', label: 'Todo el Pedido / Carrito' },
          { value: 'departments', label: 'Departamentos Específicos' },
          { value: 'categories', label: 'Categorías Específicas' },
          { value: 'products', label: 'Productos Específicos' },
          { value: 'variants', label: 'Variantes Exactas (SKU)' },
        ];

  const tierOptions =
    meta.customer_tiers?.length > 0
      ? meta.customer_tiers
      : [
          { value: 'regular', label: 'Regular' },
          { value: 'silver', label: 'Silver' },
          { value: 'gold', label: 'Gold' },
          { value: 'vip', label: 'VIP' },
          { value: 'wholesale', label: 'Mayorista' },
        ];

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      eyebrow={discount ? discount.code : 'Nueva campaña'}
      title={discount ? `Editar Descuento — ${discount.name}` : 'Crear Regla de Descuento'}
      size="xl"
      footer={
        <>
          <button type="button" className="admin-btn" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button
            type="submit"
            form="discount-form"
            className="admin-btn admin-btn-primary"
            disabled={saving}
          >
            {saving ? 'Guardando...' : discount ? 'Guardar Cambios' : 'Crear Descuento'}
          </button>
        </>
      }
    >
      <form id="discount-form" className="admin-form" onSubmit={handleSubmit}>
        {error && <div className="admin-alert">{error}</div>}

        {/* 1. Identidad y beneficio */}
        <section className="ds-form-section">
          <h3 className="ds-section-title">1. Campaña y Tipo de Beneficio</h3>
          <div className="admin-form-grid">
            <div className="admin-field">
              <label>Nombre de la Promoción *</label>
              <input
                className="admin-input"
                value={form.name}
                onChange={(e) => setField('name', e.target.value)}
                placeholder="Ej. Black Friday 20% Blusas"
                required
              />
            </div>
            <div className="admin-field">
              <label>Código Interno (opcional, automático si vacío)</label>
              <input
                className="admin-input"
                value={form.code}
                onChange={(e) => setField('code', e.target.value)}
                placeholder="DESC-0001"
              />
            </div>
            <div className="admin-field">
              <label>Tipo de Descuento *</label>
              <CustomSelect
                value={form.discount_type}
                onChange={(val) => setField('discount_type', val)}
                options={discountTypeOptions}
              />
            </div>

            {form.discount_type === 'buy_x_get_y' ? (
              <div className="admin-form-grid">
                <div className="admin-field">
                  <label>Lleva (X prendas) *</label>
                  <input
                    type="number"
                    min="2"
                    className="admin-input"
                    value={form.buy_quantity}
                    onChange={(e) => setField('buy_quantity', e.target.value)}
                    required
                  />
                </div>
                <div className="admin-field">
                  <label>Gratis (Y prendas) *</label>
                  <input
                    type="number"
                    min="1"
                    className="admin-input"
                    value={form.get_quantity}
                    onChange={(e) => setField('get_quantity', e.target.value)}
                    required
                  />
                </div>
              </div>
            ) : (
              <div className="admin-field">
                <label>
                  {form.discount_type === 'percentage'
                    ? 'Porcentaje de Descuento (%) *'
                    : form.discount_type === 'fixed_price'
                    ? 'Precio Promocional Fijo por Prenda (Bs.) *'
                    : 'Monto de Descuento (Bs.) *'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={form.discount_type === 'percentage' ? '100' : undefined}
                  className="admin-input"
                  value={form.discount_value}
                  onChange={(e) => setField('discount_value', e.target.value)}
                  required
                />
              </div>
            )}

            <div className="admin-field">
              <label>Tope Máximo de Descuento en Bs. (opcional)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                className="admin-input"
                value={form.max_discount_amount}
                onChange={(e) => setField('max_discount_amount', e.target.value)}
                placeholder="Sin tope"
              />
            </div>

            <div className="admin-field">
              <label>Prioridad (menor número = evalúa primero)</label>
              <input
                type="number"
                min="1"
                max="999"
                className="admin-input"
                value={form.priority}
                onChange={(e) => setField('priority', e.target.value)}
              />
            </div>

            <div className="admin-field admin-field-full">
              <label>Descripción / Términos</label>
              <input
                className="admin-input"
                value={form.description}
                onChange={(e) => setField('description', e.target.value)}
                placeholder="Detalle visible para cajeros y supervisores..."
              />
            </div>
          </div>
        </section>

        {/* 2. Alcance en catálogo */}
        <section className="ds-form-section">
          <div className="ds-section-head">
            <h3 className="ds-section-title">2. Alcance en Catálogo</h3>
            {form.applies_to !== 'entire_order' && (
              <span className="admin-subtext">{targetIds.length} seleccionado(s)</span>
            )}
          </div>

          <div className="admin-form-grid">
            <div className="admin-field">
              <label>Aplica a *</label>
              <CustomSelect
                value={form.applies_to}
                onChange={(val) => {
                  setField('applies_to', val);
                  setTargetIds([]);
                  setTargetSearch('');
                }}
                options={appliesToOptions}
              />
            </div>
            {form.applies_to !== 'entire_order' && (
              <div className="admin-field">
                <label>Filtrar lista</label>
                <input
                  className="admin-input"
                  value={targetSearch}
                  onChange={(e) => setTargetSearch(e.target.value)}
                  placeholder="Buscar elemento..."
                />
              </div>
            )}
          </div>

          {form.applies_to !== 'entire_order' && (
            <div className="ds-chip-grid">
              {availableTargets.length === 0 ? (
                <span className="admin-subtext">No se encontraron elementos coincidentes.</span>
              ) : (
                availableTargets.map((item) => {
                  const selected = targetIds.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`ds-chip-toggle ${selected ? 'is-selected' : ''}`}
                      onClick={() => toggleInArray(setTargetIds, item.id)}
                    >
                      {selected ? '✓ ' : ''}
                      {item.label}
                    </button>
                  );
                })
              )}
            </div>
          )}
        </section>

        {/* 3. Sucursales y audiencia */}
        <section className="ds-form-section">
          <h3 className="ds-section-title">3. Sucursales y Segmento de Clientes</h3>

          <div className="admin-field">
            <label>Sucursales permitidas (sin selección = aplica en todas)</label>
            <div className="ds-chip-grid">
              {(meta.branches || []).map((b) => {
                const selected = branchIds.includes(b.id);
                return (
                  <button
                    key={b.id}
                    type="button"
                    className={`ds-chip-toggle ${selected ? 'is-selected' : ''}`}
                    onClick={() => toggleInArray(setBranchIds, b.id)}
                  >
                    {selected ? '✓ ' : ''}
                    {b.name} ({b.code})
                  </button>
                );
              })}
            </div>
          </div>

          <div className="admin-field">
            <label>Niveles de Cliente permitidos (sin selección = todos los clientes)</label>
            <div className="ds-chip-grid">
              {tierOptions.map((t) => {
                const selected = customerTiers.includes(t.value);
                return (
                  <button
                    key={t.value}
                    type="button"
                    className={`ds-chip-toggle ${selected ? 'is-selected' : ''}`}
                    onClick={() => toggleInArray(setCustomerTiers, t.value)}
                  >
                    {selected ? '✓ ' : ''}
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {(meta.customers || []).length > 0 && (
            <div className="admin-field">
              <label>Clientes específicos (opcional)</label>
              <div className="ds-chip-grid">
                {meta.customers.slice(0, 30).map((c) => {
                  const selected = customerIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className={`ds-chip-toggle ${selected ? 'is-selected' : ''}`}
                      onClick={() => toggleInArray(setCustomerIds, c.id)}
                    >
                      {selected ? '✓ ' : ''}
                      {c.full_name} ({c.customer_tier})
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* 4. Condiciones, vigencia y reglas */}
        <section className="ds-form-section">
          <h3 className="ds-section-title">4. Condiciones, Límites y Vigencia</h3>
          <div className="admin-form-grid">
            <div className="admin-field">
              <label>Compra Mínima (Bs.)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                className="admin-input"
                value={form.min_purchase_amount}
                onChange={(e) => setField('min_purchase_amount', e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label>Compra Máxima (Bs., opcional)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                className="admin-input"
                value={form.max_purchase_amount}
                onChange={(e) => setField('max_purchase_amount', e.target.value)}
                placeholder="Sin límite"
              />
            </div>
            <div className="admin-field">
              <label>Cantidad Mínima de Prendas</label>
              <input
                type="number"
                min="0"
                className="admin-input"
                value={form.min_items_quantity}
                onChange={(e) => setField('min_items_quantity', e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label>Límite Global de Usos (opcional)</label>
              <input
                type="number"
                min="1"
                className="admin-input"
                value={form.max_uses}
                onChange={(e) => setField('max_uses', e.target.value)}
                placeholder="Ilimitado"
              />
            </div>
            <div className="admin-field">
              <label>Usos Máx. por Cliente (opcional)</label>
              <input
                type="number"
                min="1"
                className="admin-input"
                value={form.max_uses_per_customer}
                onChange={(e) => setField('max_uses_per_customer', e.target.value)}
                placeholder="Ilimitado"
              />
            </div>
            <div className="admin-field">
              <label>Inicia el *</label>
              <input
                type="datetime-local"
                className="admin-input"
                value={form.starts_at}
                onChange={(e) => setField('starts_at', e.target.value)}
                required
              />
            </div>
            <div className="admin-field">
              <label>Finaliza el (opcional)</label>
              <input
                type="datetime-local"
                className="admin-input"
                value={form.ends_at}
                onChange={(e) => setField('ends_at', e.target.value)}
              />
            </div>
          </div>

          <div className="ds-checkbox-group">
            <label className="admin-checkbox-row">
              <input
                type="checkbox"
                checked={form.requires_coupon}
                onChange={(e) => setField('requires_coupon', e.target.checked)}
              />
              Requiere código de cupón (si no, es descuento automático)
            </label>
            <label className="admin-checkbox-row">
              <input
                type="checkbox"
                checked={form.is_stackable}
                onChange={(e) => setField('is_stackable', e.target.checked)}
              />
              Acumulable con otros descuentos
            </label>
            <label className="admin-checkbox-row">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => setField('is_active', e.target.checked)}
              />
              Campaña Activa
            </label>
          </div>

          {!discount && form.requires_coupon && (
            <div className="admin-field">
              <label>Crear Cupón Inicial Ahora (opcional)</label>
              <input
                className="admin-input"
                value={form.initial_coupon_code}
                onChange={(e) => setField('initial_coupon_code', e.target.value.toUpperCase())}
                placeholder="Ej. MODA20 (puedes crear más cupones o lotes luego)"
              />
            </div>
          )}
        </section>
      </form>
    </BaseModal>
  );
}
