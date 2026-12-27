export const DISCOUNT_TYPE_OPTIONS = [
  { value: 'percentage', label: 'Porcentual (%)' },
  { value: 'fixed_amount', label: 'Monto fijo (Bs.)' },
  { value: 'buy_x_get_y', label: 'Compra X, Lleva Y (2x1 / 3x2)' },
  { value: 'fixed_price', label: 'Precio fijo promocional (Bs.)' },
];

export const DISCOUNT_TYPE_LABELS = {
  percentage: 'Porcentual',
  fixed_amount: 'Monto fijo',
  buy_x_get_y: 'Compra X Lleva Y',
  fixed_price: 'Precio fijo',
};

export const APPLIES_TO_OPTIONS = [
  { value: 'entire_order', label: 'Todo el pedido' },
  { value: 'departments', label: 'Departamentos (Mujer / Hombre / Unisex)' },
  { value: 'categories', label: 'Categorías específicas' },
  { value: 'products', label: 'Productos / Conjuntos' },
  { value: 'variants', label: 'Variantes específicas (SKU / Talla / Color)' },
];

export const APPLIES_TO_LABELS = {
  entire_order: 'Todo el pedido',
  departments: 'Departamentos',
  categories: 'Categorías',
  products: 'Productos',
  variants: 'Variantes',
};

export const TIER_LABELS = {
  regular: 'Regular',
  silver: 'Silver',
  gold: 'Gold',
  vip: 'VIP',
  wholesale: 'Mayorista',
};

export const LIFECYCLE_LABELS = {
  live: 'Vigente',
  active: 'Activo',
  scheduled: 'Programado',
  expired: 'Vencido',
  exhausted: 'Agotado',
  inactive: 'Inactivo',
  trashed: 'Papelera',
};

export function formatMoney(value) {
  const num = Number(value || 0);
  return `Bs. ${num.toLocaleString('es-BO', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatBenefitBadge(d) {
  if (!d) return '—';
  const val = Number(d.discount_value || 0);
  switch (d.discount_type) {
    case 'percentage':
      return `${val}% OFF`;
    case 'fixed_amount':
      return `-${formatMoney(val)}`;
    case 'fixed_price':
      return `Precio ${formatMoney(val)}`;
    case 'buy_x_get_y': {
      const bx = d.buy_quantity || 2;
      const gy = d.get_quantity || 1;
      const pct = val > 0 && val < 100 ? ` (${val}% OFF)` : ' Gratis';
      return `${bx}+${gy}${pct}`;
    }
    default:
      return `${val}`;
  }
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-BO', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function toDatetimeLocalValue(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function nowDatetimeLocalValue() {
  return toDatetimeLocalValue(new Date().toISOString());
}

export function summarizeAudience(discount) {
  const parts = [];
  if (discount.customer_tiers?.length > 0) {
    parts.push(`Niveles: ${discount.customer_tiers.map((t) => TIER_LABELS[t] || t).join(', ')}`);
  }
  if (discount.customers?.length > 0) {
    parts.push(`${discount.customers.length} cliente(s)`);
  }
  if (discount.employees?.length > 0) {
    parts.push(`${discount.employees.length} empleado(s)`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'Todo el público';
}

export function summarizeBranches(discount) {
  if (!discount.branches || discount.branches.length === 0) {
    return 'Todas las sucursales';
  }
  if (discount.branches.length <= 2) {
    return discount.branches.map((b) => b.name).join(', ');
  }
  return `${discount.branches[0].name} +${discount.branches.length - 1}`;
}

export function summarizeTargets(discount) {
  if (discount.applies_to === 'entire_order') {
    return 'Todo el pedido';
  }
  const label = APPLIES_TO_LABELS[discount.applies_to] || discount.applies_to;
  const count = discount.targets?.length || 0;
  if (count === 0) return label;
  if (count === 1) return `${label}: ${discount.targets[0].label}`;
  return `${label} (${count})`;
}
