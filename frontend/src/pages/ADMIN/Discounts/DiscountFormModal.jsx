import { useEffect, useMemo, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import CustomSelect from '../../../components/CustomSelect';
import { discountService } from '../../../services/admin/discountService';
import {
  APPLIES_TO_OPTIONS,
  DISCOUNT_TYPE_OPTIONS,
  nowDatetimeLocalValue,
  toDatetimeLocalValue,
} from './discountHelpers';

function SearchableMultiPicker({
  items = [],
  selectedIds = [],
  onChange,
  placeholder = 'Buscar...',
  emptyText = 'Sin registros disponibles',
  getLabel,
  getSub,
}) {
  const [query, setQuery] = useState('');

  const selectedSet = useMemo(() => new Set(selectedIds.map(Number)), [selectedIds]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return items;
    return items.filter((it) => {
      const lbl = (getLabel(it) || '').toLowerCase();
      const sub = (getSub?.(it) || '').toLowerCase();
      return lbl.includes(term) || sub.includes(term);
    });
  }, [items, query, getLabel, getSub]);

  const toggleId = (id) => {
    const numId = Number(id);
    if (selectedSet.has(numId)) {
      onChange(selectedIds.filter((x) => Number(x) !== numId));
    } else {
      onChange([...selectedIds, numId]);
    }
  };

  const selectedItems = useMemo(
    () => items.filter((it) => selectedSet.has(Number(it.id))),
    [items, selectedSet]
  );

  return (
    <div className="disc-picker-box">
      <div className="disc-picker-top">
        <input
          type="text"
          className="admin-input admin-input-sm"
          style={{ flex: 1 }}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
        />
        <button
          type="button"
          className="admin-btn admin-btn-sm"
          onClick={() => onChange(filtered.map((it) => Number(it.id)))}
          disabled={filtered.length === 0}
        >
          Todos ({filtered.length})
        </button>
        {selectedIds.length > 0 && (
          <button
            type="button"
            className="admin-btn admin-btn-sm admin-btn-ghost-danger"
            onClick={() => onChange([])}
          >
            Limpiar ({selectedIds.length})
          </button>
        )}
      </div>

      {selectedItems.length > 0 && (
        <div className="admin-chips">
          {selectedItems.slice(0, 12).map((it) => (
            <span key={it.id} className="admin-chip">
              <span>{getLabel(it)}</span>
              <button
                type="button"
                className="admin-chip-remove"
                onClick={() => toggleId(it.id)}
                aria-label="Quitar"
              >
                ×
              </button>
            </span>
          ))}
          {selectedItems.length > 12 && (
            <span className="admin-badge">+{selectedItems.length - 12} más</span>
          )}
        </div>
      )}

      <div className="disc-picker-list">
        {filtered.length === 0 ? (
          <div className="custom-select-empty">{emptyText}</div>
        ) : (
          filtered.map((it) => {
            const checked = selectedSet.has(Number(it.id));
            return (
              <label
                key={it.id}
                className={`disc-picker-row ${checked ? 'is-checked' : ''}`}
              >
                <span className="disc-picker-row-left">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleId(it.id)}
                  />
                  <span>{getLabel(it)}</span>
                </span>
                {getSub && <span className="disc-picker-row-sub">{getSub(it)}</span>}
              </label>
            );
          })
        )}
      </div>
    </div>
  );
}

