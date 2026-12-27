export const BRANCH_TYPE_LABELS = {
  retail: 'Tienda / Retail',
  warehouse: 'Almacén Central',
  hybrid: 'Híbrida (Tienda + Almacén)',
  online_hub: 'Centro Online',
};

export const WAREHOUSE_TYPE_LABELS = {
  sales_floor: 'Piso de Venta',
  backroom: 'Depósito / Trastienda',
  central_storage: 'Almacén Central',
  transit: 'En Tránsito',
};

export const BRANCH_TYPE_BADGE_CLASS = {
  retail: 'br-badge-retail',
  warehouse: 'br-badge-warehouse',
  hybrid: 'br-badge-hybrid',
  online_hub: 'br-badge-online',
};

export const EMPLOYMENT_STATUS_LABELS = {
  active: 'Activo',
  on_leave: 'Licencia',
  suspended: 'Suspendido',
  terminated: 'Baja',
};

export function formatMoney(amount, symbol = 'Bs.') {
  const num = Number(amount || 0);
  return `${symbol} ${num.toLocaleString('es-BO', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatDate(value) {
  if (!value) return '—';
  const raw = String(value).slice(0, 10);
  const parts = raw.split('-');
  if (parts.length !== 3) return value;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('es-BO', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