export default function DiscountFormModal({
  isOpen,
  onClose,
  discount = null,
  meta,
  onSaved,
}) {
  const isEdit = Boolean(discount?.id);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [discountType, setDiscountType] = useState('percentage');
  const [discountValue, setDiscountValue] = useState('15');
  const [maxDiscountAmount, setMaxDiscountAmount] = useState('');
  const [buyQuantity, setBuyQuantity] = useState('2');
  const [getQuantity, setGetQuantity] = useState('1');

  const [appliesTo, setAppliesTo] = useState('entire_order');
  const [targetIds, setTargetIds] = useState([]);
  const [branchIds, setBranchIds] = useState([]);

  const [customerTiers, setCustomerTiers] = useState([]);
  const [customerIds, setCustomerIds] = useState([]);
  const [employeeIds, setEmployeeIds] = useState([]);

  const [minPurchaseAmount, setMinPurchaseAmount] = useState('0');
  const [maxPurchaseAmount, setMaxPurchaseAmount] = useState('');
  const [minItemsQuantity, setMinItemsQuantity] = useState('0');
  const [maxUses, setMaxUses] = useState('');
  const [maxUsesPerCustomer, setMaxUsesPerCustomer] = useState('');
  const [priority, setPriority] = useState('100');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');

  const [requiresCoupon, setRequiresCoupon] = useState(false);
  const [initialCouponCode, setInitialCouponCode] = useState('');
  const [isStackable, setIsStackable] = useState(false);
  const [isActive, setIsActive] = useState(true);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    if (discount) {
      setCode(discount.code || '');
      setName(discount.name || '');
      setDescription(discount.description || '');
      setDiscountType(discount.discount_type || 'percentage');
      setDiscountValue(String(discount.discount_value ?? ''));
      setMaxDiscountAmount(discount.max_discount_amount != null ? String(discount.max_discount_amount) : '');
      setBuyQuantity(discount.buy_quantity != null ? String(discount.buy_quantity) : '2');
      setGetQuantity(discount.get_quantity != null ? String(discount.get_quantity) : '1');
      setAppliesTo(discount.applies_to || 'entire_order');
      setTargetIds((discount.target_ids || []).map(Number));
      setBranchIds((discount.branch_ids || []).map(Number));
      setCustomerTiers(discount.customer_tiers || []);
      setCustomerIds((discount.customer_ids || []).map(Number));
      setEmployeeIds((discount.employee_ids || []).map(Number));
      setMinPurchaseAmount(String(discount.min_purchase_amount ?? 0));
      setMaxPurchaseAmount(discount.max_purchase_amount != null ? String(discount.max_purchase_amount) : '');
      setMinItemsQuantity(String(discount.min_items_quantity ?? 0));
      setMaxUses(discount.max_uses != null ? String(discount.max_uses) : '');
      setMaxUsesPerCustomer(discount.max_uses_per_customer != null ? String(discount.max_uses_per_customer) : '');
      setPriority(String(discount.priority ?? 100));
      setStartsAt(toDatetimeLocalValue(discount.starts_at) || nowDatetimeLocalValue());
      setEndsAt(toDatetimeLocalValue(discount.ends_at));
      setRequiresCoupon(Boolean(discount.requires_coupon));
      setInitialCouponCode('');
      setIsStackable(Boolean(discount.is_stackable));
      setIsActive(Boolean(discount.is_active));
    } else {
      setCode('');
      setName('');
      setDescription('');
      setDiscountType('percentage');
      setDiscountValue('15');
      setMaxDiscountAmount('');
      setBuyQuantity('2');
      setGetQuantity('1');
      setAppliesTo('entire_order');
      setTargetIds([]);
      setBranchIds([]);
      setCustomerTiers([]);
      setCustomerIds([]);
      setEmployeeIds([]);
      setMinPurchaseAmount('0');
      setMaxPurchaseAmount('');
      setMinItemsQuantity('0');
      setMaxUses('');
      setMaxUsesPerCustomer('');
      setPriority('100');
      setStartsAt(nowDatetimeLocalValue());
      setEndsAt('');
      setRequiresCoupon(false);
      setInitialCouponCode('');
      setIsStackable(false);
      setIsActive(true);
    }
  }, [isOpen, discount]);

  const handleAppliesToChange = (nextScope) => {
    setAppliesTo(nextScope);
    setTargetIds([]);
  };

  const toggleTier = (tier) => {
    setCustomerTiers((prev) =>
      prev.includes(tier) ? prev.filter((t) => t !== tier) : [...prev, tier]
    );
  };

  const toggleBranch = (id) => {
    const numId = Number(id);
    setBranchIds((prev) =>
      prev.includes(numId) ? prev.filter((x) => x !== numId) : [...prev, numId]
    );
  };

  const targetListConfig = useMemo(() => {
    switch (appliesTo) {
      case 'departments':
        return {
          items: meta.departments || [],
          placeholder: 'Buscar departamento (Mujer, Hombre, Unisex)...',
          getLabel: (d) => d.name,
          getSub: (d) => d.code,
        };
      case 'categories':
        return {
          items: meta.categories || [],
          placeholder: 'Buscar categoría (Vestidos, Blusas, Conjuntos)...',
          getLabel: (c) => c.name,
          getSub: (c) => c.code,
        };
      case 'products':
        return {
          items: meta.products || [],
          placeholder: 'Buscar producto o conjunto por nombre o SKU...',
          getLabel: (p) => p.name,
          getSub: (p) =>
            `${p.sku_prefix} · ${p.product_type === 'set' ? 'Conjunto' : 'Prenda'} (${p.variants_count} var.)`,
        };
      case 'variants':
        return {
          items: meta.variants || [],
          placeholder: 'Buscar variante por SKU, producto, talla o color...',
          getLabel: (v) => `${v.product_name} — ${v.variant_label}`,
          getSub: (v) => `${v.sku} · Bs. ${Number(v.base_price || 0).toFixed(2)}`,
        };
      default:
        return null;
    }
  }, [appliesTo, meta]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('El nombre de la campaña es obligatorio.');
      return;
    }
    if (appliesTo !== 'entire_order' && targetIds.length === 0) {
      setError('Selecciona al menos un objetivo para el alcance elegido.');
      return;
    }

    setSaving(true);
    setError('');

    try {
      const payload = {
        code: code.trim() ? code.trim().toUpperCase() : null,
        name: name.trim(),
        description: description.trim() || null,
        discount_type: discountType,
        discount_value: Number(discountValue || 0),
        max_discount_amount: maxDiscountAmount !== '' ? Number(maxDiscountAmount) : null,
        buy_quantity: discountType === 'buy_x_get_y' ? Number(buyQuantity || 2) : null,
        get_quantity: discountType === 'buy_x_get_y' ? Number(getQuantity || 1) : null,
        applies_to: appliesTo,
        target_ids: appliesTo === 'entire_order' ? [] : targetIds,
        branch_ids: branchIds,
        customer_tiers: customerTiers,
        customer_ids: customerIds,
        employee_ids: employeeIds,
        min_purchase_amount: Number(minPurchaseAmount || 0),
        max_purchase_amount: maxPurchaseAmount !== '' ? Number(maxPurchaseAmount) : null,
        min_items_quantity: Number(minItemsQuantity || 0),
        max_uses: maxUses !== '' ? Number(maxUses) : null,
        max_uses_per_customer: maxUsesPerCustomer !== '' ? Number(maxUsesPerCustomer) : null,
        priority: Number(priority || 100),
        starts_at: startsAt,
        ends_at: endsAt || null,
        requires_coupon: requiresCoupon,
        is_stackable: isStackable,
        is_active: isActive,
        ...(!isEdit && initialCouponCode.trim()
          ? { initial_coupon_code: initialCouponCode.trim().toUpperCase() }
          : {}),
      };

      const res = isEdit
        ? await discountService.update(discount.id, payload)
        : await discountService.create(payload);

      onSaved?.(res.data, isEdit);
      onClose();
    } catch (err) {
      setError(err.message || 'Error al guardar el descuento.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      eyebrow="Motor de Promociones"
      title={isEdit ? `Editar descuento · ${discount.code || discount.name}` : 'Nueva campaña de descuento'}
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
            {saving ? 'Guardando...' : isEdit ? 'Guardar Cambios' : 'Crear Descuento'}
          </button>
        </>
      }
    >
      <form id="discount-form" className="admin-form" onSubmit={handleSubmit}>
        {error && <div className="admin-alert">{error}</div>}

        {/* 1. INFORMACIÓN Y TIPO */}
        <div className="disc-section">
          <div className="disc-section-head">
            <h4 className="disc-section-title">1. Identificación y Tipo de Beneficio</h4>
            <span className="disc-section-hint">Define cómo se calcula el descuento</span>
          </div>

          <div className="admin-form-grid">
            <div className="admin-field" style={{ gridColumn: 'span 2' }}>
              <label>Nombre de la campaña *</label>
              <input
                className="admin-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej. Liquidación Verano 20%, Beneficio Empleados, 2x1 Blusas..."
                required
              />
            </div>
            <div className="admin-field">
              <label>Código interno</label>
              <input
                className="admin-input"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="Auto (DESC-0001)"
                maxLength={40}
              />
            </div>
          </div>

          <div className="admin-field">
            <label>Descripción / Condiciones internas</label>
            <textarea
              className="admin-textarea"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Notas para cajeras y vendedores sobre cuándo aplica esta campaña..."
            />
          </div>

          <div className="admin-form-grid">
            <div className="admin-field">
              <label>Tipo de descuento *</label>
              <CustomSelect
                value={discountType}
                onChange={setDiscountType}
                options={DISCOUNT_TYPE_OPTIONS}
              />
            </div>

            {discountType === 'percentage' && (
              <div className="admin-field">
                <label>Porcentaje de descuento (%) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="100"
                  className="admin-input"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  required
                />
              </div>
            )}

            {discountType === 'fixed_amount' && (
              <div className="admin-field">
                <label>Monto fijo a descontar (Bs.) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="admin-input"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  required
                />
              </div>
            )}

            {discountType === 'fixed_price' && (
              <div className="admin-field">
                <label>Precio fijo por prenda (Bs.) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className="admin-input"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  required
                />
              </div>
            )}

            {discountType === 'buy_x_get_y' && (
              <>
                <div className="admin-field">
                  <label>Compra X unidades *</label>
                  <input
                    type="number"
                    min="1"
                    className="admin-input"
                    value={buyQuantity}
                    onChange={(e) => setBuyQuantity(e.target.value)}
                    required
                  />
                </div>
                <div className="admin-field">
                  <label>Lleva Y con beneficio *</label>
                  <input
                    type="number"
                    min="1"
                    className="admin-input"
                    value={getQuantity}
                    onChange={(e) => setGetQuantity(e.target.value)}
                    required
                  />
                </div>
                <div className="admin-field">
                  <label>% desc. en las Y (100 = gratis)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    className="admin-input"
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                  />
                </div>
              </>
            )}

            <div className="admin-field">
              <label>Tope máx. de descuento (Bs.)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                className="admin-input"
                value={maxDiscountAmount}
                onChange={(e) => setMaxDiscountAmount(e.target.value)}
                placeholder="Sin tope"
              />
            </div>
          </div>
        </div>

        {/* 2. ALCANCE EN CATÁLOGO */}
        <div className="disc-section">
          <div className="disc-section-head">
            <h4 className="disc-section-title">2. Alcance en el Catálogo</h4>
            <span className="disc-section-hint">
              Aplica a todo el pedido, departamentos, categorías, productos o variantes (SKU)
            </span>
          </div>

          <div className="admin-field">
            <label>¿Sobre qué aplica? *</label>
            <CustomSelect
              value={appliesTo}
              onChange={handleAppliesToChange}
              options={APPLIES_TO_OPTIONS}
            />
          </div>

          {targetListConfig && (
            <SearchableMultiPicker
              items={targetListConfig.items}
              selectedIds={targetIds}
              onChange={setTargetIds}
              placeholder={targetListConfig.placeholder}
              getLabel={targetListConfig.getLabel}
              getSub={targetListConfig.getSub}
            />
          )}
        </div>

        {/* 3. SUCURSALES */}
        <div className="disc-section">
          <div className="disc-section-head">
            <h4 className="disc-section-title">3. Sucursales Habilitadas</h4>
            <span className="disc-section-hint">
              {branchIds.length === 0
                ? 'Aplica en TODAS las sucursales'
                : `${branchIds.length} sucursal(es) seleccionada(s)`}
            </span>
          </div>

          <div className="axis-pills">
            <button
              type="button"
              className={`axis-pill ${branchIds.length === 0 ? 'is-selected' : ''}`}
              onClick={() => setBranchIds([])}
            >
              Todas las sucursales
            </button>
            {(meta.branches || []).map((b) => {
              const selected = branchIds.includes(Number(b.id));
              return (
                <button
                  key={b.id}
                  type="button"
                  className={`axis-pill ${selected ? 'is-selected' : ''}`}
                  onClick={() => toggleBranch(b.id)}
                >
                  {b.code} · {b.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* 4. AUDIENCIA: CLIENTES, NIVELES Y EMPLEADOS */}
        <div className="disc-section">
          <div className="disc-section-head">
            <h4 className="disc-section-title">4. Audiencia: Clientes, Niveles y Empleados</h4>
            <span className="disc-section-hint">
              Deja todo vacío para que aplique a todo el público (incluso ventas en blanco)
            </span>
          </div>

          <div className="admin-field">
            <label>Niveles de cliente (Fidelización)</label>
            <div className="axis-pills">
              {(meta.customer_tiers || []).map((tier) => {
                const selected = customerTiers.includes(tier.value);
                return (
                  <button
                    key={tier.value}
                    type="button"
                    className={`axis-pill ${selected ? 'is-selected' : ''}`}
                    onClick={() => toggleTier(tier.value)}
                  >
                    {tier.label}
                  </button>
                );
              })}
              {customerTiers.length > 0 && (
                <button
                  type="button"
                  className="admin-btn admin-btn-sm admin-btn-ghost-danger"
                  onClick={() => setCustomerTiers([])}
                >
                  Quitar niveles
                </button>
              )}
            </div>
          </div>

          <div className="admin-form-grid">
            <div className="admin-field">
              <label>Clientes específicos ({customerIds.length} seleccionados)</label>
              <SearchableMultiPicker
                items={meta.customers || []}
                selectedIds={customerIds}
                onChange={setCustomerIds}
                placeholder="Buscar cliente por nombre, código o CI..."
                emptyText="No hay clientes registrados"
                getLabel={(c) => c.full_name}
                getSub={(c) => `${c.customer_code} · ${c.customer_tier?.toUpperCase() || ''}`}
              />
            </div>

            <div className="admin-field">
              <label>Empleados beneficiarios / autorizados ({employeeIds.length} seleccionados)</label>
              <SearchableMultiPicker
                items={meta.employees || []}
                selectedIds={employeeIds}
                onChange={setEmployeeIds}
                placeholder="Buscar empleado por nombre, código o cargo..."
                emptyText="No hay empleados activos"
                getLabel={(emp) => emp.full_name}
                getSub={(emp) => `${emp.employee_code}${emp.position_name ? ` · ${emp.position_name}` : ''}`}
              />
            </div>
          </div>
        </div>

        {/* 5. LÍMITES, VIGENCIA Y REGLAS */}
        <div className="disc-section">
          <div className="disc-section-head">
            <h4 className="disc-section-title">5. Mínimos, Máximos, Límites y Vigencia</h4>
            <span className="disc-section-hint">Menor prioridad numérica se evalúa primero</span>
          </div>

          <div className="admin-form-grid">
            <div className="admin-field">
              <label>Compra mínima (Bs.)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                className="admin-input"
                value={minPurchaseAmount}
                onChange={(e) => setMinPurchaseAmount(e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label>Compra máxima (Bs.)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                className="admin-input"
                value={maxPurchaseAmount}
                onChange={(e) => setMaxPurchaseAmount(e.target.value)}
                placeholder="Sin límite"
              />
            </div>
            <div className="admin-field">
              <label>Mínimo de prendas</label>
              <input
                type="number"
                min="0"
                className="admin-input"
                value={minItemsQuantity}
                onChange={(e) => setMinItemsQuantity(e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label>Prioridad (1 = máxima)</label>
              <input
                type="number"
                min="1"
                max="9999"
                className="admin-input"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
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
                value={maxUses}
                onChange={(e) => setMaxUses(e.target.value)}
                placeholder="Ilimitado"
              />
            </div>
            <div className="admin-field">
              <label>Límite de usos por cliente</label>
              <input
                type="number"
                min="1"
                className="admin-input"
                value={maxUsesPerCustomer}
                onChange={(e) => setMaxUsesPerCustomer(e.target.value)}
                placeholder="Ilimitado"
              />
            </div>
            <div className="admin-field">
              <label>Inicio de vigencia *</label>
              <input
                type="datetime-local"
                className="admin-input"
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
                required
              />
            </div>
            <div className="admin-field">
              <label>Fin de vigencia (opcional)</label>
              <input
                type="datetime-local"
                className="admin-input"
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
              />
            </div>
          </div>

          <div className="disc-switches-grid">
            <div className="disc-switch-card">
              <div>
                <strong>Requiere cupón</strong>
                <span>Solo se aplica ingresando un código de cupón.</span>
              </div>
              <label className="admin-switch">
                <input
                  type="checkbox"
                  checked={requiresCoupon}
                  onChange={(e) => setRequiresCoupon(e.target.checked)}
                />
                <span className="admin-switch-slider" />
              </label>
            </div>

            <div className="disc-switch-card">
              <div>
                <strong>Acumulable</strong>
                <span>Puede sumarse con otros descuentos activos.</span>
              </div>
              <label className="admin-switch">
                <input
                  type="checkbox"
                  checked={isStackable}
                  onChange={(e) => setIsStackable(e.target.checked)}
                />
                <span className="admin-switch-slider" />
              </label>
            </div>

            <div className="disc-switch-card">
              <div>
                <strong>Campaña activa</strong>
                <span>Disponible según su ventana de vigencia.</span>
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
          </div>

          {!isEdit && (
            <div className="admin-field">
              <label>Cupón inicial opcional (se crea automáticamente junto con la campaña)</label>
              <input
                className="admin-input"
                value={initialCouponCode}
                onChange={(e) => setInitialCouponCode(e.target.value.toUpperCase())}
                placeholder="Ej. SAFMODA20 (opcional — también puedes crear cupones después)"
                maxLength={40}
              />
            </div>
          )}
        </div>
      </form>
    </BaseModal>
  );
}
